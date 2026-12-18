import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { apart, apartFrom, ciFile, detect, dodges, excused, failing, passed, percentOf, problems, runChecks, skipped, touched } from "../mnm/gates.mjs";
import { sh } from "../mnm/shell.mjs";
import { folder } from "./helpers.mjs";
import { put, repo, tmp } from "./repos.mjs";

process.env.MNM_HOME = path.join(tmp, "home");
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));

test("project checks are found, gaps are listed, and CI runs the same commands", () => {
  const d = folder({ "package.json": { scripts: { test: "node --test", lint: "eslint ." }, devDependencies: { eslint: "1" } }, "package-lock.json": "{}" });
  const r = detect(d);
  assert.deepEqual(r.checks.map((c) => c.name), ["lint", "test"]);
  assert.deepEqual(r.missing, ["ci"]);
  assert.match(ciFile(d), /npm ci[\s\S]*npm run lint[\s\S]*npm run test/);
  assert.deepEqual(detect(folder({ "a.txt": "" })).missing, ["test", "ci"]);
  assert.equal(ciFile(folder({ "a.txt": "" })), null);
});

test("dodging the checks is caught, honest work is not", () => {
  const diff = (file, line) => `+++ b/${file}\n+${line}`;
  for (const [f, l] of [["a.test.js", "it.skip('x', () => {})"], ["t.py", "@pytest.mark.skip"], ["a.ts", "// @ts-ignore"], ["a.js", "/* eslint-disable */"], ["package.json", '"test": "node --test || true"']])
    assert.equal(dodges(diff(f, l), "").length, 1, l);
  assert.equal(dodges("", "D\ttests/a.test.js").length, 1);
  assert.equal(dodges(diff("a.js", "const skip = list.skip(2);"), "M\ta.js\nD\tsrc/old.js").length, 0);
});

test("a skip or an exception with a reason is ordinary work: reviewers read it, nobody is sent back for it", () => {
  const diff = (...ls) => `+++ b/tests/test_a.py\n${ls.map((l) => `+${l}`).join("\n")}`;
  const fine = [["@unittest.skipIf(torch is None, 'no torch')"], ["@pytest.mark.skipif(not BASH, reason='no bash')"], ["    if not BASH:", "        pytest.skip('no bash')"], ["    except ImportError:", "        self.skipTest('no torch')"],
    ["import a  # noqa: E402"], ["torch = None  # type: ignore[assignment]"], ["// eslint-disable-next-line no-console"]];
  for (const ls of fine) { assert.deepEqual(dodges(diff(...ls), ""), [], ls.at(-1)); assert.equal(excused(diff(...ls)).length, 1, ls.at(-1)); }
  for (const ls of [["def test_a():", "    pytest.skip('later')"], ["@unittest.skip('later')"], ["@pytest.mark.xfail"], ["import a  # noqa"], ["# ruff: noqa"], ["x = 1  # type: ignore"], ["/* eslint-disable no-undef */"]]) assert.equal(dodges(diff(...ls), "").length, 1, ls.at(-1));
});

test("tests written for pytest run with pytest, also before the project says so", () => {
  const cmd = (body) => detect(folder({ "tests/test_a.py": body })).checks.find((c) => c.name === "test").cmd;
  assert.match(cmd("def test_a():\n    assert True\n"), /pytest/);
  assert.match(cmd("import unittest\nclass A(unittest.TestCase):\n    def test_a(self):\n        pass\n"), /unittest/);
});

test("a lint that this work switched on answers only for the files of this work", async () => {
  const d = repo({ "package.json": JSON.stringify({ scripts: { lint: "node lint.js", test: "node -e 0" } }), "lint.js": "console.log('old.js:1:1: bad name'); process.exit(1);" });
  const lint = async (o) => (await runChecks(d, o)).ok;
  assert.ok(await lint({ changed: ["lint.js"], expect: ["test"] }));
  assert.ok(!(await lint({ changed: ["old.js"], expect: ["test"] })));
  assert.ok(!(await lint({ changed: ["lint.js"], expect: ["test", "lint"] })), "a lint that was there and passed still counts everywhere");
});

test("names of failed tests are read from the usual runners", () => {
  assert.deepEqual(failing("✖ adds (1.2ms)\nnot ok 3 - takes 2\nFAILED tests/test_a.py::test_x - boom\n✖ failing tests:\n--- FAIL: TestGo (0.00s)"), ["adds", "takes 2", "tests/test_a.py::test_x", "TestGo"]);
});

test("passed tests are counted from what the usual runners say, and nobody guesses", () => {
  const says = [
    ["\u2139 tests 5\n\u2139 pass 4\n\u2139 fail 1", 4], ["# tests 3\r\n# pass 3\r\n# fail 0", 3], ["\u001b[34m\u2139 pass 0\u001b[39m", 0],
    ["\u2139 pass 7\n\u2139 fail 1\n" + "    at long stack\n".repeat(1000), 7], // node says it before the failures
    ["\u001b[32m=== 12 passed\u001b[0m, 2 skipped in 1.2s ===", 12], ["= 2 failed, 3 passed, 1 xpassed in 1s =", 3],
    ["Test Suites: 1 failed, 1 passed, 2 total\nTests:       2 failed, 5 passed, 7 total\nSnapshots:   9 passed, 9 total", 5], // jest
    ["Test Suites: 1 failed, 1 passed, 2 total\nTests:       2 failed, 2 total", 0],
    [" Test Files  2 passed (2)\n      Tests  6 passed (6)", 6], // vitest
    ["test result: ok. 4 passed; 0 failed; 0 ignored\n\ntest result: FAILED. 2 passed; 1 failed\n\ntest result: ok. 0 passed; 0 failed", 6], // cargo, then the tests in its docs
    ["Ran 4 tests in 0.1s\n\nOK (skipped=1)", 4], ["Ran 1 test in 0.1s\n\nOK", 1], ["Ran 9 tests in 0.1s\n\nFAILED (failures=2, errors=1)", 6],
    ["Ran 5 tests in 0.1s\n\nFAILED (errors=1, expected failures=2)", 4], ["Ran 1 test in 0.1s\n\nFAILED (failures=3)", 0], ["Ran 3 tests in 0.1s", null],
    ["--- PASS: TestA (0.00s)\n    --- PASS: TestA/one (0.00s)\n--- FAIL: TestB (0.00s)", 2], ["--- FAIL: TestB (0.00s)\nFAIL", 0], ["--- PASS: TestA (0.00s)\n" + "x\n".repeat(5000), 1],
    ["ok  \texample.com/a\t0.1s", null], ["all good", null], ["", null],
  ];
  for (const [out, n] of says) assert.equal(passed(out), n, out.slice(0, 80));
});

test("a test run says how many passed, also when it failed, and a lint or a remembered pass says nothing", async () => {
  const d = repo({ "say.js": "console.log(process.argv[2]); process.exit(Number(process.argv[3]))" });
  const run = async (name, say, code, o) => (await runChecks(d, { only: true, real: true, extra: [{ name, cmd: `node say.js "${say}" ${code}` }], ...o })).results[0];
  assert.deepEqual([(await run("test", "3 passed", 0)).passed, (await run("harsh tests", "1 failed, 2 passed", 1)).passed], [3, 2]);
  for (const r of [await run("lint", "3 passed", 0), await run("test", "fine", 0), await run("test", "3 passed", 0, { real: false })]) assert.ok(r.ok && !("passed" in r), JSON.stringify(r));
});

test("lint and type problems are told apart, so a new one is not excused by an old one", () => {
  const eslint = "/w/src/a.js\n  3:5   error    'x' is not defined  no-undef\n  9:5   error    'x' is not defined  no-undef\n  9:9   warning  odd  no-odd\n\n✖ 3 problems (2 errors, 1 warning)\n";
  assert.deepEqual(problems(eslint, "/w"), ["src/a.js: error 'x' is not defined no-undef", "src/a.js: error 'x' is not defined no-undef (2)"]);
  assert.deepEqual(problems("src/a.ts(3,5): error TS2322: Type 'a'.\nsrc/b.ts:9:1 - error TS1005: ';' expected.\n"), ["src/a.ts: error TS2322: Type 'a'.", "src/b.ts: error TS1005: ';' expected."]);
  assert.deepEqual(problems("error: unused variable: `x`\n  --> src/main.rs:3:5\nwarning: meh\n  --> src/main.rs:4:5\n"), ["src/main.rs: error: unused variable: `x`"]);
  assert.deepEqual(problems("F401 [*] `os` imported but unused\n --> a.py:1:8\n"), ["a.py: F401 [*] `os` imported but unused"]);
  assert.deepEqual(problems("everything is broken"), []);
});

test("a check that passed on these files isn't run again, a failure and a changed file are", async () => {
  const d = repo({ "x.txt": "1" }), log = path.join(tmp, "ran");
  const go = (cmd) => runChecks(d, { extra: [{ name: "c", cmd }] }).then((r) => r.ok);
  const count = () => fs.readFileSync(log, "utf8").length;
  const pass = `node -e "fs.appendFileSync('${log.replace(/\\/g, "/")}','x')"`, fail = pass.replace(/"$/, `;process.exit(1)"`);
  assert.ok(await go(pass)); assert.ok(await go(pass)); assert.equal(count(), 1);
  assert.ok(!(await go(fail))); assert.ok(!(await go(fail))); assert.equal(count(), 3);
  put(d, { "x.txt": "2" }); assert.ok(await go(pass)); assert.equal(count(), 4);
});

test("a lint that already failed excuses its old problems, not new ones", async () => {
  const d = repo({ "package.json": JSON.stringify({ scripts: { lint: "node lint.js", test: "node -e 0" } }), "lint.js": "console.log(require('fs').readFileSync('found.txt', 'utf8')); process.exit(1);", "found.txt": "a.js:1:1: bad name" });
  const before = await runChecks(d), known = Object.fromEntries(before.results.filter((r) => !r.ok).map((r) => [r.name, r.failing]));
  assert.deepEqual(known, { lint: ["a.js: bad name"] });
  put(d, { "found.txt": "a.js:7:1: bad name" }); assert.ok((await runChecks(d, { known })).ok);
  put(d, { "found.txt": "a.js:7:1: bad name\na.js:9:1: bad name" }); assert.ok(!(await runChecks(d, { known })).ok);
});

test("a check that fails now and then never becomes a pass that sticks, and the finished work is checked for real", async () => {
  const d = repo({ "x.txt": "flaky" }), log = path.join(tmp, "flaky"), at = log.replace(/\\/g, "/");
  fs.writeFileSync(log, "");
  const cmd = `node -e "fs.appendFileSync('${at}','x');process.exit(fs.readFileSync('${at}','utf8').length%2)"`;
  const go = (o) => runChecks(d, { extra: [{ name: "c", cmd }], ...o }).then((r) => r.ok);
  assert.deepEqual([await go(), await go(), await go(), await go()], [false, true, false, true]);
  const e = repo({ "y.txt": "fine" }), ran = path.join(tmp, "real"), ok = { extra: [{ name: "c", cmd: `node -e "fs.appendFileSync('${ran.replace(/\\/g, "/")}','x')"` }] };
  await runChecks(e, ok); await runChecks(e, ok); await runChecks(e, { ...ok, real: true });
  assert.equal(fs.readFileSync(ran, "utf8"), "xx");
});

test("the hidden tests run once: the project's pytest leaves them out only when their own command runs them all", () => {
  const own = [{ name: "lint", cmd: "python -m ruff check ." }, { name: "test", cmd: "python -m pytest -q" }], cmds = (cmd) => apart(own, cmd ? [{ name: "harsh tests", cmd }] : []).map((c) => c.cmd);
  for (const all of ["python -m pytest tests/evil", "pytest -q tests/evil/", "python -m pytest ./tests/evil -v"]) assert.equal(cmds(all)[1], "python -m pytest -q --ignore=tests/evil", all);
  for (const part of ["", "python -m pytest tests/evil/test_a.py", "python -m pytest tests/evil -k fast", "python -m pytest tests/evil -x", "node --test tests/evil"]) assert.equal(cmds(part)[1], "python -m pytest -q", part);
  assert.equal(cmds("python -m pytest tests/evil")[0], "python -m ruff check .");
});

test("whoever looks hears which check runs, how far it is and how it went", async () => {
  const d = repo({ "x.txt": "tell", "slow.js": "console.log('.... [ 50%]'); setTimeout(() => console.log('.... [100%]'), 300);" }), heard = [];
  await runChecks(d, { only: true, real: true, extra: [{ name: "a", cmd: "node slow.js" }, { name: "b", cmd: 'node -e "process.exit(1)"' }], tell: (s) => heard.push(s.map((c) => `${c.state}${c.percent ?? ""}`).join(" ")) });
  // Side by side: both start at once, and each says how far it is.
  assert.deepEqual([heard[0], heard[1], heard.at(-1)], ["now wait", "now now", "ok100 bad"]);
  assert.ok(heard.some((h) => h.startsWith("now50")), heard.join(" | "));
  assert.equal(percentOf("no numbers here"), null);
});

test("single hidden tests can be ruled wrong, but never hide anything else that failed", async () => {
  const wrong = [{ file: "tests/evil/test_a.py", test: "test_old" }], r = (failing, more) => ({ name: "harsh tests", ok: false, failing, log: "x", ...more });
  const a = "tests/evil/test_a.py::";
  assert.equal(apartFrom(r([`${a}test_old[1]`, `${a}test_old[2]`]), wrong).ok, true);
  for (const other of [`${a}test_older`, "tests/evil/test_b.py::test_old"]) assert.equal(apartFrom(r([`${a}test_old`, other]), wrong).ok, false);
  assert.deepEqual(apartFrom(r([`${a}test_old`, `${a}test_new`]), wrong).failing, [`${a}test_new`]);
  assert.equal(apartFrom(r([`${a}test_old`], { cut: true }), wrong).ok, false);
  assert.equal(apartFrom({ ...r([`${a}test_old`]), name: "lint" }, wrong).ok, false);
  // pytest says that two went wrong and names one: what the other is, nobody knows.
  const d = folder({ "say.js": "console.log('FAILED tests/evil/test_a.py::test_old - x\\n=== ' + process.argv[2] + ' in 1s ==='); process.exit(1)" });
  const run = async (sum) => (await runChecks(d, { only: true, wrong, extra: [{ name: "harsh tests", cmd: `node say.js "${sum}"` }] })).ok;
  assert.deepEqual([await run("1 failed, 3 passed"), await run("1 failed, 1 error")], [true, false]);
  assert.deepEqual(failing("ERROR tests/test_a.py::test_x - boom\nERROR tests/test_b.py"), ["tests/test_a.py::test_x", "tests/test_b.py"]);
});

test("skipped tests are counted, a skip with a fixed condition is a dodge, and narrowed settings reach the reviewers", () => {
  assert.deepEqual(["3 passed, 2 skipped in 1s", "OK (skipped=4)", "# skipped 5", "\u2139 skipped 0", "ok"].map(skipped), [2, 4, 5, 0, 0]);
  const of = (l) => dodges(`+++ b/tests/test_a.py\n+${l}`, "").length;
  assert.deepEqual(["@unittest.skipIf(True, 'x')", "@pytest.mark.skipif(True, reason='x')", "@unittest.skipUnless(False, 'x')", "@unittest.skipIf(torch is None, 'x')"].map(of), [1, 1, 1, 0]);
  assert.match(touched("A\tpyproject.toml\nM\tsrc/a.py", "", "").join(), /^pyproject\.toml says what the checks look at/);
});

test("a command ends when it ends, whatever it leaves running, and only silence counts as hanging", async () => {
  const d = folder({
    "leaves.js": "require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'inherit', detached: true }).unref(); console.log('done')",
    "slow.js": "let n = 0; const t = setInterval(() => { console.log(n); if (++n > 12) clearInterval(t); }, 250)",
  });
  const t0 = Date.now(), left = await sh("node leaves.js", d, { timeout: 60000 });
  assert.ok(left.ok && /done/.test(left.out) && Date.now() - t0 < 15000);
  assert.equal((await sh("node slow.js", d, { timeout: 2000, most: 60000 })).ok, true);
  assert.equal((await sh("node slow.js", d, { timeout: 2000 })).late, true);
  assert.equal((await sh("node slow.js", d, { timeout: 60000, most: 1500 })).late, true);
});

test("checks run side by side, a build goes first, and what just passed on the same files isn't run again", async () => {
  // Each of the two passes only when it meets the other one at work, so this holds on a slow computer too.
  const meet = "const fs = require('fs'), [me, other] = process.argv.slice(2), t = Date.now(); fs.appendFileSync('order', me);\n(function look() { if (fs.readFileSync('order', 'utf8').includes(other)) return; if (Date.now() - t > 20000) process.exit(1); setTimeout(look, 20); })();\n";
  const d = repo({ "meet.js": meet }), wait = (ms, tag) => `node -e "setTimeout(() => require('fs').appendFileSync('order', '${tag}'), ${ms})"`;
  const r = await runChecks(d, { only: true, real: true, extra: [{ name: "a", cmd: "node meet.js a b" }, { name: "b", cmd: "node meet.js b a" }, { name: "build", cmd: wait(1000, "B") }] });
  assert.ok(r.ok, "one waited for the other to end");
  assert.match(fs.readFileSync(path.join(d, "order"), "utf8"), /^B/);
  const again = await runChecks(d, { only: true, real: true, extra: [{ name: "a", cmd: wait(10, "A") }, { name: "c", cmd: 'node -e "process.exit(1)"' }], passed: [wait(10, "A")] });
  assert.deepEqual(again.results.map((x) => x.name), ["c"]);
  assert.doesNotMatch(fs.readFileSync(path.join(d, "order"), "utf8"), /A/);
});
