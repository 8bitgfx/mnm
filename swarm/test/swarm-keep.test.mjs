// Whole runs: nothing that was done gets lost or done twice, nobody waits for what they don't need, and single tests can be wrong.
import assert from "node:assert/strict";
import { test } from "node:test";
import { evilTest, git, project, script, sized, swarm, task, write } from "./fake-swarm.mjs";

const add = "export const add = (a, b) => a + b;\n";
const file = (dir, f, text = add) => { write(dir, f, text); return { worktree: dir, summary: `${f} works` }; };
const lane = (id, tasks) => ({ id, title: id, goal: id, manager: "", tasks });
const plan = (...lanes) => () => ({ summary: "Parts.", contract: "c", acceptance: [], lanes });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const late = () => { throw new Error("the agent's turn was stopped: it was not done after 45m"); };

test("a check that T3 cuts off and starts again while others finish is done once, and its work counts", async () => {
  const dir = project();
  // The checks of the first job are still going when the other agents finish, and each of those makes T3 start over.
  write(dir, "test/slow.test.js", "import test from 'node:test'; test('slow', async () => { await new Promise((r) => setTimeout(r, 1500)); });\n");
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "slow");
  const soon = (ms, f) => async (c) => { await wait(ms); return file(c.dir, f); };
  const { out, t3, events, names } = await swarm({
    ...sized("normal"), lead: plan(lane("x", [task("add")]), lane("y", [task("b"), task("c"), task("d")])),
    "1-x": ({ dir: d }) => file(d, "src/add.js"), "2-y b 0": soon(600, "src/b.js"), "2-y c 0": soon(1000, "src/c.js"), "2-y d 0": soon(1400, "src/d.js"),
  }, {}, { dir, replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(t3.twice() > 0, "T3 never started a step twice, so this proves nothing");
  const of = events.filter((e) => e.type === "job" && e.job === "1-x add").map((e) => e.state);
  assert.deepEqual(of, ["working", "done"]);
  assert.ok(!names.some((n) => / again$| finish /.test(n)), names.join());
});

test("work that conflicts with newer work is joined by whoever did it, not built again by somebody else", async () => {
  let first; const merged = new Promise((r) => (first = r));
  const { out, names, t3, show } = await swarm({
    ...sized("normal"), lead: plan(lane("x", [task("add"), task("one"), task("two")])),
    "1-x add 0": ({ dir }) => file(dir, "src/add.js"),
    "1-x one 0": ({ dir }) => { setTimeout(first, 2500); return file(dir, "src/a.js", "export const a = 2;\n"); },
    "1-x two 0": async ({ dir }) => { await merged; return file(dir, "src/a.js", "export const a = 3;\n"); },
    "1-x two 0 again": ({ dir, brief }) => {
      const branch = /git merge --no-commit (\S+)`/.exec(brief)[1];
      assert.throws(() => git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "--no-commit", branch));
      return file(dir, "src/a.js", "export const a = 23;\n");
    },
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(t3.seen.find((s) => s.name === "1-x two 0 again").brief, /conflicts with newer work in: src\/a\.js/);
  assert.ok(!names.includes("1-x two 1"));
  assert.match(show("src/a.js"), /23/);
});

test("the parts are joined and their gaps closed while the hidden tests are still being written", async () => {
  let gapClosed; const closed = new Promise((r) => (gapClosed = r)), good = script();
  const { out } = await swarm({
    ...sized("normal"), lead: plan(lane("x", [task("add"), task("b")])),
    "1-x add 0": ({ dir }) => file(dir, "src/add.js"), "1-x b 0": () => { throw new Error("crashed"); }, "1-x b 1": () => { throw new Error("crashed"); },
    "1-x finish b 0": ({ dir }) => { setTimeout(gapClosed, 100); return file(dir, "src/b.js"); },
    // Would wait for ever if the joining waited for this.
    breaker: async (c) => { await closed; return good(c); },
  });
  assert.equal(out.ok, true, JSON.stringify(out));
});

test("one wrong test is dropped without its file, and nothing is run or repaired for it", async () => {
  const { out, names, events, show } = await swarm({
    breaker: ({ dir }) => {
      write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5)); test('letters', () => assert.equal(add('a', 1), 7));"));
      return { worktree: dir, summary: "Not covered: negative numbers.", command: "node --test tests/evil/add.test.js" };
    },
    judge: () => ({ wrongTests: [{ file: "tests/evil/add.test.js", test: "letters", reason: "nobody promised letters" }], broken: [] }),
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(out.droppedTests, ["tests/evil/add.test.js letters: nobody promised letters"]);
  assert.match(out.checks.join(), /harsh tests: passed, apart from 1 hidden test ruled wrong/);
  assert.match(show("tests/evil/add.test.js"), /letters/);
  assert.ok(!names.some((n) => n.startsWith("repair")));
  assert.equal(events.filter((e) => e.type === "checks" && e.name === "build1").length, 0);
  assert.match(out.notes.join(), /Not covered: negative numbers/);
});

test("a Judge that calls a test wrong in its words but not in its list is asked again, and the test is dropped", async () => {
  const blame = "TEST AT FAULT, NOT THE WORK - letters in tests/evil/add.test.js demands what nobody promised";
  const { out, names, t3 } = await swarm({
    breaker: ({ dir }) => {
      write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5)); test('letters', () => assert.equal(add('a', 1), 7));"));
      return { worktree: dir, summary: "t", command: "node --test tests/evil/add.test.js" };
    },
    judge: () => ({ wrongTests: [], broken: [blame] }),
    "judge build1 shorter": () => ({ wrongTests: [{ file: "tests/evil/add.test.js", test: "letters", reason: "nobody promised letters" }], broken: [] }),
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(names.includes("judge build1 shorter"), names.join());
  assert.match(t3.seen.find((s) => s.name === "judge build1 shorter").brief, /your list of wrong tests doesn't have it[\s\S]*letters/);
  assert.deepEqual(out.droppedTests, ["tests/evil/add.test.js letters: nobody promised letters"]);
  const { judgeAgain } = await import("../mnm/briefs.mjs");
  for (const v of [{ broken: ["add is missing"] }, { plain: "None of the hidden tests are wrong; the work is missing." }, { wrongTests: [{}], broken: ["add is missing"], plain: "The test letters is wrong." }])
    assert.equal(judgeAgain(v), null, JSON.stringify(v));
  for (const v of [{ broken: ["NOT a fault in the work, 2 outdated checks: test_a and test_b in tests/evil/t.py"] }, { plain: "These two hidden tests are wrong." }])
    assert.ok(judgeAgain(v), JSON.stringify(v));
});

test("who runs out of time hands over what is there: a builder's files and the hidden tests", async () => {
  const good = script();
  const { out, names } = await swarm({
    "1-core add 0": ({ dir }) => { write(dir, "src/add.js", add); late(); }, "1-core add 0 so far": ({ dir }) => ({ worktree: dir, summary: "add works" }),
    breaker: (c) => { good(c); late(); }, "breaker so far": ({ dir }) => ({ worktree: dir, summary: "tests", command: "node --test tests/evil/add.test.js" }),
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(out.unproven, []);
  assert.ok(names.includes("1-core add 0 so far") && names.includes("breaker so far") && !names.includes("1-core add 1"));
});

test("hidden tests that nobody could write, or that didn't run here, are never called checked", async () => {
  const p = script()({ name: "lead" });
  const none = await swarm({ lead: () => ({ ...p, way: "One script." }), breaker: () => { throw new Error("crashed"); } });
  assert.match(none.out.unproven.join(), /hidden tests could not be written/);
  const skips = await swarm({
    breaker: ({ dir }) => {
      write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5)); const noGpu = true; test('on a GPU', { skip: noGpu }, () => {});"));
      return { worktree: dir, summary: "t", command: "node --test tests/evil/add.test.js" };
    },
  });
  assert.match(skips.out.unproven.join(), /1 hidden test could not run on this computer/);
});

test("the writer of the hidden tests hears what was said since the plan, and a job hears what it builds on is missing", async () => {
  const { note } = await import("../mnm/runs.mjs");
  const { t3 } = await swarm({
    ...sized("normal"), lead: plan(lane("x", [task("add"), task("base"), task("top", { needs: ["base"] })])),
    "1-x": ({ name, dir }) => { if (/ base/.test(name)) throw new Error("crashed"); return file(dir, `src/${name.split(" ")[1]}.js`); },
    examine: () => { note(process.env.MNM_TEST_RUN, { type: "steer", from: "The user", to: "Lead", text: "The corrected score decides." }); return {}; },
  }, {}, { before: (id) => (process.env.MNM_TEST_RUN = id) });
  const brief = (n) => t3.seen.find((s) => s.name === n).brief;
  assert.match(brief("breaker"), /The corrected score decides/);
  assert.match(brief("1-x top 0"), /weren't finished[^]*base: crashed/);
  assert.doesNotMatch(brief("1-x add 0"), /weren't finished/);
});

test("plan mode: the answer is tested while the Scout still looks around", async () => {
  let tested; const t = new Promise((r) => (tested = r));
  const answer = { decision: "Use A.", why: "w", claims: [{ text: "A", how: "h" }], rejected: [], unsure: [], next: [] };
  const { out } = await swarm({
    ...sized("normal"), lead: ({ dir }) => ({ ...answer, worktree: dir }), referee: () => { tested(); return { verdicts: [{ n: 1, state: "held", how: "ran it" }] }; },
    scout: async () => { await t; return { found: [] }; },
  }, {}, { options: { mode: "plan" } });
  assert.equal(out.answer.claims[0].state, "checked");
});
