// Whole runs: the Checker, from the hidden tests over the rulings to the review.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { evilTest, git, project, script, sized, swarm, task, tmp, write } from "./fake-swarm.mjs";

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
    judge: () => ({ wrongTests: [{ file: "tests/evil/odd.test.js", reason: "nobody promised letters" }], broken: [] }),
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(out.droppedTests, ["tests/evil/odd.test.js: nobody promised letters"]);
});

test("a hidden test that quotes no promise is sent back once and then doesn't count, however good it looks", async () => {
  const bare = "import test from 'node:test'; import assert from 'node:assert/strict'; import { add } from '../../src/add.js'; test('odd', () => assert.equal(add('a', 1), 7));\n";
  const { out, t3, names } = await swarm({
    breaker: ({ dir }) => { write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5));")); write(dir, "tests/evil/odd.test.js", bare); return { worktree: dir, summary: "tests", command: "node --test tests/evil/*.test.js" }; },
  });
  assert.match(t3.seen.find((s) => s.name === "breaker again").brief, /quote no words of the goal[^]*tests\/evil\/odd\.test\.js/);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(out.droppedTests.join(), /odd\.test\.js: it quotes nothing that was promised/);
  assert.ok(!names.some((x) => x.startsWith("judge")), "nobody has to rule on it");
});

test("repairs that go in circles bring the Questioner and the Wildcard back once, and what they find reaches the next ruling and the next repair", async () => {
  const way = { idea: "Let the caller add both numbers", shown: "node -e printed 5 and 42" };
  let asked = 0;
  const { t3, names, events } = await swarm({
    ...sized("normal"), wildcard: ({ name }) => (name.startsWith("wildcard stuck") ? way : {}), "1-core": ({ dir }) => { write(dir, "src/add.js", "export const add = () => 5;\n"); return { worktree: dir, summary: "add" }; },
    repair: ({ dir, name, brief }) => { write(dir, "src/add.js", /came to light/.test(brief) ? "export const add = (a, b) => a + b;\n" : `export const add = () => 5; // ${name}\n`); write(dir, "test/add.test.js", `// ${name}\n`); return { worktree: dir, summary: "tried" }; },
    stuck: ({ name }) => (/^stuck answer/.test(name) ? { answer: "Because the text is wrong." } : asked++ ? { weak: "The sum itself was never looked at." } : { question: "Why would another text help?" }),
  });
  const at = names.findIndex((x) => x.startsWith("stuck")), brief = (x) => t3.seen[x].brief;
  assert.ok(at > 0, names.join());
  assert.deepEqual(names.filter((x) => x.startsWith("stuck")).map((x) => x.replace(/build\d/, "")), ["stuck  1", "stuck answer  1", "stuck  2"]);
  const next = names.findIndex((x, i) => i > at && x.startsWith("judge")), repair = names.findIndex((x, i) => i > at && x.startsWith("repair"));
  assert.match(brief(next), /never looked at/); assert.match(brief(repair), /came to light[^]*never looked at[^]*A way nobody tried yet[^]*Let the caller add both numbers/);
  assert.equal(t3.seen[at].thread, "examine 1", "in the thread he already has");
  assert.ok(events.some((e) => e.type === "debate" && e.from === "Questioner" && e.to === "Judge"));
  assert.equal(events.filter((e) => e.type === "gate").at(-1).ok, true);
});

test("review findings that point at nothing are ignored, real ones are fixed", async () => {
  const f = (file, line) => ({ file, line, problem: "adds wrong", proof: "ran it" });
  const fake = await swarm({ reviewer: () => ({ verdict: "FIX", findings: [f("src/nope.js", 1), f("src/add.js", 999), f("../../secret", 1)] }) });
  assert.ok(!fake.t3.seen.some((s) => s.name.startsWith("fix")));
  const real = await swarm({ reviewer: () => ({ verdict: "FIX", findings: [f("src/add.js", 1)] }), fix: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => Number(a) + Number(b);\n"); return { worktree: dir, summary: "fixed" }; } });
  assert.equal(real.out.ok, true, JSON.stringify(real.out));
  assert.match(real.show("src/add.js"), /Number/);
});

/** Two problems, in two files or in one. */
const two = (a, b) => [{ file: a, line: 1, problem: "adds wrong", proof: "ran it" }, { file: b, line: 1, problem: "says nothing", proof: "read it" }];
const both = { "1-core": ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "src/say.js", "export const say = 1;\n"); return { worktree: dir, summary: "both" }; } };

test("a repair that solves one problem and not the other is kept, and only the other stays open", async () => {
  const { out, show, names } = await swarm({
    ...both, reviewer: () => ({ verdict: "FIX", findings: two("src/add.js", "src/add.js") }),
    fix: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => Number(a) + Number(b);\n"); return { worktree: dir, summary: "adds right", blocked: "The second one can't be solved: no method found one" }; },
    confirm: ({ brief }) => ({ verdicts: /adds wrong/.test(brief) ? [{ n: 1, real: false, reason: "gone" }, { n: 2, real: true, reason: "still silent" }] : [{ n: 1, real: true, reason: "still silent" }] }),
  });
  assert.match(show("src/add.js"), /Number/, "what it got right is in the work");
  assert.equal(out.ok, false);
  assert.deepEqual([out.openFindings.length, /says nothing/.test(out.openFindings[0])], [1, true]);
  assert.ok(names.includes("fix review 2 0"), "and somebody tried the rest again");
});

test("problems in files of their own are fixed side by side, and one that fails takes nothing from the other", async () => {
  const { out, show, names } = await swarm({
    ...both, reviewer: () => ({ verdict: "FIX", findings: two("src/add.js", "src/say.js") }),
    fix: ({ dir, brief }) => {
      if (/1\. src\/say/.test(brief)) return { worktree: dir, summary: "", blocked: "nobody knows what it should say" };
      write(dir, "src/add.js", "export const add = (a, b) => Number(a) + Number(b);\n");
      return { worktree: dir, summary: "adds right" };
    },
    confirm: ({ brief }) => ({ verdicts: /adds wrong/.test(brief) ? [{ n: 1, real: false, reason: "gone" }, { n: 2, real: true, reason: "silent" }] : [] }),
  });
  assert.ok(names.includes("fix review 1 of 2 0") && names.includes("fix review 2 of 2 0"), names.join());
  assert.match(show("src/add.js"), /Number/);
  assert.match(out.openFindings.join(), /says nothing[^]*nobody knows what it should say/, "the user hears what was tried");
  assert.ok(!names.some((x) => x.startsWith("fix review 2 0")), "two who couldn't are enough");
});

test("a finding nobody can solve gets two rounds, also when the one next to it was solved, and the user hears what was tried", async () => {
  const { out, show, names } = await swarm({
    ...sized("large"), ...both, reviewer: () => ({ verdict: "FIX", findings: two("src/add.js", "src/say.js") }),
    fix: ({ dir, name, brief }) => {
      const say = /1\. src\/say/.test(brief);
      write(dir, say ? "src/say.js" : "src/add.js", say ? `export const say = 1; // ${name}\n` : "export const add = (a, b) => Number(a) + Number(b);\n"); write(dir, `test/${say ? "say" : "add"}.test.js`, `// ${name}\n`);
      return { worktree: dir, summary: say ? "gave it another number" : "adds right" };
    },
    confirm: ({ brief }) => ({ verdicts: /adds wrong/.test(brief) ? [{ n: 1, real: false, reason: "gone" }, { n: 2, real: true, reason: "silent" }] : [{ n: 1, real: true, reason: "silent" }] }),
  });
  assert.deepEqual(names.filter((x) => x.startsWith("confirm")), ["confirm", "confirm 2"], names.join());
  assert.match(show("src/add.js"), /Number/);
  assert.deepEqual([out.ok, out.openFindings.length], [false, 1]); assert.match(out.openFindings[0], /says nothing[^]*Tried[^]*gave it another number/);
});

test("a project's own test that the Judge finds wrong isn't excused, but nobody goes on repairing for it, and the user decides", async () => {
  const own = "import test from 'node:test'; import fs from 'node:fs'; test('never both', () => { if (['add', 'other'].every((f) => fs.existsSync(`src/${f}.js`))) throw new Error('both'); });\n";
  const odd = { file: "test/both.test.js", test: "never both", reason: "the goal asks for both files" }, hidden = { file: "tests/evil/odd.test.js", reason: "nobody promised letters" };
  const run = (wrongTests, more = {}) => {
    const dir = project(); write(dir, odd.file, own); git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "own");
    return swarm({
      ...sized("normal"), lead: () => ({ summary: "Adds.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes: ["add", "other"].map((t) => ({ id: t, title: t, goal: t, tasks: [task(t)] })) }),
      "2-other": ({ dir }) => { write(dir, "src/other.js", "export const other = 2;\n"); return { worktree: dir, summary: "other" }; }, judge: () => ({ wrongTests, broken: [] }), ...more,
    }, {}, { dir });
  };
  const look = ({ out, events, names }, gates) => {
    assert.deepEqual(events.filter((e) => e.type === "gate").map((e) => e.name), gates); assert.equal(names.filter((x) => x.startsWith("judge")).length, 1);
    assert.equal(out.ok, false); assert.match(out.openFindings.join(), /test\/both\.test\.js never both[^]*the goal asks for both files/); assert.ok(!out.droppedTests.join().includes("both"));
  };
  look(await run([odd]), ["build"]);
  // A hidden test falls away in the same ruling: the checks go once more, and nobody has to rule again on what is left.
  look(await run([hidden, odd], { breaker: ({ dir }) => { write(dir, hidden.file, evilTest("test('odd', () => assert.equal(add('a', 1), 7));")); return { worktree: dir, summary: "t", command: "node --test tests/evil/*.test.js" }; } }), ["build", "build1"]);
});

test("a fix without a test is asked for one once, so that the bug can't come back unseen", async () => {
  let n = 0;
  const { out, show, t3 } = await swarm({
    reviewer: () => ({ verdict: "FIX", findings: two("src/add.js", "src/add.js").slice(0, 1) }),
    fix: ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => Number(a) + Number(b);\n");
      if (n++) write(dir, "test/add.test.js", "import test from 'node:test'; import assert from 'node:assert/strict'; import { add } from '../src/add.js'; test('words', () => assert.equal(add('2', 3), 5));\n");
      return { worktree: dir, summary: "fixed" };
    },
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(n, 2);
  assert.match(t3.seen.filter((s) => s.name.startsWith("fix review"))[1].brief, /no test changed with it/);
  assert.match(show("test/add.test.js"), /words/);
});

test("a false alarm of the Checker costs one look: whoever should fix it says what is so, and the Checker takes it back", async () => {
  const finding = { file: "src/add.js", line: 1, problem: "adds wrong", proof: "looked at it" };
  const { out, names, show } = await swarm({
    reviewer: () => ({ verdict: "FIX", findings: [finding] }), fix: ({ dir }) => ({ worktree: dir, summary: "nothing", already: "add(2, 3) is 5, I ran it" }),
    confirm: () => ({ verdicts: [{ n: 1, real: false, reason: "it adds right" }] }),
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(names.filter((x) => /^(fix|confirm)/.test(x)), ["fix review 0", "confirm"]);
  assert.match(show("src/add.js"), /a \+ b/);
});

test("something missing counts as a finding, and whoever found a problem decides when it is gone", async () => {
  const finding = { file: "src/sub.js", line: 0, missing: true, problem: "no subtraction", proof: "no file" };
  let looks = 0;
  const over = { reviewer: () => ({ verdict: "FIX", findings: [finding] }), fix: ({ dir, name }) => { write(dir, "src/sub.js", `export const sub = (a, b) => a - b; // ${name}\n`); write(dir, "test/sub.test.js", `// ${name}\n`); return { worktree: dir, summary: "fixed" }; } };
  const good = await swarm({ ...over, confirm: () => ({ verdicts: [{ n: 1, real: !looks++, reason: "look" }] }) });
  assert.equal(good.out.ok, true, JSON.stringify(good.out));
  assert.deepEqual(good.names.filter((x) => /^(fix|confirm)/.test(x)), ["fix review 0", "confirm", "fix review 2 0", "confirm 2"]);
  const bad = await swarm({ ...over, confirm: () => ({ verdicts: [{ n: 1, real: true, reason: "still gone" }] }) });
  assert.equal(bad.out.ok, false);
  assert.match(bad.out.openFindings.join(), /no subtraction/);
});

test("done is only called checked when it was: a lost reviewer or all hidden tests dropped is said out loud", async () => {
  const lost = await swarm({ reviewer: () => { throw new Error("crashed"); } });
  assert.match(lost.out.unproven.join(), /Checker did not finish the review/);
  assert.match(lost.events.at(-1).plain, /could not be fully checked/);
  const none = await swarm({
    breaker: ({ dir }) => { write(dir, "tests/evil/odd.test.js", evilTest("test('odd', () => assert.equal(add('a', 1), 7));")); return { worktree: dir, summary: "t", command: "node --test tests/evil/odd.test.js" }; },
    judge: () => ({ wrongTests: [{ file: "tests/evil/odd.test.js", reason: "nobody promised letters" }], broken: [] }),
  });
  assert.match(none.out.unproven.join(), /Every hidden test was dropped/);
});

test("in a large job the final review is a fresh reader's, not the one who wrote the hidden tests", async () => {
  for (const size of ["normal", "large"]) {
    const { t3, out } = await swarm(sized(size));
    assert.equal(out.ok, true, JSON.stringify(out));
    const tests = t3.seen.find((s) => s.name.startsWith("breaker")), look = t3.seen.find((s) => s.name === "reviewer");
    assert.ok(tests && look);
    assert.equal(look.thread !== tests.thread, size === "large", size);
  }
});

test("a finding that nobody could confirm as fixed stays open", async () => {
  let asked = 0;
  const { out, names } = await swarm({
    reviewer: () => (asked++ ? { verdict: "PASS", findings: [] } : { verdict: "FIX", findings: [{ file: "src/add.js", line: 1, problem: "adds wrongly", proof: "add(1, 1)" }] }),
    work: ({ name, dir }) => {
      write(dir, "src/add.js", `export const add = (a, b) => a + b;${name.startsWith("fix review") ? " // tried" : ""}\n`);
      return { worktree: dir, summary: "add works" };
    },
    confirm: () => { throw new Error("the provider is down"); },
  });
  assert.equal(out.ok, false, JSON.stringify(out));
  assert.equal(out.openFindings.length, 1);
  assert.match(out.unproven.join(), /did not confirm that the problems are fixed/);
  assert.deepEqual(names.filter((n) => /^(fix review 2|confirm)/.test(n)), ["confirm"], "nothing is known to be wrong still, so no second round of fixes");
});

test("a finding that the Checker's answer leaves out stays open too", async () => {
  let asked = 0;
  const { out, names } = await swarm({
    reviewer: () => (asked++ ? { verdict: "PASS", findings: [] } : { verdict: "FIX", findings: [1, 2].map((line) => ({ file: "src/add.js", line, problem: `adds wrongly ${line}`, proof: "add(1, 1)" })) }),
    work: ({ name, dir }) => {
      write(dir, "src/add.js", `export const add = (a, b) => a + b;\n// two${name.startsWith("fix review") ? " tried" : ""}\n`);
      return { worktree: dir, summary: "add works" };
    },
    confirm: () => ({ verdicts: [{ n: 1, real: false, reason: "Gone." }] }),
  });
  assert.equal(out.ok, false, JSON.stringify(out));
  assert.equal(out.openFindings.length, 1); assert.match(out.openFindings[0], /adds wrongly 2/);
  assert.match(out.unproven.join(), /did not say whether 1 problem of 2 is fixed/);
  assert.ok(!names.some((n) => n.startsWith("fix review 2")));
});
