// Plan mode: the council answers one question. Someone else tests the answer, and code says what held. Nobody builds anything.
// Part of the workflow: it runs inside mnm-swarm.ts, which passes in its helpers, and uses the globals that T3 sets.
import fs from "node:fs";
import path from "node:path";
import * as B from "./briefs.mjs";
import { home, isAuto } from "./config.mjs";
import * as N from "./notes.mjs";
import { clip, count } from "./plan.mjs";
import * as R from "./repo.mjs";
import * as Shape from "./schemas.mjs";
import { sh } from "./shell.mjs";
import { squeeze } from "./squeeze.mjs";
import { told } from "./talk.mjs";

/** Where the scripts that back an answer are kept, so that anyone can run them again. */
const proofDir = (run) => path.join(home(), "proofs", run);

/** Runs the claims' own checks in the copy of whoever wrote them. Per claim: true, false, or null without a check. */
export async function prove(root, decision, mine, keep) {
  const none = { ran: decision.claims.map(() => null), problem: "" };
  if (!decision.claims.some((c) => c.check)) return none;
  let dir;
  try { dir = await R.ownCopy(root, decision.worktree, mine); } catch (e) { return { ...none, problem: e.message }; }
  const ran = [], said = [];
  // One at a time, so that timings stay fair.
  for (const c of decision.claims) {
    const r = c.check ? await sh(c.check, dir, { timeout: 180000 }) : null;
    ran.push(r ? r.ok : null);
    said.push(r ? squeeze(r.out, 600).trim() : "");
  }
  const from = path.join(dir, "mnm-proof");
  if (fs.existsSync(from)) fs.cpSync(from, keep, { recursive: true, force: true });
  return { ran, said, problem: "", proof: fs.existsSync(from) ? keep : undefined };
}

/** What is known about each claim. Its author's own check is not enough: somebody else has to agree that it holds. */
export function weigh(claims, ran, verdicts) {
  return claims.map((c, i) => {
    const v = verdicts.find((x) => x.n === i + 1);
    const state = ran[i] === false || v?.state === "broken" ? "wrong" : v?.state === "held" ? "checked" : "unsure";
    const how = ran[i] === false ? `Its own check failed: ${c.check}` : v?.how ?? `Nobody else tested it. ${c.how}`;
    return { text: c.text, state, how, ...(c.check && { check: c.check }) };
  });
}

const without = ({ plain, rulings, worktree, ...d }) => d;

export const decide = ({ goal, id, start, code, log, phase, read, hear, debate, jot, dispatch }) => Effect.gen(function* () {
  const { root, main, config } = start, modes = config.council, quick = { effort: modes.effort.quick, timeout: "10 minutes" };
  const unproven = [], notes = [];

  yield* phase("questions", "Finding out what you really need to know, and looking for an answer.");
  const asking = Effect.gen(function* () {
    const asked = yield* read("questioner", "manager", "Questioner", B.questioner(goal, true), Shape.Questions, quick);
    const heard = yield* hear((asked.value?.questions ?? []).slice(0, 3).filter((q) => q.choices.length >= 2));
    return { asked, ...heard };
  });
  // Nobody waits for the user: the Lead and the Scout start at once. Only a reasoning level left to MnM has to be picked first.
  const auto = isAuto(config), answering = read("lead", "council", "Lead", B.advise({ goal, left: start.left.map((x) => x.text) }), Shape.Decision);
  const sizing = Effect.gen(function* () {
    const { size, why } = yield* dispatch;
    yield* phase("plan", `This looks like a ${size} question. ${why}`, { size, why });
    return { size, late: auto ? yield* answering : null };
  });
  const [{ asked, answers, changed }, { size, late }, early, scout] = yield* Effect.all([
    asking, sizing, auto ? Effect.succeed(null) : answering,
    modes.debate && config.size !== "small" ? read("scout", "manager", "Scout", B.scout(goal, true), Shape.Found, quick) : Effect.succeed(null),
  ], { concurrency: 4 });
  const lead = late ?? early;
  if (!lead.value) return { failed: `No answer: ${lead.reason ?? "the Lead returned nothing"}` };

  yield* phase("review", "Someone else is trying to prove the answer wrong.");
  const keep = proofDir(id);
  const test = (name, d) => code(`prove ${name}`, async () => {
    const p = await prove(root, d, start.trees, keep), n = p.ran.filter((x) => x !== null).length;
    if (n) {
      log({
        type: "gate", name: `claims ${name}`, ok: !p.ran.includes(false), results: d.claims.flatMap((c, i) => (c.check ? [{ name: c.text, ok: p.ran[i], cmd: c.check, ...(p.said?.[i] && { said: p.said[i] }) }] : [])),
        plain: p.ran.includes(false) ? "A claim failed its own test." : `${count(n, "claim")} passed ${n === 1 ? "its" : "their"} own test.`,
      });
    }
    return p;
  });
  const referee = (name, d, after) => read(name, "council", "Referee", B.disprove({ goal, answers, decision: without(d), fresh: !after }), Shape.Tested, {
    book: "judge", avoid: [lead.m.family], after,
  });
  const sides = size === "small" || !modes.debate ? [] : [asked, scout].filter(Boolean);
  let [ran, checker, points] = yield* Effect.all([
    test("first", lead.value), referee("referee", lead.value), sides.length ? debate(without(lead.value), sides) : Effect.succeed([]),
  ], { concurrency: 3 });

  let d = lead.value, claims = weigh(d.claims, ran.ran, checker.value?.verdicts ?? []);
  const said = yield* code("wishes", async () => told(id, "Lead"));
  const missing = (checker.value?.missing ?? []).slice(0, 3).map((text) => ({ from: "Referee", stance: "dispute", about: "what is missing", text }));
  // Without a debate, the Questioner's challenges still have to be answered.
  const open = sides.length ? [] : (asked.value?.challenges ?? []).map((text) => ({ from: "Questioner", stance: "dispute", about: "the question itself", text }));
  points = [...points, ...missing, ...(size === "small" ? [] : open)];
  const broken = claims.filter((c) => c.state === "wrong").map((c) => `${c.text} (${c.how})`);
  if (points.length || broken.length || changed.length || said.length) {
    const s = yield* read("settle", "council", "Lead", B.redecide({ points, broken, changed }), Shape.Final, { after: lead });
    if (s.value) {
      d = s.value;
      yield* code("log rulings", async () => s.value.rulings.forEach((r) => {
        const p = points[r.n - 1], kept = r.stance === "dispute";
        if (p) {
          log({
            type: "debate", from: "Lead", to: p.from, stance: r.stance, about: p.about, text: r.text,
            plain: `The Lead ${kept ? "kept the answer" : "changed the answer"} on ${p.about}.`,
          });
        }
      }));
      // The answer may stand on other claims now, so the last version is the one that gets tested.
      [ran, checker] = yield* Effect.all([
        test("last", d), referee("referee again", d, checker.thread ? checker : undefined),
      ], { concurrency: 2 });
      claims = weigh(d.claims, ran.ran, checker.value?.verdicts ?? []);
    } else unproven.push(`The Lead did not answer the objections: ${clip(points.map((p) => p.text).join("; "))}`);
  }
  // Still something false in it? The Lead decides again with what was just found, as long as that changes what is false.
  const falseNow = () => claims.filter((c) => c.state === "wrong");
  const names = (cs) => cs.map((c) => c.text).join();
  for (let n = 2, before = "", now = falseNow(); now.length && names(now) !== before && n <= (size === "large" ? 3 : 2) && d !== lead.value; n++) {
    const s = yield* read(`settle ${n}`, "council", "Lead", B.redecide({ points: [], broken: now.map((c) => `${c.text} (${c.how})`), changed: [] }), Shape.Final, { after: lead });
    if (!s.value) break;
    d = s.value;
    [ran, checker] = yield* Effect.all([
      test(`last ${n}`, d), referee(`referee again ${n}`, d, checker.thread ? checker : undefined),
    ], { concurrency: 2 });
    claims = weigh(d.claims, ran.ran, checker.value?.verdicts ?? []);
    before = names(now); now = falseNow();
  }

  if (!checker.value) unproven.push(`Nobody could test the answer: ${clip(checker.reason, 120)}`);
  if (ran.problem) notes.push(`The claims' own tests could not run: ${ran.problem}`);
  unproven.push(...claims.filter((c) => c.state === "unsure").map((c) => `Not shown: ${c.text}`));
  const wrong = claims.filter((c) => c.state === "wrong").map((c) => `${c.text} (${c.how})`);

  return yield* code("finish", async () => {
    const ok = !wrong.length;
    const answer = { decision: d.decision, why: d.why, claims, rejected: d.rejected, unsure: d.unsure, next: d.next, ...(ran.proof && { proof: ran.proof }) };
    const out = {
      branch: "", ok, summary: d.decision, size: "", checks: claims.map((c) => `${c.text}: ${c.state}`), unfinished: [], droppedTests: [],
      openFindings: wrong, notes, unproven, answer,
    };
    const sure = ok && !unproven.length;
    jot({ kind: "decision", text: d.decision, why: clip(`${d.why}${sure ? "" : ` Not shown: ${[...wrong, ...unproven].join("; ")}`}`, 600), by: "the council", proven: sure });
    log({ type: "phase", phase: "done", plain: "Finished." });
    log({ type: "end", ...out, plain: `${sure ? "" : ok ? "Not all of it could be shown. " : "Part of this did not hold. "}${d.decision}` });
    await R.close(root, id);
    await R.drop(root, main.branch);
    return out;
  });
});
