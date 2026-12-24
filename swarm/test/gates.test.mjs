import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { apart, apartFrom, ciFile, detect, dodges, excused, failing, percentOf, problems, runChecks, skipped, tally, touched } from "../mnm/checks/gates.mjs";
import { sh } from "../mnm/basics/shell.mjs";
import { snapshot } from "../mnm/run/thrash.mjs";
import { inTurn } from "../mnm/computer/slots.mjs";
import { folder } from "./helpers.mjs";
import { put, repo, tmp } from "./repos.mjs";

process.env.MNM_HOME = path.join(tmp, "home");
process.env.MNM_CHECKS ??= "64"; // the side-by-side checks here are measured without the limit across jobs
process.env.MNM_HEADROOM ??= "0"; // and without waiting for free CPU and memory
process.env.MNM_SLOT_COOLDOWN ??= "0";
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

test("a nested package folder that a check runs in gets its dependencies first, one it doesn't use is left alone", async () => {
  const d = folder({
    "package.json": { scripts: { test: "npm run test:sub", "test:sub": "npm --prefix sub test", build: "npm --prefix other run build" } },
    "sub/package.json": { scripts: { test: "node -e \"require('dep')\"" }, dependencies: { dep: "file:../dep" } },
    "dep/package.json": { name: "dep", version: "1.0.0", main: "index.js" }, "dep/index.js": "",
    "other/package.json": { dependencies: { left: "1" } }, "unused/package.json": { dependencies: { gone: "1" } },
  });
  assert.deepEqual(detect(d).setup.map((s) => s.at).sort(), ["other", "sub"]);
  assert.match(ciFile(d), /npm install[^\n]*\n\s+working-directory: sub/);
  fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ scripts: { test: "npm run test:sub", "test:sub": "npm --prefix sub test" } }));
  const r = await runChecks(d);
  assert.ok(r.ok, JSON.stringify(r.results));
  assert.ok(fs.existsSync(path.join(d, "sub/node_modules/dep")));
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

test("how many tests passed and failed is read from the usual runners' summaries, and added up over several runs", () => {
  const cases = [
    ["ℹ tests 48\nℹ pass 46\nℹ fail 2", [46, 2]], ["# pass 5\n# fail 0", [5, 0]],
    ["===== 2 failed, 46 passed, 1 skipped in 0.52s =====", [46, 2]], ["46 passed in 0.10s", [46, 0]], ["== 1 failed, 2 errors in 1.0s ==", [0, 3]],
    ["test result: FAILED. 12 passed; 2 failed; 0 ignored\ntest result: ok. 3 passed; 0 failed;", [15, 2]],
    ["Tests:       2 failed, 212 passed, 214 total", [212, 2]], ["      Tests  2 failed | 212 passed (214)", [212, 2]],
    ["Ran 214 tests in 1.2s\n\nFAILED (failures=1, errors=1, skipped=2)", [210, 2]], ["Ran 10 tests in 0.1s\n\nOK (skipped=1)", [9, 0]],
    ["Ran 3 tests in 0.1s\n\nOK\nℹ pass 4\nℹ fail 1", [7, 1]],
  ];
  for (const [out, [passed, failed]] of cases) assert.deepEqual(tally(out), { passed, failed }, out);
  assert.equal(tally("ok  example.com/x 0.1s\nall good"), null);
});

/** Runs `f` with these variables set, or unset where undefined, and one check at a time. */
async function oneAtATime(vars, f) {
  const all = { MNM_CHECKS: "1", MNM_SLOT_WAIT: "10", ...vars }, before = Object.fromEntries(Object.keys(all).map((k) => [k, process.env[k]]));
  const set = (o) => { for (const [k, v] of Object.entries(o)) if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  set(all);
  try { return await f(); } finally { set(before); }
}
/** Holds the only place until `free()`. */
async function hold() {
  const start = Promise.withResolvers(), stop = Promise.withResolvers(), done = inTurn(async () => { start.resolve(); await stop.promise; });
  await start.promise;
  return { free: () => { stop.resolve(); return done; } };
}

test("a package install waits its turn like a check, and isn't done twice", () => oneAtATime({}, async () => {
  const d = folder({
    "package.json": { scripts: { test: "node -e 0", preinstall: "node seen.js" }, dependencies: { dep: "file:dep" } },
    "dep/package.json": { name: "dep", version: "1.0.0" }, held: "",
    // An install beside the line would find the place held by somebody else, or held by nobody.
    "seen.js": "const fs = require('fs'); fs.appendFileSync('seen', JSON.stringify([fs.existsSync('held'), fs.readdirSync(process.env.MNM_HOME + '/slots')]) + '\\n')",
  });
  const place = await hold(), both = Promise.all([runChecks(d), runChecks(d)]);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!fs.existsSync(path.join(d, "node_modules")));
  fs.rmSync(path.join(d, "held"));
  await place.free();
  for (const r of await both) assert.ok(r.ok, JSON.stringify(r.results));
  assert.equal(fs.readFileSync(path.join(d, "seen"), "utf8"), '[false,["0"]]\n');
  assert.ok(fs.existsSync(path.join(d, "node_modules/dep")));
}));

test("a check that had to wait says so, and says when it starts; one that didn't says nothing twice", () => oneAtATime({}, async () => {
  const d = repo({ "x.txt": "turn" }), place = await hold();
  const go = async (more) => { const heard = []; await runChecks(d, { only: true, real: true, extra: [{ name: "a", cmd: "node -e 0" }], tell: ([s]) => { heard.push(s.state); more?.(s.state); } }); return heard; };
  assert.deepEqual(await go((s) => { if (s === "wait") place.free(); }), ["now", "wait", "now", "ok"]);
  assert.deepEqual(await go(), ["now", "ok"]);
}));

test("a check's test runner is capped, and the project's own command stays what is reported and what CI runs", () =>
  oneAtATime({ MNM_RUNNER_WORKERS: "3", VITEST_MAX_WORKERS: undefined, PYTEST_XDIST_AUTO_NUM_WORKERS: undefined }, async () => {
    const saw = `require("node:fs").appendFileSync("saw", JSON.stringify([process.execArgv.filter((a) => /concurrency/.test(a)), process.env.VITEST_MAX_WORKERS, process.env.PYTEST_XDIST_AUTO_NUM_WORKERS]) + "\\n");`;
    const d = folder({ "package.json": { scripts: { test: "node --test" } }, "a.test.cjs": `${saw} require("node:test")("a", () => {});` }), yml = ciFile(d);
    const r = await runChecks(d, { extra: [{ name: "harsh tests", cmd: "node --test a.test.cjs" }] });
    assert.ok(r.ok, JSON.stringify(r.results));
    assert.deepEqual(r.results.map((x) => x.cmd), ["npm run test", "node --test a.test.cjs"]);
    assert.equal(fs.readFileSync(path.join(d, "saw"), "utf8"), '[["--test-concurrency=3"],"3","3"]\n'.repeat(2));
    assert.equal(ciFile(d), yml);
    assert.match(yml, /run: npm run test\n/); assert.doesNotMatch(yml, /concurrency/);
  }));

test("a type checker that ends with 2, as tsc does, still has a number of errors to compare", async () => {
  const js = (n, code) => `node -e "for (let i = 0; i < ${n}; i++) console.log('src/a.ts(' + (i + 1) + ',1): error TS1: nr' + 'x'.repeat(i)); process.exit(${code})"`;
  const go = (n, code) => runChecks(repo({ "a.txt": "a" }), { extra: [{ name: "types", cmd: js(n, code) }] }).then((g) => snapshot(g).failCount);
  assert.deepEqual([await go(1, 2), await go(3, 2), await go(5, 2)], [1, 3, 5]);
  assert.ok(Number.isNaN(await go(3, 134)), "after a crash nobody knows");
});

/** A runner that says, one call after the other, what `says` names: a failed test, or "" for a pass. */
function scripted(name, says) {
  const calls = path.join(tmp, name), at = calls.replace(/\\/g, "/"), run = `const fs = require("fs"); fs.appendFileSync("${at}", "x"); const s = ${JSON.stringify(says)}, f = s[Math.min(s.length, fs.readFileSync("${at}", "utf8").length) - 1]; console.log(f ? "\\u2716 " + f : "\\u2139 pass 1"); process.exit(f ? 1 : 0)`;
  const d = repo({ "package.json": JSON.stringify({ scripts: { test: "node run.js", "test:files": "node run.js" } }), "run.js": run, "a.test.js": "// alpha adds, beta splits\n" });
  return [d, () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").length : 0)];
}

test("a test that fails only in the second full run is not excused along with the flaky one", async () => {
  const [d] = scripted("second", ["alpha adds", "", "beta splits"]), [r] = (await runChecks(d)).results;
  assert.deepEqual([r.ok, r.failing], [false, ["beta splits"]]);
});
