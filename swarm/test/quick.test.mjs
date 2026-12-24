// A typed test command ends sooner and says the same: same tests, same exit code. Where that isn't sure it runs as it was typed.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runChecks } from "../mnm/checks/gates.mjs";
import { near } from "../mnm/checks/narrow.mjs";
import { quick, wordsOf } from "../mnm/checks/quick.mjs";
import { hookFile, rewrite, shellEnv } from "../mnm/kit/hook.mjs";
import { KIT } from "../mnm/kit/kit.mjs";
import { kit as helpers } from "../mnm/agents/brief-shared.mjs";
import { outfit, SETTINGS } from "../mnm/agents/outfit.mjs";
import { folder, repo } from "./helpers.mjs";

Object.assign(process.env, { MNM_HOME: folder({}), MNM_SLOT_COOLDOWN: "0", MNM_HEADROOM: "0", MNM_SLOT_WAIT: "50", MNM_RUNNER_WORKERS: "4" });
delete process.env.MNM_PLAIN;
const can = (exe, ...args) => { try { execFileSync(exe, args, { stdio: "ignore" }); return false; } catch { return `${exe} isn't here`; } };
const noPython = can("python", "--version"), noPytest = can("python", "-m", "pytest", "--version"), noBash = can("bash", "--version");
const typed = (dir, words, env = {}) => { const t = Date.now(), r = spawnSync(process.execPath, [KIT, "typed", "--", ...words], { cwd: dir, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined, ...env } }); return { code: r.status, out: r.stdout + r.stderr, s: (Date.now() - t) / 1000 }; };

const slow = (n, more = "") => `import time, unittest\nclass T${n}(unittest.TestCase):\n    def test_a(self):\n        time.sleep(2)\n    def test_b(self):\n        pass\n${more}`;
const suite = (more) => repo({ ".gitignore": "__pycache__/\nseen*\n", "app.py": "x = 1\n", ...Object.fromEntries([1, 2, 3, 4].map((n) => [`tests/test_${n}.py`, slow(n)])), ...more });
const DISCOVER = ["python", "-m", "unittest", "discover", "-s", "tests"];

test("a unittest suite runs its files side by side, with the same count and exit code", { skip: noPython }, (t) => {
  const dir = suite(), plain = typed(dir, DISCOVER, { MNM_PLAIN: "1" }), fast = typed(dir, DISCOVER);
  assert.deepEqual([plain.code, fast.code], [0, 0], fast.out);
  assert.match(plain.out, /Ran 8 tests/); assert.match(fast.out, /Ran 8 tests in [\d.]+s, all files together\s+OK\s*$/);
  assert.ok(fast.s < plain.s - 2, `${plain.s}s as typed, ${fast.s}s side by side`);
  t.diagnostic(`unittest, 4 files of 2 s: ${plain.s}s as typed, ${fast.s}s now`);
});

test("a failure stays one, and what only fails beside the others counts as passed and is named", { skip: noPython }, () => {
  const bad = typed(suite({ "tests/test_5.py": "import unittest\nclass T(unittest.TestCase):\n    def test_no(self):\n        self.fail('really')\n" }), DISCOVER);
  assert.equal(bad.code, 1); assert.match(bad.out, /really[^]*Ran 9 tests[^]*FAILED \(1\)/);
  const shy = typed(suite({ "tests/test_5.py": "import os, unittest\nclass T(unittest.TestCase):\n    def test_shy(self):\n        if not os.path.exists('seen'):\n            open('seen', 'w').close()\n            self.fail('beside')\n" }), DISCOVER);
  assert.equal(shy.code, 0, shy.out); assert.match(shy.out, /passed alone, so it counts as passed: tests\/test_5\.py/);
});

test("what can't be taken apart surely runs as it was typed", { skip: noPython }, async () => {
  const same = { "tests/__init__.py": "", "tests/a/__init__.py": "", "tests/b/__init__.py": "", "tests/a/test_x.py": slow(8), "tests/b/test_x.py": slow(9) };
  assert.equal(await quick(suite(same), DISCOVER), null, "two files of one name");
  assert.equal(await quick(suite({ "tests/test_5.py": "import nothing_like_this\n" }), DISCOVER), null, "a file that can't be read");
  assert.equal(await quick(suite({ "tests/test_5.py": "from test_1 import T1\n" }), DISCOVER), null, "a test that counts in two files");
  const dir = suite();
  for (const words of [[...DISCOVER, "-f"], ["python", "-m", "pytest", "-x"], ["python", "-m", "pytest", "tests/test_1.py"], ["python", "-m", "pytest", "tests/test_1.py::T1", "tests/test_2.py"], ["python", "app.py"], ["node", "--test", "--watch", "a.test.mjs"]]) assert.equal(await quick(dir, words), null, words.join(" "));
  assert.equal(typed(dir, ["python", "-c", "import sys; print('a b|c'); sys.exit(7)"]).code, 7);
  assert.equal(wordsOf(["python -m pytest && rm x"]), null);
});

test("pytest too, and its last line has the sum", { skip: noPytest }, async () => {
  const skips = "import pytest\n@pytest.mark.skip\ndef test_s():\n    pass\n";
  const r = await quick(suite({ "tests/test_5.py": skips, "tests/test_6.py": `${skips}def test_t():\n    pass\n` }), ["python", "-m", "pytest", "-q", "tests"]);
  assert.equal(r.code, 0, r.out); assert.match(r.out, /all files together: 9 passed, 2 skipped in [\d.]+s =+$/);
});

test("node test files go through the project's own runner, and only a pass that names every file counts", () => {
  const files = { "a.test.mjs": "import { test } from 'node:test';\ntest('a', () => {});\n", "b.test.mjs": "import { test } from 'node:test';\ntest('b', () => {});\n" };
  const own = (script) => repo({ ...files, "package.json": JSON.stringify({ scripts: { test: "node run.mjs", "test:files": "node run.mjs" } }), "run.mjs": script });
  const go = (script) => typed(own(script), ["node", "--test", "a.test.mjs", "b.test.mjs"]);
  const good = go("console.log('OWN', ...process.argv.slice(2))");
  assert.equal(good.code, 0); assert.match(good.out, /OWN a\.test\.mjs b\.test\.mjs[^]*ℹ fail 0/);
  for (const odd of ["console.log('OWN nothing')", "console.log('OWN broke'); process.exit(2)", "console.log('OWN no name'); process.exit(1)"]) {
    const r = go(odd); assert.equal(r.code, 0); assert.doesNotMatch(r.out, /OWN/, odd); assert.match(r.out, /pass 2/);
  }
  const bad = go("console.log('✖ b is wrong'); process.exit(1)");
  assert.equal(bad.code, 1); assert.match(bad.out, /b is wrong[^]*fail 1/);
});

test("only test commands are changed, where a command begins", () => {
  const P = "K ", same = (l) => assert.equal(rewrite(l, P), l);
  assert.equal(rewrite("cd swarm; node --test a.test.mjs 2>&1 | Select-Object -Last 5", P), "cd swarm; K node --test a.test.mjs 2>&1 | Select-Object -Last 5");
  assert.equal(rewrite("python -m ruff check .; if ($?) { python -m unittest discover -s tests }", P), "python -m ruff check .; if ($?) { K python -m unittest discover -s tests }");
  assert.equal(rewrite("cd a && python -m pytest -q", P), "cd a && K python -m pytest -q");
  for (const l of ["node app.js", 'echo "; node --test a"', "node --test-reporter=spec x", "pip install pytest", "cat <<E\npytest\nE", "@'\nnode --test a\n'@ | node -", "git commit -m 'x; pytest'", "echo it's; pytest"]) same(l);
});

const BRIEF = `x${helpers(KIT, [], "r1", "0a1b2c", false, true)}`;
test("each agent gets it in its own copy, and one switch turns it off", () => {
  assert.deepEqual(shellEnv("no helpers", {}), {}); assert.deepEqual(hookFile(BRIEF, { MNM_PLAIN: "1" }), {});
  const env = JSON.parse(outfit([], { who: "Worker", brief: BRIEF })[SETTINGS]).env;
  assert.equal(env.MNM_WHO, "--run r1 --me 0a1b2c"); assert.match(env.BASH_ENV, /kit\/shell\.sh$/);
  assert.equal(shellEnv(BRIEF, { BASH_ENV: "/mine" }).MNM_BASH_ENV, "/mine", "the user's own is still read");
  const { mnm } = JSON.parse(outfit([], { who: "Worker", driver: "antigravity", brief: BRIEF })["_agents/hooks.json"]), { command } = mnm.PreToolUse[0].hooks[0];
  const ask = (input) => JSON.parse(spawnSync(command, { shell: true, input, encoding: "utf8" }).stdout);
  assert.match(ask(JSON.stringify({ toolCall: { args: { CommandLine: "node --test a.test.mjs" } } })).overwrite.CommandLine, /kit\.mjs" --run r1 --me 0a1b2c typed -- node --test a\.test\.mjs$/);
  for (const x of [JSON.stringify({ toolCall: { args: { CommandLine: "ls" } } }), "{}", "no json"]) assert.deepEqual(ask(x), { decision: "allow" });
});

test("Claude's shell sends test commands to the kit and leaves the rest, also in a loop", { skip: noBash }, () => {
  const dir = repo({ "a.test.mjs": "import { test } from 'node:test';\ntest('a', () => {});\n", "package.json": JSON.stringify({ scripts: { test: "x", "test:files": "node run.mjs" } }), "run.mjs": "console.log('OWN', ...process.argv.slice(2))" });
  const bash = (script, env) => { const r = spawnSync("bash", ["-c", script], { cwd: dir, encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined, ...shellEnv(BRIEF, {}), ...env } }); return `${r.stdout}${r.stderr}[${r.status}]`; };
  assert.match(bash("for t in a; do node --test $t.test.mjs | grep OWN; done; node -e 'console.log(6*7); process.exit(3)'"), /OWN a\.test\.mjs\n42\n\[3\]/);
  assert.doesNotMatch(bash("node --test a.test.mjs", { MNM_PLAIN: "1" }), /OWN/);
  assert.equal(bash("echo \"[$BASH_ENV]\""), "[]\n[0]", "a script it starts is left alone");
});

test("MnM's own checks use it: a unittest suite side by side, and only the files a change reaches", { skip: noPython }, async () => {
  const dir = suite({ "tests/test_5.py": "import unittest, app\nclass A(unittest.TestCase):\n    def test_x(self):\n        self.assertEqual(app.x, 1)\n", "tests/test_6.py": "import unittest, app\nclass B(unittest.TestCase):\n    def test_x(self):\n        self.assertEqual(app.x, 1)\n" });
  const r = (await runChecks(dir, { real: true })).results.find((x) => x.name === "test");
  assert.deepEqual([r.ok, r.split, r.counts], [true, true, { passed: 10, failed: 0 }]);
  assert.equal(await near(dir, DISCOVER.join(" "), ["app.py"]), `${DISCOVER.join(" ")} -p test_5.py && ${DISCOVER.join(" ")} -p test_6.py`);
  assert.ok(path.isAbsolute(dir));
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
