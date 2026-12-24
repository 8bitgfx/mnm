// Plan mode: the council answers, somebody else tests the answer, and code says what held.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { all as notesOf } from "../mnm/memory/notes.mjs";
import { claimKey, evidenceRev, recall } from "../mnm/checks/evidence.mjs";
import { told } from "../mnm/contact/talk.mjs";
import { note } from "../mnm/run/runs.mjs";
import { git, project, sized, swarm, write } from "./fake-swarm.mjs";

const claim = (text, check) => ({ text, how: "ran it", ...(check && { check }) });
const answer = (claims, o = {}) => ({ decision: "Use A.", why: "It is faster.", claims, rejected: [{ option: "B", why: "slow" }], unsure: [], next: ["Switch to A"], ...o });
const held = (...states) => () => ({ verdicts: states.map((state, i) => ({ n: i + 1, state, how: "tried it" })) });
const plan = { config: { mode: "plan" } };

test("a quick question: the Lead answers, the Checker tests it, nobody builds and nothing is left behind", async () => {
  const { out, t3, names, events, dir } = await swarm({
    lead: ({ dir }) => { write(dir, "mnm-proof/a.mjs", "process.exit(0)"); return answer([claim("A is faster", "node mnm-proof/a.mjs")], { worktree: dir }); },
    check: held("held"),
  }, { "Round?": "You decide" }, plan);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(out.unproven, []);
  assert.deepEqual(out.answer.claims.map((c) => c.state), ["checked"]);
  assert.ok(fs.existsSync(path.join(out.answer.proof, "a.mjs")));
  assert.deepEqual([...names].sort(), ["check", "dispatcher", "examine 1", "lead", "wildcard"], "nobody looks things up for a small question, and nothing to settle means no turn for the questions that push");
  const of = (name) => t3.seen.find((s) => s.name === name);
  for (const who of ["check", "examine 1", "wildcard"]) assert.notEqual(of(who).model.instanceId, of("lead").model.instanceId, `the ${who} is another AI than the Lead`);
  assert.match(of("examine 1").brief, /You work like Socrates/);
  assert.equal(git(dir, "branch", "--list", "mnm/*"), "");
  assert.deepEqual(events.filter((e) => e.type === "phase").map((e) => e.phase), ["plan", "review", "done"]);
  // What the panel counts and shows as proof.
  assert.deepEqual(events[0].steps, ["plan", "questions", "review"]);
  assert.ok(events.filter((e) => e.type === "thinking").every((e) => e.step));
  assert.equal(events.find((e) => e.type === "gate").results[0].cmd, "node mnm-proof/a.mjs");
  assert.ok(events.every((e) => e.plain), JSON.stringify(events.find((e) => !e.plain)));
});

test("a claim that fails its own test goes back to the Lead, and only the last answer counts", async () => {
  const { out, names } = await swarm({
    lead: ({ dir }) => answer([claim("A is faster", "node -e \"process.exit(1)\"")], { worktree: dir }),
    settle: ({ dir, brief }) => { assert.match(brief, /A is faster \(Its own check failed/); return { ...answer([claim("B is smaller")], { worktree: dir, decision: "Use B." }), rulings: [] }; },
    check: held("held"),
  }, {}, plan);
  assert.ok(names.includes("check again"));
  assert.equal(out.ok, true); assert.equal(out.answer.decision, "Use B.");
});

test("what nobody else could show is said out loud, and a false claim that stays is not an ok answer", async () => {
  const unsure = await swarm({ lead: ({ dir }) => answer([claim("A", "node -e 0"), claim("B")], { worktree: dir }), check: held("unclear", "held") }, {}, plan);
  assert.deepEqual([unsure.out.ok, unsure.out.unproven], [true, ["1 of 2 claims not confirmed by anyone else."]]);
  assert.deepEqual(unsure.out.answer.claims.map((c) => c.mark), ["passed its own test, not confirmed by anyone else", "held when tested"]);
  const lead = ({ dir }) => answer([claim("A")], { worktree: dir });
  const wrong = await swarm({ lead, settle: (c) => ({ ...lead(c), rulings: [] }), check: held("broken") }, {}, plan);
  assert.equal(wrong.out.ok, false); assert.equal(wrong.out.openFindings.length, 1);
});

test("a Checker who runs out of time hands over what is there, and a verdict stays with a claim that didn't change", async () => {
  const late = () => { throw new Error("the agent's turn was stopped: it was not done after 45m"); };
  const claims = [claim("A"), { ...claim("B"), basis: "measured" }, { ...claim("C"), basis: "argued" }];
  const lead = ({ dir }) => answer(claims, { worktree: dir }), settle = (c) => ({ ...lead(c), rulings: [] });
  const marks = ({ out }) => out.answer.claims.map((c) => c.mark);
  // The first round finds A true and C false. The second one is cut off before it got to A.
  const some = await swarm({
    lead, settle: ({ dir }) => ({ ...answer([...claims.slice(0, 2), { ...claim("D"), basis: "argued" }], { worktree: dir }), rulings: [] }),
    check: held("held", "unclear", "broken"), "check again": late, "check again so far": held("unclear", "held", "unclear"),
  }, {}, plan);
  assert.match(some.t3.seen.find((s) => s.name === "check again so far").brief, /time is up/);
  assert.deepEqual(marks(some), ["held when tested", "held when tested", "only argued, not tested"]);
  assert.match(some.out.answer.claims[0].how, /earlier round/);
  // Nothing at all comes back the second time: what the first round found still counts, also what it found false.
  const none = await swarm({ lead, settle, check: held("held", "unclear", "broken"), "check again": late, "check again so far": late }, {}, plan);
  assert.deepEqual(marks(none), ["held when tested", "measured once, not confirmed by anyone else", "FALSE"]);
  assert.equal(none.out.ok, false);
});

test("a weak point the Questioner lays open reopens the answer, and unsaved changes are part of the question", async () => {
  const dir = project();
  fs.writeFileSync(path.join(dir, "src/a.js"), "export const a = 2;\n");
  let saw = "";
  const { out, names } = await swarm({
    ...sized("normal"), lead: ({ dir }) => { saw = fs.readFileSync(path.join(dir, "src/a.js"), "utf8"); return answer([], { worktree: dir }); },
    "examine 1": () => ({ question: "Faster at what?" }), "examine 2": () => ({ weak: "Nobody measured the reads." }),
    settle: ({ dir, brief }) => { assert.match(brief, /Nobody measured the reads/); return { ...answer([], { worktree: dir }), rulings: [{ n: 1, stance: "dispute", text: "At reading." }] }; },
    check: held(),
  }, {}, { ...plan, dir });
  assert.match(saw, /a = 2/); assert.ok(names.includes("settle")); assert.equal(out.ok, true);
  assert.equal(fs.readFileSync(path.join(dir, "src/a.js"), "utf8"), "export const a = 2;\n");
  assert.equal(git(dir, "stash", "list"), "");
});

test("what is said during a run reaches those it concerns, and the handover never reaches those who judge", async () => {
  const id = "talk-test";
  note(id, { type: "steer", from: "The user", to: "Lead", text: "Use Postgres" });
  note(id, { type: "steer", from: "The user", to: "Core manager", text: "Keep it small" });
  assert.equal(told(id, "Core manager").length, 2); assert.equal(told(id, "Other manager").length, 1); assert.equal(told(id, "Checker", true).length, 2);
  const { t3 } = await swarm({ lead: ({ dir }) => answer([], { worktree: dir }), check: held() }, {}, { ...plan, payload: { notes: "I am sure A wins", from: "agent" } });
  const brief = (n) => t3.seen.find((s) => s.name === n).brief;
  assert.match(brief("lead"), /I am sure A wins/); assert.match(brief("examine 1"), /I am sure A wins/);
  assert.doesNotMatch(brief("check"), /I am sure A wins/);
});

test("with an automatic reasoning level, the Dispatcher's pick counts for the Lead and for whoever tests the answer", async () => {
  const effort = { council: "auto", manager: "auto", worker: { easy: "auto", medium: "auto", hard: "auto" } };
  const { t3 } = await swarm({
    ...sized("small", [], "max"), lead: ({ dir }) => answer([claim("A")], { worktree: dir }), check: held("held"),
  }, {}, { config: { mode: "plan", effort } });
  const level = (name) => t3.seen.find((s) => s.name === name).model.options?.[0].value;
  assert.deepEqual([level("lead"), level("check")], ["max", "high"]);
});

test("the Checker only looks for what is false: what held is not tested again, and a side claim that is wrong starts no new round", async () => {
  const lead = ({ dir }) => answer([claim("A"), claim("B")], { worktree: dir });
  const broken = (n, matters) => ({ n, state: "broken", how: "tried it", matters });
  const again = await swarm({
    lead, settle: ({ dir }) => ({ ...answer([claim("A"), claim("C")], { worktree: dir }), rulings: [] }),
    check: () => ({ verdicts: [{ n: 1, state: "held", how: "tried it" }, broken(2, true)] }), "check again": () => ({ verdicts: [broken(2, false)] }),
  }, {}, plan);
  assert.match(again.t3.seen.find((s) => s.name === "check again").brief, /Check only claim 2;/);
  assert.ok(!again.names.includes("settle 2"), again.names.join()); assert.equal(again.out.ok, true);
  assert.deepEqual(again.out.answer.claims.map((c) => c.state), ["checked", "wrong"]);
  assert.match(again.out.unproven.join(), /1 claim turned out false, but the decision doesn't rest on it/);
  // Nothing is left to check when the Lead only took the false claim out.
  const out = await swarm({
    lead, settle: ({ dir }) => ({ ...answer([claim("A")], { worktree: dir }), rulings: [] }),
    check: () => ({ verdicts: [{ n: 1, state: "held", how: "tried it" }, broken(2, true)] }),
  }, {}, plan);
  assert.ok(!out.names.includes("check again")); assert.deepEqual([out.out.ok, out.out.unproven], [true, []]);
});

test("a claim that is true but carries little goes back to the Lead, and a doubt he turns down is said out loud", async () => {
  const lead = ({ dir }) => answer([claim("A")], { worktree: dir });
  const run = (stance) => swarm({
    lead, settle: ({ dir, brief }) => { assert.match(brief, /"A" is true, but only 5 of 29 show it\. Does the decision still follow\?/); return { ...lead({ dir }), rulings: [{ n: Number(/(\d+)\. Checker/.exec(brief)[1]), stance, text: "Because." }] }; },
    check: () => ({ verdicts: [{ n: 1, state: "held", how: "counted it", but: "only 5 of 29 show it." }] }),
  }, {}, plan);
  const kept = await run("dispute"), changed = await run("agree");
  assert.match(kept.out.unproven.join(), /may carry less than the decision makes of it: only 5 of 29/);
  assert.match(kept.out.answer.claims[0].how, /But: only 5 of 29/);
  assert.deepEqual(changed.out.unproven, []); assert.ok(!changed.names.includes("settle 2"));
});

test("the scripts a verdict names are kept with the Lead's, without writing over those", async () => {
  const { out } = await swarm({
    lead: ({ dir }) => { write(dir, "mnm-proof/a.mjs", "process.exit(0)"); return answer([claim("A", "node mnm-proof/a.mjs")], { worktree: dir }); },
    check: ({ dir }) => {
      write(dir, "mnm-proof/a.mjs", "mine"); write(dir, "mnm-proof/r2.mjs", "own test"); write(dir, "mnm-proof/big.bin", "x".repeat(1000001));
      return { verdicts: [{ n: 1, state: "held", how: "mnm-proof/r2.mjs" }], worktree: dir };
    },
  }, {}, plan);
  const own = fs.readdirSync(out.answer.proof).find((f) => fs.statSync(path.join(out.answer.proof, f)).isDirectory());
  const has = (f) => fs.existsSync(path.join(out.answer.proof, f)) && fs.readFileSync(path.join(out.answer.proof, f), "utf8");
  assert.deepEqual([has("r2.mjs"), has("big.bin")], ["own test", false]);
  assert.deepEqual([has("a.mjs"), has(`${own}/a.mjs`)], ["process.exit(0)", "mine"]);
});

test("a Lead who runs out of time hands over the best answer so far instead of losing it", async () => {
  const late = () => { throw new Error("the agent's turn was stopped: it was not done after 30m"); };
  const { out, t3, events } = await swarm({ lead: late, "lead so far": ({ dir }) => answer([claim("A")], { worktree: dir }), check: held("held") }, {}, plan);
  const brief = (n) => t3.seen.find((s) => s.name === n).brief;
  assert.doesNotMatch(brief("lead"), /30 minutes/); assert.match(brief("lead so far"), /time is up/);
  assert.equal(out.answer.decision, "Use A."); assert.match(out.unproven.join(), /The Lead ran out of time/);
  assert.equal(events.find((e) => e.type === "said" && e.who === "Lead").ok, true);
});

test("experiments come after the objections, and only a result against the answer goes back to the Lead", async () => {
  const asks = (...l) => l.map((ask) => ({ ask, steps: ["Run a.mjs", "Count the errors"], against: "More than 5 errors" }));
  const lead = ({ dir }) => answer([claim("A")], { worktree: dir });
  const settle = ({ dir }) => ({ decision: "Use B.", why: "Safer.", claims: [claim("B")], rejected: [], unsure: [], next: [], worktree: dir, rulings: [], tests: asks("One?", "Two?", "Three?", "Four?") });
  const tried = (result, found, weight) => ({ dir }) => { write(dir, `mnm-proof/${result}.mjs`, result); return { result, found, worktree: dir, ...(weight && { weight }) }; };
  let last = "";
  const { out, names, t3, events } = await swarm({
    lead, check: held("broken"), settle, "check again": held("held"),
    "try 1": tried("for", "It took 3 ms."), "try 2": tried("against", "It broke at 10."), "try 3": tried("unclear", "Too noisy."),
    "settle 2": ({ dir, brief }) => { last = brief; return { ...answer([claim("C")], { worktree: dir, decision: "Use C." }), rulings: [], tests: asks("Five?") }; }, "check again 2": held("held"),
  }, {}, plan);
  const of = (n) => t3.seen.find((s) => s.name === n).brief;
  assert.ok(names.indexOf("try 1") > names.indexOf("settle"), names.join());
  assert.equal(names.filter((n) => n.startsWith("try")).length, 3, "at most three, and only once");
  assert.doesNotMatch(of("lead"), /- tests:/); assert.match(of("settle"), /- tests: usually none/); assert.doesNotMatch(last, /- tests:/);
  assert.match(last, /Helper 2 \(dispute\)[^\n]*Two\? It broke at 10/); assert.doesNotMatch(last, /3 ms|Too noisy/);
  assert.deepEqual([out.ok, out.answer.decision], [true, "Use C."]);
  assert.match(of("try 1"), /^\[MnM swarm\][\s\S]*Use B\.[\s\S]*One\?[\s\S]*2\. Count the errors[\s\S]*More than 5 errors/);
  // Exact steps to follow: notes and general advice only pull a helper away from them.
  assert.doesNotMatch(of("try 1"), /Notes from earlier work|Quality first|# Helpers:/);
  assert.match(out.notes.join(), /backs the answer: It took 3 ms/); assert.match(out.unproven.join(), /settled nothing: Three\?/);
  assert.ok(fs.existsSync(path.join(out.answer.proof, "against.mjs")));
  assert.equal(events.find((e) => e.type === "said" && e.who === "Helper 1").role, "worker");
  // A toy test condemns nothing, and a near miss is no failure: neither makes the Lead think again.
  const weak = await swarm({
    lead, check: held("broken"), settle, "check again": held("held"), "try 1": tried("against", "Worse after 10 steps.", "thin"), "try 2": tried("less", "8% better, not 10%.", "solid"), "try 3": tried("for", "Fine."),
  }, {}, plan);
  assert.ok(!weak.names.includes("settle 2"));
  assert.match(weak.out.unproven.join(), /too small to say: One\? \(Worse after 10/); assert.match(weak.out.notes.join(), /less than hoped: 8% better/);
});

test("a claim that stays is named by its number: it keeps its words, and neither the Checker nor its own test looks again", async () => {
  const count = path.join(project(), "runs.txt"), ran = `node -e "require('fs').appendFileSync('${count.replaceAll("\\", "/")}','x')"`;
  const { out, t3 } = await swarm({
    lead: ({ dir }) => answer([claim("A", ran), claim("B")], { worktree: dir }), check: held("held", "broken"),
    settle: ({ dir, brief }) => { assert.match(brief, /# Your claims so far\n1\. A\n2\. B/); return { ...answer([claim("C")], { worktree: dir }), keep: [1, 1, 9], rulings: [] }; },
    "check again": () => ({ verdicts: [{ n: 2, state: "held", how: "tried it" }] }),
  }, {}, plan);
  assert.match(t3.seen.find((s) => s.name === "check again").brief, /Check only claim 2;/);
  assert.deepEqual(out.answer.claims.map((c) => [c.text, c.state]), [["A", "checked"], ["C", "checked"]]);
  assert.equal(fs.readFileSync(count, "utf8"), "x");
});

test("what an answer leaves unsure is remembered as open, at most 8, until a later Lead settles it with proof", async () => {
  const unsure = Array.from({ length: 10 }, (_, i) => `Open point ${i + 1}`);
  const first = await swarm({ lead: ({ dir }) => answer([claim("A")], { worktree: dir, unsure }), check: held("held") }, {}, plan);
  const left = notesOf(first.dir).filter((n) => n.kind === "open");
  assert.deepEqual(left.map((n) => n.text), unsure.slice(0, 8), "a question run left nothing open for the next one");
  assert.ok(left.every((n) => n.by === "the council" && n.end === "open" && n.from?.length === 1));
  const next = await swarm({
    lead: ({ dir }) => answer([claim("A")], { worktree: dir, closed: [{ note: left[0].id, proof: "Measured it: 3x." }, { note: "n_invented", proof: "x" }, { note: left[1].id, proof: "" }] }), check: held("held"),
  }, {}, { ...plan, dir: first.dir });
  assert.match(next.t3.seen.find((s) => s.name === "lead").brief, new RegExp(`Left open by earlier runs[^]*Open point 1 \\(asked in the run [^)]*\\) \\[${left[0].id}\\][^]*return it in closed`));
  const still = notesOf(first.dir).filter((n) => n.kind === "open").map((n) => n.id);
  assert.ok(!still.includes(left[0].id), "settled with proof"); assert.ok(still.includes(left[1].id), "no proof, no closing");
  assert.match(next.out.notes.join(), /Settled 1 point that earlier runs had left open/);
});

test("an open point said twice, or empty, doesn't push another one past the limit", async () => {
  const twice = Array.from({ length: 8 }, () => "Does it handle empty input?");
  const { dir } = await swarm({ lead: ({ dir }) => answer([claim("A")], { worktree: dir, unsure: ["", ...twice, "does it handle  empty input?", "What happens at peak load?"] }), check: held("held") }, {}, plan);
  assert.deepEqual(notesOf(dir).filter((n) => n.kind === "open").map((n) => n.text), ["Does it handle empty input?", "What happens at peak load?"]);
});

test("plan mode: vetted preference answers reach settle and check again, and turning debate off drops questions from steps", async () => {
  const q = { context: "Both options work well, and your preference decides whether we optimize for speed or clarity.", question: "Which matters more here?", choices: ["Speed", "Clarity"] };
  const lead = ({ dir }) => answer([claim("A is fast")], { worktree: dir, questions: [q] });
  const { out, t3, names } = await swarm({
    lead,
    settle: ({ dir, brief }) => { assert.match(brief, /Which matters more here\? Clarity/); return { ...answer([claim("A is clear")], { worktree: dir, decision: "Use A clearly." }), rulings: [] }; },
    check: held("held"),
    "check again": held("held"),
  }, { "Which matters more here?": "Clarity" }, plan);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(!names.includes("questioner") && names.includes("vet questions") && names.includes("examine 1"));
  assert.match(t3.seen.find((s) => s.name === "check again").brief, /Which matters more here\? Clarity/);

  const noDebate = await swarm({ lead: ({ dir }) => answer([claim("A")], { worktree: dir }), check: held("held") }, {}, { config: { mode: "plan", council: { debate: false } } });
  assert.equal(noDebate.out.ok, true);
  assert.deepEqual(noDebate.events[0].steps, ["plan", "review"]);
  assert.ok(!noDebate.names.includes("examine 1"));
});

test("evidence invalidation: changed check, method, or worktree revision invalidates cached verdicts of the Checker", async () => {
  const known = new Map();
  const c1 = { text: "A holds", check: "node a.mjs", how: "measured", basis: "measured" };
  const first = recall(known, [c1], { value: { verdicts: [{ n: 1, state: "held", how: "verified v1" }] }, cut: false }, "rev-1");
  assert.equal(first[0].state, "held");
  assert.ok(known.has(claimKey(c1, "rev-1")));
  // Same claim and revision reuses the cached verdict when a later round is cut short.
  const reused = recall(known, [c1], { value: null, cut: true }, "rev-1");
  assert.equal(reused.length, 1);
  assert.match(reused[0].how, /earlier round/);
  // Changed revision, check command, or method invalidates the old verdict.
  assert.deepEqual(recall(known, [c1], { value: null, cut: true }, "rev-2"), []);
  assert.deepEqual(recall(known, [{ ...c1, check: "node b.mjs" }], { value: null, cut: true }, "rev-1"), []);
  assert.deepEqual(recall(known, [{ ...c1, how: "different" }], { value: null, cut: true }, "rev-1"), []);

  const dir = project();
  // The proof imports this file and its command doesn't name it, so any change has to count, also in names that git puts in quotes.
  for (const f of ["src/target.js", "data/my numbers.csv", "données.txt"]) {
    write(dir, f, "one\n");
    const before = await evidenceRev(dir);
    assert.equal(await evidenceRev(dir), before, "nothing changed");
    write(dir, f, "two\n");
    assert.notEqual(await evidenceRev(dir), before, `${f} changed, so what stood on it is tested again`);
  }
  write(dir, ".gitignore", "*.csv\n"); write(dir, "out/big.csv", "1\n");
  const on = [{ check: "node check.mjs out/big.csv" }], ignored = await evidenceRev(dir, on);
  write(dir, "out/big.csv", "2\n");
  assert.notEqual(await evidenceRev(dir, on), ignored, "an ignored file that the check names");
  const inner = path.join(dir, "vendor");
  write(inner, "lib.js", "1\n"); git(inner, "init", "-q"); git(inner, "add", "."); git(inner, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "a");
  write(inner, "lib.js", "2\n");
  const nested = await evidenceRev(dir);
  write(inner, "lib.js", "3\n");
  assert.notEqual(await evidenceRev(dir), nested, "a file in a repo inside this one, of which git only names the folder");
  const clean = await evidenceRev(dir);
  write(dir, "src/__pycache__/a.pyc", "made by running it\n");
  assert.equal(await evidenceRev(dir), clean, "what a check leaves behind by itself is no change");

  write(dir, "mnm-proof/check.mjs", "console.log(1);\n");
  const r1 = await evidenceRev(dir);
  write(dir, "mnm-proof/check.mjs", "console.log(2);\n");
  const r2 = await evidenceRev(dir);
  assert.notEqual(r1, r2, "editing proof script must change evidenceRev");
});

test("a check that passed runs again once the code it imports has changed", async () => {
  const { prove } = await import("../mnm/run/decide.mjs"); // needs what fake-swarm.mjs sets up
  const root = project(), dir = `${root}-lead`, keep = `${root}-proof`;
  git(root, "worktree", "add", "-q", "--detach", dir);
  write(dir, "src/area.mjs", "export const area = (w, h) => w * h;\n");
  write(dir, "check.mjs", 'import { area } from "./src/area.mjs";\nprocess.exit(area(3, 2) === 6 ? 0 : 1);\n');
  const d = { ...answer([claim("area multiplies", "node check.mjs")]), worktree: dir }, passed = new Map();
  const one = await prove(root, d, [], keep, passed);
  assert.deepEqual(one.ran, [true], JSON.stringify(one));
  passed.set(claimKey(d.claims[0], one.rev), "it passed before");
  assert.deepEqual((await prove(root, d, [], keep, passed)).said, ["it passed before"], "nothing changed, so it isn't run again");
  write(dir, "src/area.mjs", "export const area = (w, h) => w + h;\n");
  assert.deepEqual((await prove(root, d, [], keep, passed)).ran, [false], "the old pass says nothing about the new code");
});

test("a decision that stays as it was isn't tested a second time, unless something that matters had broken", async () => {
  const run = async (state, changed) => (await swarm({
    lead: ({ dir }) => answer([claim("A")], { worktree: dir }), wildcard: () => ({ idea: "Something bold" }), check: held(state),
    settle: ({ dir }) => ({ ...answer([claim("B")], { worktree: dir }), changed, rulings: [{ n: 1, stance: "dispute", text: "Because." }] }), "check again": held("held"),
  }, {}, plan)).names.includes("check again");
  assert.deepEqual([await run("held", false), await run("held", true), await run("broken", false)], [false, true, true]);
});

test("a claim whose test passes on a wrong value too loses its mark, whatever the Checker says", async () => {
  const both = (text, check, fails) => ({ ...claim(text, check), fails });
  const { out, t3, events } = await swarm({
    lead: ({ dir }) => answer([both("A", "exit 0", "exit 0"), both("B", "exit 0", "exit 1"), claim("C", "exit 0")], { worktree: dir }), check: held("held", "held", "unclear"),
  }, {}, plan);
  assert.deepEqual(out.answer.claims.map((c) => [c.state, c.mark]), [["unsure", "not shown: its own test passes on a wrong value too"], ["checked", "held when tested"], ["unsure", "passed its own test, not confirmed by anyone else"]]);
  assert.equal(out.answer.claims[0].check, undefined, "a test that shows nothing isn't offered to anyone to run again");
  const gate = events.find((e) => e.type === "gate");
  assert.equal(gate.ok, false); assert.match(gate.plain, /1 claim came with a test that passes on a wrong value/);
  assert.match(t3.seen.find((s) => s.name === "lead").brief, /fails, the same script on a deliberately wrong value/);
});

test("what passed counts only for the same wrong value", async () => {
  const { prove, weigh } = await import("../mnm/run/decide.mjs");
  const root = project(), dir = `${root}-lead`, keep = `${root}-proof`;
  git(root, "worktree", "add", "-q", "--detach", dir);
  const d = (fails) => ({ ...answer([{ ...claim("A", "exit 0"), ...(fails && { fails }) }]), worktree: dir }), passed = new Map();
  const rev = (await prove(root, d(), [], keep, passed)).rev;
  passed.set(claimKey(d().claims[0], rev), "it passed before");
  assert.deepEqual((await prove(root, d("exit 0"), [], keep, passed)).ran, [null], "the pass without a wrong value says nothing about this");
  assert.deepEqual((await prove(root, d("exit 1"), [], keep, passed)).ran, [true]);
  assert.equal(weigh(d("exit 0").claims, [null], [{ n: 1, state: "broken", how: "saw it" }], [true])[0].state, "wrong", "found false by somebody else stays false");
});

test("what the user says while the Lead gives its last word still counts, and is asked about once", async () => {
  let turns = 0;
  const settle = ({ dir }) => { if (++turns === 1) note(process.env.MNM_TEST_RUN, { type: "steer", from: "The user", to: "Lead", text: "The four flaws are fixed already" }); return { ...answer([claim("A")], { worktree: dir }), rulings: [{ n: 1, stance: "agree", text: "yes" }] }; };
  const { names, t3 } = await swarm({ ...sized("normal"), lead: ({ dir }) => answer([claim("A")], { worktree: dir }), "examine 1": () => ({ question: "Why?" }), "examine 2": () => ({ weak: "Nobody looked." }), settle, "settle late": settle, check: held("held") }, {}, { ...plan, before: (id) => { process.env.MNM_TEST_RUN = id; } });
  assert.equal(names.filter((n) => n === "settle late").length, 1, names.join()); assert.match(t3.seen.find((s) => s.name === "settle late").brief, /four flaws are fixed already/);
});
