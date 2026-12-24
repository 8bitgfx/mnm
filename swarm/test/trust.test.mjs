// MnM's own checks run a suite's files side by side and remember passes, and neither may ever turn a failure into a pass.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runChecks } from "../mnm/checks/gates.mjs";
import { near } from "../mnm/checks/narrow.mjs";
import { sideBySide } from "../mnm/checks/split.mjs";
import { KIT } from "../mnm/kit/kit.mjs";
import { folder, repo } from "./helpers.mjs";

Object.assign(process.env, { MNM_HOME: folder({}), MNM_SLOT_COOLDOWN: "0", MNM_HEADROOM: "0", MNM_SLOT_WAIT: "50", MNM_RUNNER_WORKERS: "4" });
const can = (exe, ...args) => { try { execFileSync(exe, args, { stdio: "ignore" }); return false; } catch { return `${exe} isn't here`; } };
const noPython = can("python", "--version"), noPytest = can("python", "-m", "pytest", "--version");
const DISCOVER = "python -m unittest discover -s tests", each = (f) => `${DISCOVER} -p ${path.posix.basename(f)}`;
const file = (n, s = 0, more = "") => `import time, unittest\nclass T${n}(unittest.TestCase):\n    def test_a(self):\n        time.sleep(${s})\n    def test_b(self):\n        pass\n${more}`;
const suite = (more, s) => repo({ ".gitignore": "__pycache__/\nseen*\n", "app.py": "x = 1\n", ...Object.fromEntries([1, 2, 3, 4].map((n) => [`tests/test_${n}.py`, file(n, s)])), ...more });
const checked = async (dir, o) => (await runChecks(dir, o)).results.find((x) => x.name === "test");

test("a unittest suite side by side counts the same and takes a part of the time", { skip: noPython }, async (t) => {
  const dir = suite({}, 2), t0 = Date.now(), r = await sideBySide(dir, DISCOVER, each, { most: 4, again: true }), side = Date.now() - t0;
  execFileSync("python", DISCOVER.split(" ").slice(1), { cwd: dir, stdio: "ignore" });
  const one = Date.now() - t0 - side;
  assert.equal(r.ok, true, r.out); assert.equal(r.out.match(/Ran 2 tests/g).length, 4); assert.ok(side < one - 2000, `${one} ms in one go, ${side} side by side`);
  t.diagnostic(`4 files of 2 s: ${one} ms in one go, ${side} ms side by side`);
});

test("a suite that can't be taken apart surely stays in one piece", { skip: noPython }, async () => {
  const same = { "tests/__init__.py": "", "tests/a/__init__.py": "", "tests/b/__init__.py": "", "tests/a/test_x.py": file(8), "tests/b/test_x.py": file(9) };
  for (const more of [same, { "tests/test_5.py": "import nothing_like_this\n" }, { "tests/test_5.py": "from test_1 import T1\n" }]) assert.equal(await sideBySide(suite(more), DISCOVER, each, { most: 4, again: true }), null, Object.keys(more).join(" "));
});

const ORDER = { "app.py": "x = 1\n", "tests/test_a.py": "import unittest, app, time\nclass A(unittest.TestCase):\n    def test_a(self):\n        app.x = 2\n", "tests/test_b.py": "import unittest, app\nclass B(unittest.TestCase):\n    def test_b(self):\n        self.assertEqual(app.x, 1)\n" };
test("the finished work isn't passed by a split run or a retry that hides what one test does to the next", { skip: noPython }, async () => {
  for (const more of [{}, ...(noPytest ? [] : [{ "pytest.ini": "[pytest]\n" }])]) {
    const dir = repo({ ".gitignore": "__pycache__/\n", ...ORDER, ...more }), said = [];
    for (let i = 0; i < 3; i++) assert.equal((await runChecks(dir, { real: true, odd: (l) => said.push(l) })).ok, false, `run ${i + 1}`);
    assert.equal(said.filter((l) => /run in one go from now on.*FAILED/.test(l)).length, 1, said.join("\n"));
    assert.equal((await checked(dir, {})).ok, false, "also in the checks before the last one, now that it is known");
  }
});

test("a test that fails only after another is never excused because it passes alone", { skip: noPytest }, async () => {
  const dir = repo({ ".gitignore": "__pycache__/\n", ...ORDER, "pytest.ini": "[pytest]\naddopts = -p no:randomly --maxfail=9\n" }); // that setting keeps it in one piece
  const r = await checked(dir, { real: true }); assert.equal(r.ok, false); assert.equal(r.flaky, undefined);
});

test("both ways have to agree once for these very tests and settings, and then side by side is enough", { skip: noPython }, async () => {
  const dir = suite(), go = () => checked(dir, { real: true });
  assert.equal((await go()).split, undefined); const r = await go(); assert.deepEqual([r.ok, r.split, r.counts], [true, true, { passed: 8, failed: 0 }]);
  fs.writeFileSync(path.join(dir, "app.py"), "x = 2\n"); assert.equal((await go()).split, true, "other code, the same tests");
  for (const [f, text] of [["tests/test_1.py", file(1, 0, "# new\n")], ["tests/conftest.py", ""], ["setup.cfg", "\n"], ["tests/data.json", "{}"]]) {
    fs.writeFileSync(path.join(dir, f), text); assert.equal((await go()).split, undefined, `${f} is new`); assert.equal((await go()).split, true, f);
  }
});

test("a part of the work runs only the unittest files a change reaches", { skip: noPython }, async () => {
  const uses = (c) => `import unittest, app\nclass ${c}(unittest.TestCase):\n    def test_x(self):\n        self.assertEqual(app.x, 1)\n`, dir = suite({ "tests/test_5.py": uses("A"), "tests/test_6.py": uses("B") });
  assert.equal(await near(dir, DISCOVER, ["app.py"]), `${DISCOVER} -p test_5.py && ${DISCOVER} -p test_6.py`);
});

test("a command the kit doesn't know is no success", () => {
  const r = spawnSync(process.execPath, [KIT, "--run r1 --me 0a1b2c", "run"], { encoding: "utf8" });
  assert.equal(r.status, 2); assert.match(r.stdout, /There is no "kit/); assert.equal(spawnSync(process.execPath, [KIT, "--help"]).status, 0);
});

test("a pass on uncommitted files is remembered for exactly these files, also after the commit, and never when it could be another's", async () => {
  const dir = repo({ ".gitignore": "ran\nnode_modules\ndata.json\n", "package.json": JSON.stringify({ scripts: { test: "node --test" } }), "a.js": "export const a = 1;\n", "a.test.js": "import fs from 'node:fs'; import test from 'node:test'; import './a.js'; test('a', () => { fs.appendFileSync(process.env.RAN, 'x'); });\n" });
  const ran = path.join(folder({}), "ran"), times = () => (fs.existsSync(ran) ? fs.readFileSync(ran, "utf8").length : 0), put = (f, t) => fs.writeFileSync(path.join(dir, f), t), git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, encoding: "utf8" });
  process.env.RAN = ran;
  const check = async () => (await runChecks(dir, {})).results.find((r) => r.name === "test");
  put("a.js", "export const a = 2;\n"); put("new.js", "1;\n");
  const before = git("status", "--porcelain");
  assert.equal((await check()).ok, true); assert.equal((await check()).cached, true); assert.equal(times(), 1);
  assert.equal(git("status", "--porcelain"), before, "git's own list is untouched");
  git("add", "-A"); git("commit", "-qm", "work"); assert.equal((await check()).cached, true, "the same files, committed");
  put("new.js", "2;\n"); assert.ok(!(await check()).cached, "a new file changed"); assert.equal(times(), 2);
  process.env.NODE_OPTIONS = "--no-warnings"; assert.ok(!(await check()).cached, "another setting"); delete process.env.NODE_OPTIONS;
  put("data.json", "{}"); put("a.js", "export const a = 3;\n"); await check(); assert.ok(!(await check()).cached, "an ignored file may be what made it pass");
});
