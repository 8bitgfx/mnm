// Plan mode: the council answers one question. Someone else tests the answer, and code says what held. Nobody builds anything.
// Part of the workflow: it runs inside mnm-swarm.ts, which passes in its helpers, and uses the globals that T3 sets.
import fs from "node:fs";
import path from "node:path";
import * as B from "../agents/briefs.mjs";
import { isAuto } from "../basics/config.mjs";
import * as E from "../memory/entries.mjs";
import { claimKey, evidenceRev, recall } from "../checks/evidence.mjs";
import { lessons } from "../kit/elsewhere.mjs";
import { KIT } from "../kit/kit.mjs";
import { badSteps, clashes } from "../checks/logic.mjs";
import * as N from "../memory/notes.mjs";
import { needsLeadHeadline, withLead } from "../reports/outcome.mjs";
import { lens } from "../agents/patterns.mjs";
import { clip, count, short } from "./plan.mjs";
import { proofDir, stillOut } from "./late.mjs";
import { reasoning } from "./reasoned.mjs";
import * as R from "./repo.mjs";
import * as Shape from "../agents/schemas.mjs";
import { FIRST, FOLDER, folder, share } from "../memory/share.mjs";
import { sh } from "../basics/shell.mjs";
import { finalReport } from "../reports/showtell.mjs";
import { squeeze } from "../kit/squeeze.mjs";
import { notComing } from "../agents/team.mjs";
import { told } from "../contact/talk.mjs";

export { claimKey, evidenceRev, recall };

/** A claim as evidence.mjs sees it: `fails` is part of its check, so what was found out counts only while both stay the same. */
const whole = (c) => (c.check && c.fails ? { ...c, check: `${c.check}\n${c.fails}` } : c);
const same = (c, rev = "") => claimKey(whole(c), rev);
/** Runs the claims' own checks in the copy of whoever wrote them. Per claim: true, false, or null without a check. A claim's `fails` is that check on a wrong value: when it passes too, the check shows nothing, so that is null as well, and `blind` says so. `passed`: what an earlier round ran already on the same content revision/check, with its output. */
export async function prove(root, decision, mine, keep, passed = new Map()) {
  const none = { ran: decision.claims.map(() => null), blind: [], problem: "", rev: "" };
  if (!decision.claims.some((c) => c.check)) {
    let dir;
    try { dir = await R.ownCopy(root, decision.worktree, mine); } catch { return none; }
    const rev = await evidenceRev(dir, decision.claims.map(whole));
    return { ...none, rev };
  }
  let dir;
  try { dir = await R.ownCopy(root, decision.worktree, mine); } catch (e) { return { ...none, problem: e.message }; }
  const rev = await evidenceRev(dir, decision.claims.map(whole)), ran = [], said = [], blind = [];
  // One at a time, so that timings stay fair.
  for (const c of decision.claims) {
    const key = same(c, rev);
    if (c.check && passed.has(key)) { ran.push(true); said.push(passed.get(key)); continue; }
    const r = c.check ? await sh(c.check, dir, { timeout: 180000 }) : null;
    const wrong = r?.ok && c.fails ? await sh(c.fails, dir, { timeout: 180000 }) : null;
    if (wrong?.ok) blind[ran.length] = true;
    ran.push(r && !wrong?.ok ? r.ok : null);
    said.push(r ? squeeze(r.out, 600).trim() : "");
  }
  const from = path.join(dir, "mnm-proof");
  if (fs.existsSync(from)) fs.cpSync(from, keep, { recursive: true, force: true });
  return { ran, said, blind, rev, problem: "", proof: fs.existsSync(from) ? keep : undefined };
}
/**
 * Keeps what the Checker and the helpers made, too: somebody will look for the scripts a verdict names. Only small files, because the rest is
 * data that a script makes again. A name that is taken goes in a folder of its own.
 */
const SMALL = 1e6, ALL = 5e7;
export async function keepScripts(root, worktree, mine, keep) {
  let dir, total = 0;
  try { dir = path.join(await R.ownCopy(root, worktree, mine), "mnm-proof"); } catch { return 0; }
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const from = path.join(f.parentPath, f.name), rel = path.relative(dir, from), size = f.isFile() ? fs.statSync(from).size : Infinity;
    if (size > SMALL || total + size > ALL || /(^|[\\/])(__pycache__|node_modules)[\\/]/.test(rel)) continue;
    const there = path.join(keep, rel), to = fs.existsSync(there) && !fs.readFileSync(there).equals(fs.readFileSync(from)) ? path.join(keep, path.basename(path.dirname(dir)), rel) : there;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    total += size; n++;
  }
  return n;
}

const BASIS = { measured: "measured once, not confirmed by anyone else", source: "from a source, not confirmed by anyone else", argued: "only argued, not tested" };

/** What is known about each claim. Its author's own check is not enough: somebody else has to agree that it holds. `mark` says it in words. `blind`: whose check passes on a wrong value too. Such a claim counts as unchecked, also when the Checker trusted that check. */
export function weigh(claims, ran, verdicts, blind = []) {
  return claims.map((c, i) => {
    const v = verdicts.find((x) => x.n === i + 1);
    if (blind[i] && v?.state !== "broken") return { text: c.text, state: "unsure", mark: "not shown: its own test passes on a wrong value too", how: `${c.how} But its test can't tell right from wrong: \`${c.fails}\` had to fail and passed.` };
    const state = ran[i] === false || v?.state === "broken" ? "wrong" : v?.state === "held" ? "checked" : "unsure";
    const how = ran[i] === false ? `Its own check failed: ${c.check}` : (v?.state === "unclear" ? `${c.how} The Checker could not settle it: ${v.how}` : v ? `${v.how}${v.state === "held" && v.but ? ` But: ${v.but}` : ""}` : c.how);
    const mark = { checked: "held when tested", wrong: "FALSE" }[state] ?? (ran[i] ? "passed its own test, not confirmed by anyone else" : BASIS[c.basis] ?? "not shown");
    // Wrong, but the Checker found that the decision stands without it.
    const aside = state === "wrong" && v?.state === "broken" && v.matters === false;
    return { text: c.text, state, mark: aside ? `${mark}, but the decision doesn't rest on it` : mark, how, ...(c.check && { check: c.check }), ...(aside && { aside }), ...(state === "checked" && v.but && { but: v.but }) };
  });
}

const without = ({ plain, rulings, worktree, tests, keep, closed, questions, ...d }) => d;
/** At most this many points an answer leaves open go into the notebook, as a build does with what it didn't finish. */
const OPEN = 8;
const HELPERS = 3; // experiments at once
/** The claims the Lead kept, in their old words, and then the new ones. */
export function merge(before, { keep = [], claims }) {
  const kept = [...new Set(keep)].map((n) => before[n - 1]).filter(Boolean);
  return [...kept, ...claims.filter((c) => !kept.some((k) => k.text === c.text))];
}

export const decide = ({ goal, id, start, code, log, phase, read, askPreferences, challenge, bold, inspired, push, pressed, jot, dispatch, simply, others, reading, trial, lateNews, running }) => Effect.gen(function* () {
  const { root, main, config } = start, modes = config.council;
  const unproven = [], notes = (start.packs ?? []).map((p) => `Your mod ${p.name} joined, because the question is about ${p.because.slice(0, 3).join(", ")}.`);

  // The Lead starts at once, and a Helper when the Dispatcher says there is something to look up. Only a reasoning level left to MnM has to be picked first.
  const auto = isAuto(config);
  // Each of these runs once, and whoever needs it waits only for that one.
  const sizing = yield* Effect.cached(Effect.gen(function* () {
    const { size, search, why } = yield* dispatch;
    yield* phase("plan", `This looks like a ${size} question. ${why}`, { size, why, skip: notComing(config, { size, search: search && modes.debate }) });
    return { size, search: search && modes.debate };
  }));
  const scouting = yield* Effect.cached(Effect.gen(function* () {
    return !(yield* sizing).search ? null : yield* read("look up", "worker", "Helper", B.lookUp(goal, true, `node "${KIT}" --run ${id} elsewhere`), Shape.Found, { need: "search", avoid: others, timeout: "10 minutes", keep: (v) => E.sources(v, goal) });
  }));
  const answering = yield* Effect.cached(Effect.gen(function* () {
    if (auto) yield* sizing;
    const known = yield* code("known before", () => lessons(root, { text: goal }).catch(() => ""));
    return yield* read("lead", "council", "Lead", B.advise({ goal, left: start.left.map((x) => `${x.text} [${x.id}]`), ask: config.ask }) + lens("plan", goal) + known, Shape.Decision);
  }));

  const keep = proofDir(id), known = new Map(), passed = new Map(), theirs = new Set(); // where the Checker and the helpers worked
  const revOf = (name, d) => code(`rev ${name}`, async () => {
    try { return await evidenceRev(await R.ownCopy(root, d.worktree, start.trees), d.claims.map(whole)); } catch { return ""; }
  });
  const test = Effect.fn(function* (name, d) {
    const p = yield* code(`prove ${name}`, async () => {
      log({ type: "draft", decision: d.decision, why: d.why, plain: "The Lead has an answer. It is being tested now." });
      const p = await prove(root, d, start.trees, keep, passed), n = p.ran.filter((x) => x !== null).length, blind = p.blind.filter(Boolean).length;
      if (n || blind) {
        log({
          type: "gate", name: `claims ${name}`, ok: !blind && !p.ran.includes(false), results: d.claims.flatMap((c, i) => (p.blind[i] ? [{ name: `The test of "${c.text}" fails on a wrong value`, ok: false, cmd: c.fails }] : c.check ? [{ name: c.text, ok: p.ran[i], cmd: c.check, ...(p.said?.[i] && { said: p.said[i] }) }] : [])),
          plain: p.ran.includes(false) ? "A claim failed its own test." : blind ? `${count(blind, "claim")} came with a test that passes on a wrong value too, so it shows nothing.` : `${count(n, "claim")} passed ${n === 1 ? "its" : "their"} own test.`,
        });
      }
      return p;
    });
    d.claims.forEach((c, i) => p.ran[i] && passed.set(same(c, p.rev ?? ""), p.said?.[i] ?? ""));
    return p;
  });
  const spotted = []; // what somebody saw in a real result that is wrong with it, or (`missed`) a step only one side of a comparison got: [{ from, text, missed, told }]
  const see = (from, xs = [], missed = false) => { for (const text of xs.map((x) => N.flat(x, 400)).filter(Boolean).slice(0, 5)) if (!spotted.some((s) => s.text === text)) spotted.push({ from, text, missed, told: false }); };
  /** What was seen since the Lead was last asked, as one point for each who looked. */
  const seenNow = () => {
    const news = spotted.filter((s) => !s.told);
    for (const s of news) s.told = true;
    const lines = (xs) => xs.map((s) => `- ${s.text}`).join("\n"), missed = news.filter((s) => s.missed), seen = news.filter((s) => !s.missed);
    return [...(missed.length ? [{ from: missed[0].from, stance: "dispute", about: "steps that only one side gets", text: `${lines(missed)}\nThe comparison isn't even without them. Does the decision stand once both sides have them? Taking over a step that costs nothing goes first in next, before anything is trained, built or paid for.` }] : []),
      ...[...new Set(seen.map((s) => s.from))].map((from) => ({ from, stance: "refine", about: "what a user would notice", text: `In a real result:\n${lines(seen.filter((s) => s.from === from))}\nDoes the answer fix this, or say how? What it doesn't fix goes in next, worst first.` }))];
  };
  /**
   * The Checker looks for what is false and does no research of its own, so this is short, and a claim that held on the same evidence revision is not tested again.
   * Always from another company than the Lead where one can be had: an AI doesn't see its own blind spots.
   */
  const checkIt = Effect.fn(function* (name, lead, d, after, answers = [], rev = "") {
    const o = { book: "judge", other: lead.m.family, like: "manager" }, minutes = after ? 8 : 15;
    const only = d.claims.flatMap((c, i) => (known.get(same(c, rev))?.state === "held" ? [] : [i + 1]));
    if (after && d.claims.length && !only.length) return { ...after, value: { verdicts: [] }, cut: false };
    const r = yield* read(name, "reviewer", "Checker", B.disprove({ goal, answers, decision: without(d), only, fresh: !after }), Shape.Tested, { ...o, after, timeout: `${minutes} minutes`, late: B.timeUp });
    if (r.value?.worktree) theirs.add(r.value.worktree);
    see("Checker", r.value?.missed, true);
    see("Checker", r.value?.spotted);
    return r;
  });
  const judged = (d, rev = "") => weigh(d.claims, ran.ran, recall(known, d.claims.map(whole), checker, rev), ran.blind);
  const against = []; // what experiments showed against the answer: [{ n, point }]
  /**
   * The experiments the Lead still needs once the objections are known, each by a helper of its own. Asked for any earlier, two of three changed nothing,
   * and everybody waited for them. A wrong result would mislead the Lead, so not by the cheapest model. Only what speaks against the answer goes back to the Lead.
   */
  const tries = (d) => Effect.all((d.tests ?? []).slice(0, HELPERS).map((t, i) => Effect.gen(function* () {
    const r = yield* trial(`try ${i + 1}`, `Helper ${i + 1}`, t, (late) => B.tryOut({ test: t, goal, decision: d.decision, late }), { difficulty: "hard", timeout: "20 minutes" });
    if (r.value?.worktree) theirs.add(r.value.worktree);
    see(`Helper ${i + 1}`, r.value?.spotted);
    if (r.value) yield* code(`note try ${i + 1}`, async () => jot({ ...E.experiment(t, r.value, d.decision), model: r.m.id, from: [N.idOf("goal", N.flat(goal, 400))] }));
    const { result = "unclear", weight, found } = r.value ?? {};
    // A toy test can't speak against a method, and neither can it show that the method works.
    const tiny = weight === "thin" && result !== "unclear";
    if (tiny) unproven.push(`An experiment was too small to say: ${short(t.ask, 160)} (${short(found, 200)})`);
    else if (result === "unclear") unproven.push(`An experiment settled nothing: ${short(t.ask, 160)}${found ? ` (${short(found, 200)})` : ""}`);
    else if (result !== "against") notes.push(`${result === "less" ? "An experiment backs the answer, though less than hoped" : "An experiment backs the answer"}: ${found}`);
    if (result === "against" && !tiny) against.push({ n: i, point: { from: `Helper ${i + 1}`, stance: "dispute", about: "an experiment", text: `${t.ask} ${r.value.found}` } });
  })), { concurrency: HELPERS });
  // The test of the answer, Socratic questioning of the Lead, and any vetted preference questions run in parallel once the draft is ready.
  /** Whether the answer follows from its claims, by somebody who neither wrote nor checks them. A small question has too few steps for that. */
  const reasoned = Effect.fn(function* (lead) {
    const { decision, why, claims } = lead.value;
    if (!modes.debate || claims.length < 2 || (yield* sizing).size === "small") return;
    gaps = (yield* reasoning({ read, lead, returns: Shape.Gaps, goal, decision, why, claims }))?.value?.gaps ?? [];
  });
  const testing = Effect.gen(function* () {
    const lead = yield* answering;
    if (!lead.value) return [];
    yield* sizing; // the stages stay in order for whoever looks
    yield* phase("review", "Someone else is trying to prove the answer wrong.");
    // The Wildcard looks for the bold alternative the safe draft passed over, next to the Checker and the Questioner; the Lead rules on it.
    const bolding = config.wildcard === false ? Effect.succeed([]) : Effect.gen(function* () {
      const { points, worktrees } = yield* bold(lead, without(lead.value));
      for (const w of worktrees) if (w) theirs.add(w);
      return points;
    });
    const rev = yield* revOf("first", lead.value);
    const [r, c, argued, wild, asked, , pushed] = yield* Effect.all([
      test("first", lead.value),
      checkIt("check", lead, lead.value, undefined, [], rev),
      modes.debate ? sizing.pipe(Effect.flatMap(({ size }) => challenge(lead, without(lead.value), size))) : Effect.succeed([]),
      bolding,
      askPreferences(lead.value.questions, { summary: lead.value.decision, avoid: [lead.m.family] }),
      reasoned(lead),
      sizing.pipe(Effect.flatMap(({ size }) => push(size, without(lead.value)))),
    ], { concurrency: 7 });
    return [r, c, [...argued, ...wild, ...pushed], asked, rev];
  });
  // Next to everything up to the Lead's last word, so nobody of the council waits for the Librarian.
  const shelving = Effect.gen(function* () {
    const { value } = yield* answering;
    if (value && (yield* sizing).size !== "small") yield* reading;
  });

  let askedUser, lead, scout, ran, checker, points, d, claims;
  const wrongNow = () => claims.filter((c) => c.state === "wrong"), falseNow = () => wrongNow().filter((c) => !c.aside);
  // True, but it carries less than the decision makes of it: the Lead has to say whether the decision still follows.
  const doubts = new Map(); // claim text -> answered
  let gaps = []; // steps of the first answer that don't follow
  const newDoubts = (n) => code(`doubts ${n}`, async () => claims.filter((c) => c.but && !doubts.has(c.text)).map((c) => {
    const p = { from: "Checker", stance: "dispute", about: "how much a claim carries", text: `"${c.text}" is true, but ${c.but} Does the decision still follow?`, claim: c.text };
    const { claim, ...e } = p;
    log({ type: "debate", to: "Lead", ...e, plain: `The Checker has a doubt: ${c.but}` });
    return p;
  }).concat([...clashes(claims.filter((c) => c.state !== "wrong").map((c) => c.text)).map((p) => ({ ...p, claim: p.text })), ...badSteps(n === 1 ? gaps : [], d, claims)].filter((p) => !doubts.has(p.claim)).map((p) => {
    const { claim, ...e } = p;
    log({ type: "debate", to: "Lead", ...e, plain: `The reasoning has a gap: ${short(p.text, 200)}` });
    return p;
  })));
  const fell = []; // reasons to turn something down that didn't hold when the Questioner asked about them
  const turnedDown = Effect.fn(function* (asked) { fell.push(...yield* pressed(lead, d.rulings, asked, (yield* sizing).size)); });
  /**
   * The Lead decides again. Its claims' own tests run again, but the Checker comes back only when the decision is another one now, or had to be: over 27
   * such second looks at a decision that mostly stayed the same, two found something. `n` names the round. False when the Lead gave no answer.
   */
  let heard = 0; // of what the user said, how much there was when the Lead was last asked
  const again = Effect.fn(function* (n, asked, broken, more = {}) {
    heard = yield* code(`heard${n}`, async () => told(id, "Lead").length);
    const s = yield* read(`settle${n}`, "council", "Lead", B.redecide({ points: asked, broken: broken.map((c) => `${c.text} (${c.how})`), changed: [], claims: d.claims, ...more }), Shape.Final, { after: lead });
    if (!s.value) return false;
    d = { ...s.value, claims: merge(d.claims, s.value) };
    asked.forEach((p, i) => p.claim && doubts.set(p.claim, d.rulings.some((r) => r.n === i + 1 && r.stance !== "dispute")));
    yield* code(`log rulings${n}`, async () => s.value.rulings.forEach((r) => {
      const p = asked[r.n - 1], kept = r.stance === "dispute";
      if (p) {
        log({
          type: "debate", from: "Lead", to: p.from, stance: r.stance, about: p.about, text: r.text, ...(p.push && { push: true }),
          plain: `The Lead ${kept ? "kept the answer" : "changed the answer"} on ${p.about}.`,
        });
      }
    }));
    const rev = yield* revOf(`last${n}`, d), stays = checker.value && s.value.changed === false && !broken.some((c) => !c.aside);
    if (stays) checker = { ...checker, value: { ...checker.value, verdicts: [] }, cut: false };
    [ran, checker] = yield* Effect.all([test(`last${n}`, d), stays ? Effect.succeed(checker) : checkIt(`check again${n}`, lead, d, checker.thread ? checker : undefined, askedUser?.answers ?? [], rev), more.ask ? tries(d) : Effect.void, more.ask ? turnedDown(asked) : Effect.void], { concurrency: 4 });
    claims = judged(d, ran.rev ?? rev);
    return true;
  });
  const noReply = (asked) => unproven.push(`The Lead did not answer the objections: ${clip(asked.filter((p) => !p.push).map((p) => p.text).join("; "))}`);

  const settling = Effect.gen(function* () {
    let rev = "";
    [lead, scout, , [ran, checker, points, askedUser, rev]] = yield* Effect.all([answering, scouting, sizing, testing], { concurrency: 4 });
    if (!lead.value) return;
    d = lead.value; claims = judged(d, ran.rev ?? rev);
    const said = yield* code("wishes", async () => told(id, "Lead")), { changed } = askedUser, found = scout?.value?.found;
    heard = said.length;
    const asked = [...askedUser.points, ...points, ...seenNow(), ...(yield* newDoubts(1))];
    const { size } = yield* sizing;
    if (!asked.length && !wrongNow().length && !changed.length && !said.length && !found?.length) return;
    // Now that the answer was tested, the Wildcard knows what fell and what held. It looks while the Lead answers, and only a new idea that holds costs the Lead another turn.
    const seen = `The Lead's answer was tested: ${d.decision}\n${claims.map((c) => `- ${c.text}: ${c.state}. ${c.how}`).join("\n")}${asked.some((p) => p.stance === "dispute") ? `\nWhat was said against it:\n${asked.filter((p) => p.stance === "dispute").map((p) => `- ${p.text}`).join("\n")}` : ""}`;
    const [answered, way] = yield* Effect.all([
      again("", asked, wrongNow(), { changed, found, ask: true }),
      size === "small" ? Effect.succeed(null) : inspired("tested", seen, "The Lead rules on it before the answer is final."),
    ], { concurrency: 2 });
    if (!answered) return void noReply(asked);
    // Still something false in it that matters, a new doubt, or an experiment against it? Once more, with what was just found.
    const more = [...against.sort((a, b) => a.n - b.n).map((x) => x.point), ...fell, ...(yield* newDoubts(2)), ...(way ? [way] : []), ...seenNow(), ...(yield* lateNews("tested"))];
    if ((more.length || falseNow().length) && !(yield* again(" 2", more, falseNow())) && more.length) noReply(more);
  });
  yield* Effect.all([Effect.gen(function* () {
    yield* settling;
    // Said while the Lead was giving its last word, such as "that is fixed already": without this it would go unheard.
    if (!lead.value) return;
    const said = (yield* code("said late", async () => told(id, "Lead").length)) > heard, news = yield* lateNews("last");
    if ((said || news.length) && !(yield* again(" late", news, falseNow())) && news.length) noReply(news);
  }), shelving], { concurrency: 2 });
  if (lead.value) unproven.push(...yield* code("still out", async () => stillOut(running)));
  if (!lead.value) return { failed: `No answer: ${lead.reason ?? "the Lead returned nothing"}` };
  const open = claims.filter((c) => c.state === "unsure");
  if (!checker.value) unproven.push(`${open.length < claims.length ? "The last version was not tested as a whole" : "Nobody could test the answer"}: ${clip(checker.reason, 120)}`);
  else if (checker.cut) unproven.push("The Checker ran out of time, so not everything was tested.");
  if (lead.cut && d === lead.value) unproven.push("The Lead ran out of time, so this is how far it got.");
  if (ran.problem) notes.push(`The claims' own tests could not run: ${ran.problem}`);
  if (checker.m?.family && checker.m.family === lead.m.family) unproven.push("No other company's AI was free, so the answer was tested by an AI of the same company as the Lead's.");
  // The claims themselves say how far each was shown, so here it is only how many.
  if (open.length) unproven.push(`${open.length} of ${count(claims.length, "claim")} not confirmed by anyone else.`);
  const wrong = claims.filter((c) => c.state === "wrong").map((c) => `${c.text} (${c.how})`);
  for (const c of claims) if (c.but && !doubts.get(c.text)) unproven.push(`True, but it may carry less than the decision makes of it: ${short(c.but, 240)}`);
  const beside = claims.filter((c) => c.aside).length;
  if (beside) unproven.push(`${count(beside, "claim")} turned out false, but the decision doesn't rest on ${beside === 1 ? "it" : "them"}.`);

  if (spotted.length) notes.push(...spotted.map((s) => `${s.missed ? "Only one side had it" : "Seen in a real result"}: ${s.text}`));

  // Last, so that the Lead's scripts are there already.
  const scripts = yield* code("keep scripts", async () => { let n = 0; for (const t of theirs) n += await keepScripts(root, t, start.trees, keep); return n; });
  const proof = ran.proof ?? (scripts ? keep : undefined);

  const ok = !falseNow().length;
  const simple = yield* simply({ ok, notes, unproven, answer: { ...d, claims } });
  return yield* code("finish", async () => {
    const answer = {
      decision: d.decision, why: d.why, claims: claims.map(({ aside, but, ...c }) => c), rejected: d.rejected, unsure: d.unsure, next: d.next,
      ...(proof && { proof }), ...(d.askedStatus && { askedStatus: d.askedStatus }), ...(d.bestLead && { bestLead: d.bestLead }),
    };
    const out = {
      branch: "", ok, summary: d.decision, size: "", checks: claims.map((c) => `${c.text}: ${c.mark}`), unfinished: [], droppedTests: [],
      openFindings: wrong, notes, unproven, answer,
    };
    const sure = ok && !unproven.length;
    const decided = jot({ kind: "decision", text: d.decision, why: clip(`${d.why}${sure ? "" : ` Not shown: ${[...wrong, ...open.map((c) => c.text), ...unproven].join("; ")}`}`, 600), by: "the council", proven: sure, model: lead.m.id,
      ...E.answer({ goal, answer, unproven, ok, sure }), from: N.own(root).filter((n) => n.run === id && ["goal", "source", "experiment"].includes(n.kind)).map((n) => n.id) });
    for (const f of E.findings({ goal, claims })) jot({ ...f, from: [N.idOf("goal", N.flat(goal, 400))] });
    // What nobody could show stays open for the next run's Lead, until one settles it with proof, as in a build.
    const where = `asked in the run ${id}, ${new Date().toISOString().slice(0, 10)}`;
    // The same point twice, or an empty one, would take the place of another before the limit.
    const seen = new Set(), points = d.unsure.map((u) => N.flat(u, 400)).filter((u) => u && !seen.has(u.toLowerCase()) && seen.add(u.toLowerCase()));
    for (const text of points.slice(0, OPEN)) jot({ kind: "open", text, why: where, by: "the council", proven: true, end: "open", ...(decided && { from: [decided] }) });
    const closed = [...(lead.value.closed ?? []), ...(d.closed ?? [])].filter((c, i, all) => c.proof && start.left.some((x) => x.id === c.note) && all.findIndex((o) => o.note === c.note) === i);
    for (const c of closed) N.forget(root, c.note, c.proof);
    if (closed.length) notes.push(`Settled ${count(closed.length, "point")} that earlier runs had left open.`);
    try { const first = folder(root) === "none"; if (share(root, root, id)) notes.push(`New notes are in ${FOLDER}. They go along with your next commit.${first ? ` ${FIRST}` : ""}`); } catch (e) { notes.push(`The notes could not be shared: ${clip(e.message, 160)}`); }
    log({ type: "phase", phase: "done", plain: "Finished." });
    const leadLine = simple?.answer ?? withLead(d.decision, d.askedStatus, d.bestLead);
    const plain = needsLeadHeadline(d.askedStatus, d.bestLead)
      ? `${leadLine}${sure ? "" : ok ? " Not everything is confirmed yet." : " Part of this did not hold."}`
      : `${sure ? "" : ok ? "Not everything is confirmed yet. " : "Part of this did not hold. "}${leadLine}`;
    const end = { ...out, plain };
    await finalReport(id, end);
    log({ type: "end", ...end });
    await R.close(root, id);
    await R.drop(root, main.branch);
    return out;
  });
});
