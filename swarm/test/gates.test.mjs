import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { apart, ciFile, detect, dodges, excused, failing, percentOf, problems, runChecks } from "../mnm/gates.mjs";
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
  assert.deepEqual([heard[0], heard[1], heard.at(-1)], ["now wait", "now50 wait", "ok100 bad"]);
  assert.equal(percentOf("no numbers here"), null);
});
