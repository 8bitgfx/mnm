// MnM adapts to a project: longer turns, fewer tests side by side, quicker hidden tests, skills. Never past the limits, and never with fewer tests.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { bookFile, own } from "../mnm/notes.mjs";
import { builtSoFar, lostTests } from "../mnm/repo.mjs";
import { learn, lessons, tune, tuned, untune } from "../mnm/tune.mjs";
import { evilTest, git, swarm, write } from "./fake-swarm.mjs";
import { folder, repo } from "./helpers.mjs";

process.env.MNM_HOME = folder({});
const job = (late, seconds = 60) => ({ type: "job", state: late ? "retrying" : "done", ...(late && { late }), seconds });
const gate = (...flaky) => ({ type: "gate", results: [{ name: "test", split: true, flaky }] });

test("time-outs give workers longer turns, once for the same evidence, and quiet runs take it back", () => {
  const root = repo({ "a.js": "" });
  assert.deepEqual(learn(root, "r1", [job(true), job(), job()]), [], "one is an accident");
  const two = [job(true), job(true), job()];
  assert.equal(learn(root, "r1", two)[0].to, 60);
  assert.deepEqual(learn(root, "r1", two), []); assert.equal(tuned(root).minutes, 60);
  assert.equal(lessons("r2", Array(6).fill(job(false, 3000)), tuned(root)).length, 0, "they needed the time");
  assert.equal(learn(root, "r3", Array(6).fill(job()))[0].to, 45);
});

test("tests that are shy in company get less of it, until they aren't any more", () => {
  const root = repo({ "a.js": "" });
  assert.equal(learn(root, "r1", [gate("a", "b")], 8)[0].to, 4);
  assert.equal(learn(root, "r2", [gate(), gate(), gate()])[0].to, 8);
});

test("nobody gets past the limits, by hand neither", () => {
  const root = repo({ "a.js": "" });
  for (const [k, v, why] of [["minutes", 500, "x"], ["lanes", 0, "x"], ["checks", 1, "x"], ["constructor", 1, "x"], ["minutes", 60, " "]]) assert.throws(() => tune(root, k, v, why));
  tune(root, "minutes", 60, "measured");
  fs.writeFileSync(path.join(path.dirname(bookFile(root)), "tune.json"), '{"minutes":9999,"lanes":"x","slow":7,"why":null}');
  assert.deepEqual([tuned(root).minutes, tuned(root).lanes, tuned(root).slow, tuned(root).why], [90, 256, [], []]);
  untune(root); assert.equal(tuned(root).minutes, 45);
});

test("a hidden test or an assertion that went missing is noticed, a moved one is not", async () => {
  const py = (n, a = 1) => `def test_${n}():\n${"    assert f()\n".repeat(a)}`, dir = repo({ "tests/evil/test_a.py": py("one", 2) + py("two") }), at = () => git(dir, "rev-parse", "HEAD").trim();
  const save = () => { git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"); return at(); }, before = at();
  write(dir, "tests/evil/test_a.py", py("one", 2)); write(dir, "tests/evil/test_b.py", py("two"));
  assert.deepEqual(await lostTests(dir, before, save()), []);
  write(dir, "tests/evil/test_b.py", py("three")); assert.deepEqual(await lostTests(dir, before, save()), ["test_two"]);
  write(dir, "tests/evil/test_b.py", py("two", 0) + "    pass\n"); assert.deepEqual(await lostTests(dir, before, save()), ["1 assertions"]);
});

test("a stopped run says where its work is, and says nothing when there is none", async () => {
  const dir = repo({ "a.js": "" });
  assert.equal(await builtSoFar(dir, "none").catch(() => ""), "");
  git(dir, "branch", "mnm/r1/main"); assert.equal(await builtSoFar(dir, "r1"), "");
  git(dir, "checkout", "-q", "mnm/r1/main"); write(dir, "b.js", "1"); git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"); git(dir, "checkout", "-q", "-");
  assert.equal(await builtSoFar(dir, "r1"), "mnm/r1/main");
});

const body = "test('adds', () => assert.equal(add(2, 3), 5)); test('big', () => assert.equal(add(40, 2), 42));";
const slowRun = (quicken) => {
  process.env.MNM_QUICK_ENOUGH = "0";
  return swarm({
    "1-core": ({ dir }) => { write(dir, "src/add.js", "export const add = () => 0;\n"); return { worktree: dir, summary: "x", skill: { title: "Add in one step", steps: "Run node add.js" } }; },
    repair: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); return { worktree: dir, summary: "add works" }; },
    quicken: ({ dir, brief }) => { git(dir, ...brief.match(/`git (checkout [^`]+)`/)[1].split(" ")); return quicken(dir); },
  }, {}, { replay: true }).finally(() => { delete process.env.MNM_QUICK_ENOUGH; });
};
const command = "node --test tests/evil/quick.test.js";

test("slow hidden tests are made quicker while others repair, the next gate uses them, and a skill is kept", async () => {
  const { out, names, events, t3, dir } = await slowRun((d) => { fs.rmSync(path.join(d, "tests/evil/add.test.js")); write(d, "tests/evil/quick.test.js", evilTest(body)); return { worktree: d, summary: "Quicker.", command }; });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.equal(names.filter((n) => n.startsWith("quicken")).length, 1);
  assert.equal(events.findLast((e) => e.type === "gate").results.find((r) => r.name === "harsh tests").cmd, command);
  assert.match(t3.seen.find((s) => s.name.startsWith("1-core")).brief, /About 45 minutes/);
  assert.deepEqual(own(dir).filter((n) => n.kind === "skill").map((n) => [n.text, n.here]), [["Add in one step", true]]);
});

test("quicker tests with one missing are not taken", async () => {
  const { out, events } = await slowRun((d) => { write(d, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5));")); return { worktree: d, summary: "Quicker.", command }; });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.notEqual(events.findLast((e) => e.type === "gate").results.find((r) => r.name === "harsh tests").cmd, command);
  assert.match(events.find((e) => /^Not taken/.test(e.text ?? "")).text, /big/);
});
