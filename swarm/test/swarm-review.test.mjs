// Whole runs: hidden tests, the judge and the reviewers.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { evilTest, script, sized, swarm, tmp, write } from "./fake-swarm.mjs";

test("a worker that hard-codes the answer passes its own checks but not the harsh tests", async () => {
  const { out, show } = await swarm({
    "1-core": ({ dir }) => { write(dir, "src/add.js", "export const add = () => 5;\n"); return { worktree: dir, summary: "done" }; },
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(show("src/add.js"), /a \+ b/);
});

test("harsh tests that pass before the work exists are sent back", async () => {
  let tries = 0;
  const good = script().call(null, { name: "breaker", dir: fs.mkdtempSync(path.join(tmp, "x-")) });
  const { out, t3, show } = await swarm({
    breaker: ({ dir }) => { write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(40, 2), 42));")); return { ...good, worktree: dir, command: tries++ ? good.command : "node --version" }; },
  });
  assert.match(t3.seen.find((s) => s.name === "breaker again").brief, /running no tests/);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(out.unproven, []);
  assert.match(show("tests/evil/add.test.js"), /42/);
});

test("an unfair harsh test is dropped and reported", async () => {
  const { out } = await swarm({
    breaker: ({ dir }) => { write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5));")); write(dir, "tests/evil/odd.test.js", evilTest("test('odd', () => assert.equal(add('a', 1), 7));")); return { worktree: dir, summary: "t", command: "node --test tests/evil/*.test.js" }; },
    judge: () => ({ wrongTests: [{ file: "tests/evil/odd.test.js", reason: "nobody promised letters" }], fix: "" }),
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(out.droppedTests, ["tests/evil/odd.test.js: nobody promised letters"]);
});

test("review findings that point at nothing are ignored, real ones are fixed", async () => {
  const f = (file, line) => ({ file, line, problem: "adds wrong", proof: "ran it" });
  const fake = await swarm({ reviewer: () => ({ verdict: "FIX", findings: [f("src/nope.js", 1), f("src/add.js", 999), f("../../secret", 1)] }) });
  assert.ok(!fake.t3.seen.some((s) => s.name.startsWith("fix")));
  const real = await swarm({ reviewer: () => ({ verdict: "FIX", findings: [f("src/add.js", 1)] }), fix: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => Number(a) + Number(b);\n"); return { worktree: dir, summary: "fixed" }; } });
  assert.equal(real.out.ok, true, JSON.stringify(real.out));
  assert.match(real.show("src/add.js"), /Number/);
});

test("a finding only one reviewer saw is checked by the other, and a false alarm is never fixed", async () => {
  const finding = { file: "src/add.js", line: 1, problem: "adds wrong", proof: "looked at it" };
  const { out, names } = await swarm({
    questioner: sized("normal"), reviewer: () => ({ verdict: "FIX", findings: [finding] }),
    "cross Referee": () => ({ verdicts: [{ n: 1, real: false, reason: "it adds right" }] }),
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(!names.some((x) => x.startsWith("fix")));
  assert.match(out.notes.join(), /false alarms.*it adds right/);
});

test("something missing counts as a finding, and whoever found a problem decides when it is gone", async () => {
  const finding = { file: "src/sub.js", line: 0, missing: true, problem: "no subtraction", proof: "no file" };
  let looks = 0;
  const over = { reviewer: () => ({ verdict: "FIX", findings: [finding] }), fix: ({ dir, name }) => { write(dir, "src/sub.js", `export const sub = (a, b) => a - b; // ${name}\n`); return { worktree: dir, summary: "fixed" }; } };
  const good = await swarm({ ...over, confirm: () => ({ verdicts: [{ n: 1, real: !looks++, reason: "look" }] }) });
  assert.equal(good.out.ok, true, JSON.stringify(good.out));
  assert.deepEqual(good.names.filter((x) => /^(fix|confirm)/.test(x)), ["fix review 0", "confirm Reviewer", "fix review 2 0", "confirm Reviewer 2"]);
  const bad = await swarm({ ...over, confirm: () => ({ verdicts: [{ n: 1, real: true, reason: "still gone" }] }) });
  assert.equal(bad.out.ok, false);
  assert.match(bad.out.openFindings.join(), /no subtraction/);
});

test("done is only called checked when it was: a lost reviewer or all hidden tests dropped is said out loud", async () => {
  const lost = await swarm({ reviewer: () => { throw new Error("crashed"); } });
  assert.match(lost.out.unproven.join(), /Reviewer did not finish/);
  assert.match(lost.events.at(-1).plain, /could not be fully checked/);
  const none = await swarm({
    breaker: ({ dir }) => { write(dir, "tests/evil/odd.test.js", evilTest("test('odd', () => assert.equal(add('a', 1), 7));")); return { worktree: dir, summary: "t", command: "node --test tests/evil/odd.test.js" }; },
    judge: () => ({ wrongTests: [{ file: "tests/evil/odd.test.js", reason: "nobody promised letters" }], fix: "" }),
  });
  assert.match(none.out.unproven.join(), /Every hidden test was dropped/);
});
