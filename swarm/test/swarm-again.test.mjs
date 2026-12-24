// Whole runs that don't work out at first: they try another way, stop when nothing changes, and say what isn't done.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { all as notesOf } from "../mnm/memory/notes.mjs";
import { evilTest, git, sized, swarm, task, write } from "./fake-swarm.mjs";

const add = (body) => ({ dir }) => { write(dir, "src/add.js", `export const add = (a, b) => ${body};\n`); return { worktree: dir, summary: `add is ${body}` }; };
/** A repair as it is asked for: with a test that stays. */
const mend = (body) => (c) => { write(c.dir, "test/add.test.js", `// ${c.name}\n`); return add(body)(c); };
const crash = () => { throw new Error("crashed"); };

test("checks that keep failing are repaired another way, told what was tried, as long as something changes", async () => {
  const bodies = ["a + b + 1", "add.n ? a + b : a === 2 ? 5 : 0", "a + b"]; // the second one gets one of two tests to pass
  let n = 0;
  const { out, t3 } = await swarm({ ...sized("normal"), work: add("a - b"), repair: (c) => mend(bodies[n++])(c) });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.equal(n, 3);
  const brief = (name) => t3.seen.find((s) => s.name === name).brief;
  assert.doesNotMatch(brief("repair build1 0"), /Already tried/);
  assert.match(brief("repair build2 0"), /Already tried[\s\S]*add is a \+ b \+ 1 Afterwards the same things failed[\s\S]*Find another way[\s\S]*Never make a check easier/);
  assert.doesNotMatch(brief("judge build2"), /Already tried/); // the Judge only says who is wrong
  // Nobody is judge in their own case: whoever wrote the hidden tests doesn't rule on them. The Judge keeps one thread, and hears the goal and the contract once.
  for (const x of ["judge build1", "judge build2"]) assert.equal(t3.seen.find((s) => s.name === x).thread, "judge build1");
  assert.match(brief("judge build1"), /You are the Judge[^]*You wrote neither the tests nor the work[^]*# Contract/);
  assert.match(brief("judge build2"), /git checkout -qf --detach mnm\//); assert.doesNotMatch(brief("judge build2"), /# Contract/);
});

test("two repairs that change nothing are enough, and then it says so instead of claiming success", async () => {
  const { out, names } = await swarm({ ...sized("large"), work: add("a - b"), repair: (c) => mend(c.name.includes("build1") ? "a * b" : "b - a")(c) });
  assert.equal(out.ok, false);
  assert.deepEqual(names.filter((x) => /^repair/.test(x)), ["repair build1 0", "repair build2 0"]);
  assert.match(out.notes.join(), /2 repairs didn't get the checks to pass, and stopped early: the last two repairs failed the exact same way/);
  assert.match(out.checks.join(), /harsh tests: failed/);
});

test("a job that failed in its part gets one more try on the joined work, unless it is impossible", async () => {
  const saved = await swarm({ "1-core add 0": crash, "1-core add 1": crash });
  assert.equal(saved.out.ok, true, JSON.stringify(saved.out)); assert.deepEqual(saved.out.unfinished, []);
  assert.match(saved.t3.seen.find((s) => s.name === "1-core finish add 0").brief, /write add[\s\S]*Already tried[\s\S]*crashed/);

  const no = ({ dir }) => ({ worktree: dir, summary: "", blocked: "there is no such API" });
  const lost = await swarm({ "1-core": no, repair: crash });
  assert.ok(!lost.names.some((x) => x.includes("finish"))); assert.match(lost.out.unfinished[0], /no such API/);
  assert.ok(notesOf(lost.dir).some((x) => x.kind === "open"));
});

test("plan mode: an answer that is still wrong is decided again, until the same thing stays wrong", async () => {
  const claims = (text) => ({ decision: `Use ${text}.`, why: "w", claims: [{ text, how: "h" }], rejected: [], unsure: [], next: [] });
  const run = (settle) => swarm({
    lead: ({ dir }) => ({ ...claims("A"), worktree: dir }), settle: ({ dir, name }) => ({ ...claims(settle(name)), worktree: dir, rulings: [] }),
    check: ({ brief }) => ({ verdicts: [{ n: 1, state: /Use C/.test(brief) ? "held" : "broken", how: "tried it" }] }),
  }, {}, { config: { mode: "plan" }, options: { size: "large" } });
  const good = await run((name) => (name === "settle" ? "B" : "C"));
  assert.equal(good.out.ok, true, JSON.stringify(good.out)); assert.equal(good.out.answer.decision, "Use C.");
  const bad = await run(() => "B");
  assert.equal(bad.out.ok, false);
  assert.deepEqual(bad.names.filter((x) => x.startsWith("settle")), ["settle", "settle 2"]); // B stayed wrong, so a third time is no use
});

test("a job that needs what another part still makes isn't given to a second model at once, but tried again on the joined work", async () => {
  const lanes = [["runs", "measure"], ["words", "report"]].map(([id, t]) => ({ id, title: id, goal: t, tasks: [task(t)] }));
  const report = ({ dir }) => {
    if (!fs.existsSync(`${dir}/src/add.js`)) return { worktree: dir, summary: "", blocked: "the results aren't there" };
    write(dir, "report.md", "5"); return { worktree: dir, summary: "written" };
  };
  const { out, names, t3, show } = await swarm({
    ...sized("normal"), lead: () => ({ summary: "Measures.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes }), "2-words": report,
  });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.deepEqual(out.unfinished, []); assert.equal(show("report.md"), "5");
  assert.deepEqual(names.filter((x) => x.startsWith("2-words")), ["2-words report 0", "2-words finish report 0"]);
  assert.match(t3.seen.find((s) => s.name === "2-words finish report 0").brief, /too early perhaps[\s\S]*results aren't there[\s\S]*joined into your copy now/);
});

test("a fixer can't change a hidden test, but the Checker hears why he thinks it is wrong, and can drop it then", async () => {
  const odd = "tests/evil/odd.test.js", edit = ({ dir }) => { write(dir, odd, evilTest("test('letters', () => {});")); return { worktree: dir, summary: "test repaired" }; };
  const { out, t3 } = await swarm({
    breaker: ({ dir }) => { write(dir, odd, evilTest("test('letters', () => assert.equal(add('a', 1), 'nothing'));")); return { worktree: dir, summary: "tests", command: `node --test ${odd}` }; },
    judge: ({ brief }) => (/The fixer disagrees[\s\S]*nobody promised letters/.test(brief) ? { wrongTests: [{ file: odd, reason: "nobody promised letters" }], broken: [] } : { wrongTests: [], broken: ["letters don't work"] }),
    repair: edit,
    "repair build1 0 again": ({ dir }) => { git(dir, "checkout", "HEAD~1", "--", odd); return { worktree: dir, summary: "", already: "odd.test.js is wrong: nobody promised letters" }; },
  });
  const brief = (name) => t3.seen.find((s) => s.name === name)?.brief ?? "";
  assert.match(brief("repair build1 0 again"), /Put them back as they were/);
  assert.doesNotMatch(brief("judge build1"), /The fixer disagrees/);
  assert.match(brief("judge build2"), /The fixer disagrees[\s\S]*check it yourself/);
  assert.match(JSON.stringify(out), /nobody promised letters/);
  assert.ok(!t3.seen.some((s) => s.name.startsWith("repair build2")), "nobody repairs good work for it");
});
