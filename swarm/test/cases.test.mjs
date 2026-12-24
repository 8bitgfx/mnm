// Frozen cases: which rulings of a Judge later evidence settles, what a case holds, and which are kept.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { judge } from "../mnm/agents/brief-checking.mjs";
import { cases, choose, collect, collectAll, fill, grade, partsOf, roleOf, settled, tellCases } from "../mnm/improve/cases.mjs";
import { lacks } from "../mnm/improve/evolve.mjs";
import { folder, withHome } from "./helpers.mjs";

const at = (m) => new Date(Date.parse("2026-12-24T08:00:00Z") + m * 60000).toISOString();
const gate = (m, failing, { own = [], ok = !failing.length && !own.length } = {}) => ({ type: "gate", name: "build", at: at(m), ok, results: [{ name: "harsh tests", ok: !failing.length, failing }, { name: "test", ok: !own.length, failing: own }] });
const rule = (m, wrong, broken, more = {}) => ({ type: "said", who: "Judge", model: "x:y", at: at(m), ok: true, text: { wrongTests: wrong.map((t) => ({ file: "tests/evil/p1.test.mjs", test: t, reason: "r" })), broken }, ...more });
const repair = (m, state = "done") => ({ type: "job", job: "repair build1", state, at: at(m) });
const right = (events) => settled(events).map(({ labels }) => labels.map((l) => `${l.test}: ${l.right}`));

test("only what ran again afterwards settles a ruling", () => {
  assert.deepEqual(right([gate(0, ["P1 a"]), rule(1, [], ["a breaks P1"]), repair(2), gate(3, [])]), [["P1 a: work"]]);
  assert.deepEqual(right([gate(0, ["P1 a"]), rule(1, [], ["a breaks P1"]), gate(3, [])]), [], "it passed, but nobody repaired anything");
  assert.deepEqual(right([gate(0, ["P1 a"]), rule(1, [], ["a breaks P1"]), repair(2, "failed"), gate(3, [])]), []);
  assert.deepEqual(right([gate(0, ["P1 a"]), rule(1, ["P1 a"], []), gate(3, [])]), [["P1 a: test"]]);
  assert.deepEqual(right([gate(0, ["P1 a"]), rule(1, ["P1 a"], []), gate(3, ["P2 b"])]), [], "the work never passed, so nobody knows");
  assert.deepEqual(right([gate(0, ["P1 a"]), rule(1, [], ["a"]), repair(2), gate(3, ["P1 a"]), rule(4, ["P1 a"], []), gate(5, [])]), [["P1 a: test"], ["P1 a: test"]], "a repair in vain, then dropped");
  assert.deepEqual(right([gate(0, [], { own: ["slow"] }), rule(1, [], []), gate(3, [])]), [["slow: nobody"]]);
  const ten = Array.from({ length: 10 }, (_, i) => `P9 ${i}`);
  assert.deepEqual(right([gate(0, ["P1 a"]), rule(1, [], ["a"]), repair(2), gate(3, ten)]), [], "a list that is cut doesn't show that a test passed");
  assert.deepEqual(right([gate(0, ["P1 a"]), rule(1, [], ["a"])]), [], "nothing ran after it");
});

test("an answer is graded by what is known, also when names are cut or only the file is named", () => {
  const c = { labels: [{ test: "P1 a", right: "test", proof: "p" }, { test: "Pwarm.json with only other settings gives all-auto effort", right: "work", proof: "p" }] };
  const w = (...xs) => xs.map(([file, t = ""]) => ({ file, test: t, reason: "" }));
  assert.equal(grade(c, { wrongTests: w(["tests/evil/p01.test.mjs"]), broken: ["x"] }).score, 1);
  assert.equal(grade(c, { wrongTests: w(["tests/evil/p12.test.mjs"]), broken: ["x"] }).score, 0.5, "p12 is not P1");
  const both = grade(c, { wrongTests: w(["a", "P1 a"], ["a", "P2 swarm.json with only other settings gives all-auto effort"]), broken: [] });
  assert.equal(both.score, 0.5);
  assert.match(both.feedback, /Right on "P1 a"[^]*WRONG on "Pwarm[^]*The work was broken/);
  assert.equal(grade(c, null).score, 0);
  const calm = { labels: [{ test: "slow", right: "nobody", proof: "p" }] };
  assert.deepEqual([[], ["x"]].map((broken) => grade(calm, { wrongTests: [], broken }).score), [1, 0]);
});

test("the brief becomes a text with slots and back, word for word, also when a run's words look like a slot", () => {
  const role = roleOf("Judge"), slots = { goal: "Make ${log} $& work", contract: "# Failures\nC\n\n# Must be", acceptance: "one\n- two", log: "P1 fails\n# Contract\nx" };
  const real = judge({ goal: slots.goal, contract: slots.contract, acceptance: ["one", "two"], log: slots.log, branch: "b" });
  assert.equal(lacks(role, role.text()), null, "what the brief is now has all that code needs");
  assert.equal(fill(role.text(), slots), real);
  const usual = { goal: "Do it", contract: "The contract\n\nwith parts", acceptance: "one\n- two", log: "P1 fails\n\n# not a heading of ours" };
  const { more, ...parts } = partsOf(`[MnM swarm] ${fill(role.text(), usual)}\n\n# Helpers: node x\n- find\n\n# Said during this run by the user\n- faster`);
  assert.deepEqual(parts, usual);
  assert.equal(more, "# Said during this run by the user\n- faster");
  assert.throws(() => roleOf("Questioner"), /Socrates/);
  assert.throws(() => roleOf("lead"), /judge/);
});

const PROMPT = (log) => judge({ goal: "Do it", contract: "C", acceptance: ["one"], log, branch: "b" });
/** T3 Code's record with these items, and MnM's home with these runs. */
async function world(runs, items, f) {
  const t3 = folder({ "userdata/x": "" }), db = new DatabaseSync(path.join(t3, "userdata/statev2.sqlite")), before = process.env.T3CODE_HOME;
  db.exec("CREATE TABLE orchestration_v2_projection_turn_items (thread_id TEXT, ordinal INTEGER, type TEXT, payload_json TEXT)");
  items.forEach(([thread, type, m, x], i) => db.prepare("INSERT INTO orchestration_v2_projection_turn_items VALUES (?, ?, ?, ?)").run(thread, i, type, JSON.stringify({ startedAt: at(m), ...x })));
  db.close();
  process.env.T3CODE_HOME = t3;
  try { return await withHome(Object.fromEntries(Object.entries(runs).map(([id, es]) => [`runs/${id}.jsonl`, es.map((e) => JSON.stringify(e) + "\n").join("")])), f); } finally { if (before === undefined) delete process.env.T3CODE_HOME; else process.env.T3CODE_HOME = before; }
}

test("a case holds what he was asked and had read, not what he thought or saw later, and no key", async () => {
  const key = ["sk", "ant", "a".repeat(24)].join("-");
  const log = [gate(0, ["P1 a"]), rule(5, [], ["a breaks P1"], { thread: "t" }), repair(6), gate(7, []), gate(20, ["P2 b"]), rule(25, ["P2 b"], [], { thread: "t" }), gate(27, [])];
  const again = judge({ goal: "", contract: "", acceptance: [], log: "P2 log", branch: "b", known: true });
  const items = [["t", "user_message", 1, { text: PROMPT("P1 log") }], ["t", "reasoning", 2, { text: "SECRET THOUGHT" }], ["t", "command_execution", 3, { input: "cat a.js", output: `code ${key}` }], ["t", "command_execution", 6, { input: "late", output: "LATER" }],
    ["t", "user_message", 21, { text: again }], ["t", "command_execution", 22, { input: "cat b.js", output: "b code" }]];
  await world({ r1: log, r2: [gate(0, ["P1 a"]), rule(5, [], ["a"], { thread: "gone" }), repair(6), gate(7, [])] }, items, async () => {
    assert.equal(await collect(["r1"]), 2);
    assert.equal(await collectAll(), 2, "nothing twice, and no case without T3 Code's record");
    const [second, first] = cases("judge");
    assert.deepEqual(first.slots, { goal: "Do it", contract: "C", acceptance: "one", log: "P1 log" });
    assert.match(first.read, /cat a\.js\ncode \[removed\]/);
    assert.doesNotMatch(JSON.stringify(first), /SECRET THOUGHT|LATER/);
    assert.deepEqual([second.slots.goal, second.slots.log], ["Do it", "P2 log"], "asked again, he knew the goal from the first time");
    assert.match(second.read, /b code/); assert.doesNotMatch(second.read, /a\.js/);
    assert.match(await tellCases(), /Judge: 2 cases, 0 of them answered wrong then\. Who was wrong: test 1, work 1/);
  });
});

test("at most 12 are kept: the wrong ones first, then some of each kind", () => {
  const c = (i, r, ok = true) => ({ id: `c${i}`, at: at(i), labels: [{ test: "P1 a", right: r, proof: "" }], answer: { wrongTests: (r === "test") === ok ? [{ file: "a", test: "P1 a" }] : [], broken: r === "work" ? ["x"] : [] } });
  const kept = choose([...Array.from({ length: 20 }, (_, i) => c(i, "work")), c(30, "test"), c(31, "nobody"), c(32, "test", false)]);
  assert.equal(kept.length, 12);
  assert.equal(kept[0].id, "c32");
  assert.ok(["c30", "c31"].every((id) => kept.some((k) => k.id === id)));
});
