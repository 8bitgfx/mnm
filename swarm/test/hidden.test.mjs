// The hidden tests run once in a gate, whatever the runner is, and after a repair what failed goes first. All of them still run before work passes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { runChecks } from "../mnm/checks/gates.mjs";
import { just, runsAll, without } from "../mnm/checks/hidden.mjs";
import { exactly } from "../mnm/checks/narrow.mjs";
import { folder, repo } from "./helpers.mjs";

process.env.MNM_HOME = folder({});
Object.assign(process.env, { MNM_SLOT_COOLDOWN: "0", MNM_HEADROOM: "0", MNM_SLOT_WAIT: "50" });
const EVIL = "tests/evil", says = (name, body = "") => `import test from "node:test"; import fs from "node:fs"; test(${JSON.stringify(name)}, () => { fs.appendFileSync("ran", ${JSON.stringify(`${name}\n`)}); ${body} });\n`;
const ran = (d) => { const f = path.join(d, "ran"), all = fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").sort() : []; fs.rmSync(f, { force: true }); return all; };
const project = (own, evil) => repo({ "package.json": { type: "module", scripts: { test: "node --test" } }, ".gitignore": "ran\nfixed*\n", ...own, ...Object.fromEntries(Object.entries(evil).map(([n, body]) => [`${EVIL}/${n}.test.js`, says(n, body)])) });
const OWN = { "test/a.test.js": says("own") }, harsh = (...files) => ({ real: true, extra: [{ name: "harsh tests", cmd: `node --test ${files.map((f) => `${EVIL}/${f}`).join(" ")}` }] });

test("a command that surely runs every hidden test is known, also with switches that pick nothing", () => {
  for (const all of ["python -m pytest tests/evil -q -p no:cacheprovider", "pytest -p no:randomly tests/evil/ -vv --tb short", "python3 -m pytest \"tests/evil\" -rA --color=no --durations 5", "npx vitest run tests/evil", "npx jest tests/evil --silent"]) assert.equal(runsAll(all, EVIL), true, all);
  for (const part of ["python -m pytest tests/evil -q -p no:cacheprovider -x", "pytest tests/evil -k a", "pytest tests/evil --lf", "pytest tests/evil -m slow", "pytest tests/evil tests/other", "pytest -q", "npx jest tests/evil -t a", "node --test tests/evil", "make evil", "pytest tests/evil && true"]) assert.equal(runsAll(part, EVIL), false, part);
  const d = folder({ [`${EVIL}/a.test.js`]: "", [`${EVIL}/b.test.js`]: "", [`${EVIL}/help.js`]: "" });
  assert.equal(runsAll(`node --test ${EVIL}/a.test.js ${EVIL}/b.test.js`, EVIL, d), true);
  assert.equal(runsAll(`node --test ${EVIL}/a.test.js`, EVIL, d), false, "a file is left out");
  assert.equal(just(`node --test --no-warnings ${EVIL}/a.test.js ${EVIL}/b.test.js`, [`${EVIL}/b.test.js`]), `node --test --no-warnings ${EVIL}/b.test.js`);
  assert.equal(just("make evil", [`${EVIL}/b.test.js`]), null);
});

test("each hidden test runs once in a gate and the project's own too, and the folder is back after", async () => {
  const d = project(OWN, { first: "", second: "" }), r = await runChecks(d, harsh("first.test.js", "second.test.js"));
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(ran(d), ["first", "own", "second"]);
  assert.equal(fs.readdirSync(path.join(d, EVIL)).length, 2);
  // A command that leaves one out proves less, so then the project's own run has to have them all.
  await runChecks(d, harsh("first.test.js"));
  assert.deepEqual(ran(d), ["first", "first", "own", "second"]);
  await assert.rejects(without(d, EVIL, async () => { throw new Error("stopped"); }), /stopped/);
  assert.equal(fs.readdirSync(path.join(d, EVIL)).length, 2);
});

test("a hidden test that failed goes first and alone, and once it passes all of them run", async () => {
  const d = project(OWN, { first: "", second: `if (!fs.existsSync("fixed")) throw new Error("no");` }), o = harsh("first.test.js", "second.test.js");
  const first = (await runChecks(d, o)).results.find((r) => r.name === "harsh tests");
  assert.deepEqual([first.ok, first.failing], [false, ["second"]]); ran(d);
  const last = { "harsh tests": first.failing };
  assert.equal((await runChecks(d, { ...o, last })).ok, false);
  assert.ok(!ran(d).includes("first"), "the others waited");
  fs.writeFileSync(path.join(d, "fixed"), "");
  assert.equal((await runChecks(d, { ...o, last })).ok, true);
  assert.deepEqual(ran(d), ["first", "own", "second", "second"]);
});

test("a failure that was ruled wrong meanwhile never lets the rest go unchecked", async () => {
  const d = project(OWN, { first: `throw new Error("really broken");`, second: `throw new Error("unfair");` });
  const r = await runChecks(d, { ...harsh("first.test.js", "second.test.js"), last: { "harsh tests": ["second"] }, wrong: [{ file: `${EVIL}/second.test.js`, test: "second" }] });
  assert.equal(r.ok, false); assert.deepEqual(r.results.find((x) => x.name === "harsh tests").failing, ["first"]);
});

test("pytest gets exactly the tests that failed, and nothing a shell could read as more", () => {
  const d = folder({ "tests/test_a.py": "" }), cmd = "python -m pytest -q", of = (...names) => exactly(d, cmd, names);
  assert.equal(of("tests/test_a.py::test_x[case-1]", "tests/test_a.py::T::test_y"), `${cmd} "tests/test_a.py::test_x[case-1]" "tests/test_a.py::T::test_y"`);
  for (const bad of ["tests/test_a.py::test_x[$(x)]", "tests/test_a.py::test_x[%PATH%]", "tests/test_a.py::test_x[a b]", "tests/gone.py::test_x", "test_x"]) assert.equal(of(bad), null, bad);
  assert.equal(exactly(d, "npm run test", ["tests/test_a.py::test_x"]), null);
});
