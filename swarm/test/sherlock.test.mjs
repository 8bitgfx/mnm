// Sherlock: when repairs go in circles somebody finds the cause, and a guess never passes for one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { culprit, firstBroken, solved } from "../mnm/run/sherlock.mjs";
import { own } from "../mnm/memory/notes.mjs";
import { add, fold, named, rowsOf } from "../mnm/checks/observe.mjs";
import { git, project, sized, swarm, write } from "./fake-swarm.mjs";
import { folder, repo } from "./helpers.mjs";

test("the first broken state is found in a few tries, and nothing is claimed when it was always broken", async () => {
  let tries = 0;
  const at = (n) => (x) => { tries++; return Promise.resolve(x >= n); }, list = [...Array(9).keys()];
  assert.equal(await firstBroken(list, at(6)), 6); assert.ok(tries <= 5, `${tries} tries`);
  assert.deepEqual([await firstBroken(list, at(0)), await firstBroken([1], at(0)), await firstBroken([...Array(200).keys()], at(77))], [null, null, null]);
});

test("the change that broke a project's test is named, a hidden test is left out", async () => {
  process.env.MNM_HOME = folder({});
  const dir = repo({ "package.json": '{"type":"module","scripts":{"test":"node --test"}}', "sum.js": "export const sum = (a, b) => a + b;\n", "sum.test.js": 'import test from "node:test"; import assert from "node:assert/strict"; import { sum } from "./sum.js";\ntest("sums two numbers", () => assert.equal(sum(1, 2), 3));\n' });
  const base = git(dir, "rev-parse", "HEAD").trim(), save = (f, t, m) => { write(dir, f, t); git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", m); };
  save("a.js", "1;\n", "harmless"); save("sum.js", "export const sum = (a, b) => a - b;\n", "Merge: the culprit"); save("b.js", "2;\n", "later");
  assert.match(await culprit(dir, dir, base, ["sums two numbers"]), /they passed until \w{10} \("Merge: the culprit"\), which changed sum\.js/);
  assert.equal(await culprit(dir, dir, base, ["tests/evil/test_x.py::test_x"]), "");
});

test("a cause needs a place that exists and something that was run", () => {
  const dir = folder({ "src/add.js": "1" }), x = { cause: "It adds text.", where: "src/add.js:1", shown: "node -e printed 23" };
  assert.match(solved(x, dir), /^The cause, found by experiment: It adds text\./);
  for (const bad of [{ cause: "" }, { where: "src/nope.js:3" }, { where: "../../x" }, { where: "" }, { shown: "I think" }]) assert.equal(solved({ ...x, ...bad }, dir), "", JSON.stringify(bad));
  assert.equal(solved(undefined, dir), "");
});

test("in a run the cause reaches the next repair, and the Wildcard isn't needed", async () => {
  const { t3, names, events } = await swarm({
    ...sized("normal"), "1-core": ({ dir }) => { write(dir, "src/add.js", "export const add = () => 5;\n"); return { worktree: dir, summary: "add" }; },
    repair: ({ dir, name, brief }) => { write(dir, "src/add.js", /found by experiment/.test(brief) ? "export const add = (a, b) => a + b;\n" : `export const add = () => 5; // ${name}\n`); write(dir, "test/add.test.js", `// ${name}\n`); return { worktree: dir, summary: "tried" }; },
    sherlock: () => ({ cause: "add ignores what it is given.", where: "src/add.js:1", shown: "node -e add(1, 1) printed 5" }),
  }, {}, { replay: true });
  assert.equal(names.filter((n) => n.startsWith("sherlock")).length, 1);
  assert.ok(!names.some((n) => n.startsWith("wildcard stuck")), names.join());
  assert.match(t3.seen.find((s) => s.name.startsWith("sherlock")).brief, /You repair nothing[^]*Repairs that didn't help/);
  assert.equal(events.findLast((e) => e.type === "gate").ok, true);
});

test("what is slow in run after run gets one look and a fix for good, and a claim its own record denies goes to the Checker", async () => {
  const dir = project(), id = named("npm run slow", dir).id, row = { op: "run", id, key: "npm run slow", ok: true, run: "old" }, me = {};
  const { t3, names, events } = await swarm({
    ...sized("normal"), sherlock: () => ({ cause: "It reads every file twice.", where: "src/a.js:1", shown: "node --cpu-prof showed two reads" }),
    "1-core": ({ dir, brief }) => {
      Object.assign(me, /--run (?<run>\S+) --me (?<me>\w+)/.exec(brief).groups);
      add(dir, { op: "run", id: "abc123", key: "npm run build", ok: false, s: 3, ...me });
      write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); return { worktree: dir, summary: "add works. The build passes." };
    },
  }, {}, { dir, replay: true, before: (run) => add(dir, { op: "base", id, key: row.key, warm: { s: 8 } }, { ...row, s: 90, odd: "slow", over: 82 }, ...["a", "b", run].map((r) => ({ op: "asked", id, run: r }))) });
  assert.deepEqual(names.filter((n) => n.startsWith("sherlock")), ["sherlock slow review"]);
  const said = (name) => t3.seen.find((s) => s.name.startsWith(name)).brief;
  assert.match(said("sherlock"), /`npm run slow` should take 8 s and took 90 s, in 3 run/); assert.match(said("fix review"), /reads every file twice/);
  assert.match(said("reviewer"), /SAID "The build passes\."\. RECORDED: the last run of npm run build failed/);
  assert.match(fold(rowsOf(dir)).keys.get(id).cause.why, /reads every file twice/); assert.ok(own(dir).some((n) => /reads every file twice/.test(n.text)));
  assert.equal(events.findLast((e) => e.type === "gate").ok, true);
});
