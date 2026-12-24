// Only the tests that matter run for a part of the work, and a test that fails for another reason sends nobody to repair it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { reach } from "../mnm/kit/code.mjs";
import { dodges, runChecks } from "../mnm/checks/gates.mjs";
import { near, only, where } from "../mnm/checks/narrow.mjs";
import { folder, repo } from "./helpers.mjs";

process.env.MNM_HOME = folder({});
Object.assign(process.env, { MNM_SLOT_COOLDOWN: "0", MNM_HEADROOM: "0", MNM_SLOT_WAIT: "50" });

const says = (name, body = "") => `import test from "node:test"; import fs from "node:fs"; test(${JSON.stringify(name)}, () => { fs.appendFileSync("ran", ${JSON.stringify(`${name}\n`)}); ${body} });\n`;
/** Two modules with a test each, where every test writes down that it ran. */
const project = (a = "", b = "", more = {}) => repo({
  "package.json": { type: "module", scripts: { test: "node --test" } }, ".gitignore": "ran\nonce\n",
  "src/a.js": "export const a = 1;\n", "src/b.js": "export const b = 1;\n",
  "test/a.test.js": `import "../src/a.js";\n${says("the a one", a)}`, "test/b.test.js": `import "../src/b.js";\n${says("the b one", b)}`, ...more,
});
const ran = (d) => { const f = path.join(d, "ran"), all = fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").sort() : []; fs.rmSync(f, { force: true }); return all; };
const ONCE = `if (!fs.existsSync("once")) { fs.writeFileSync("once", ""); throw new Error("busy computer"); }`;

test("a check for some test files is only made where the runner surely runs just those", () => {
  const of = (script, files = ["test/a.test.js"], more = {}) => only(folder({ "package.json": { scripts: { test: script, ...more } } }), "npm run test", files);
  assert.equal(of("node --test"), "npm run test -- test/a.test.js");
  assert.equal(of("vitest run --coverage"), "npm run test -- test/a.test.js");
  assert.deepEqual([of("node --test test/"), of("tsc && jest"), of("node run-all.js")], [null, null, null]);
  assert.equal(of("node run-all.js", ["test/a.test.js"], { "test:files": "node some.js" }), "npm run test:files -- test/a.test.js");
  assert.deepEqual([of("node --test", ["test/a b.test.js"]), of("node --test", ["test/a&del.test.js"]), of("node --test", ["-x.test.js"]), of("node --test", [])], [null, null, null, null]);
  assert.equal(only(".", "python -m pytest -q", ["tests/test_a.py"]), "python -m pytest -q tests/test_a.py");
  assert.equal(only(".", "python -m unittest discover -s tests", ["tests/test_a.py"]), "python -m unittest discover -s tests -p test_a.py");
  assert.equal(only(".", "cargo test", ["tests/a.rs"]), null);
});

test("a part of the work runs the tests that reach it; the finished work, settings and what nobody can trace run them all", async () => {
  const d = project();
  assert.equal((await runChecks(d, { changed: ["src/a.js"], near: true })).ok, true);
  assert.deepEqual(ran(d), ["the a one"]);
  assert.equal((await runChecks(d, { changed: ["src/a.js"], real: true })).ok, true);
  assert.deepEqual(ran(d), ["the a one", "the b one"]);
  assert.deepEqual([await near(d, "npm run test", ["package.json", "src/a.js"]), await near(d, "npm run test", ["README.md"])], [null, null]);
});

test("a test that fails among the others and passes alone isn't blamed on the work, and is named", async () => {
  const d = project("", ONCE), { ok, results } = await runChecks(d, { real: true });
  assert.equal(ok, true);
  assert.deepEqual(results.find((r) => r.name === "test").flaky, ["the b one"]);
  assert.deepEqual(ran(d), ["the a one", "the a one", "the b one", "the b one", "the b one"], "first the one that failed, alone, and then everything once more: it could need another test to fail");
});

test("a test that really fails still fails, also next to one that passes alone and one that was broken before", async () => {
  const bad = `throw new Error("wrong");`;
  const plain = (await runChecks(project("", bad), { real: true })).results.find((r) => r.name === "test");
  assert.deepEqual([plain.ok, plain.known, plain.failing, plain.flaky], [false, false, ["the b one"], undefined]);
  const both = (await runChecks(project(bad, ONCE), { real: true })).results.find((r) => r.name === "test");
  assert.deepEqual([both.ok, both.known, both.failing, both.flaky], [false, false, ["the a one"], ["the b one"]]);
  const old = (await runChecks(project(bad, ONCE), { real: true, known: { test: ["the a one"] } })).results.find((r) => r.name === "test");
  assert.deepEqual([old.ok, old.known, old.failing, old.flaky], [false, true, ["the a one"], ["the b one"]]);
});

test("what failed last time goes first and alone; once it passes, everything runs", async () => {
  const d = project("", `if (!fs.existsSync("src/fixed.js")) throw new Error("not yet");`), last = { test: ["the b one"] };
  assert.equal((await runChecks(d, { real: true, last })).ok, false);
  assert.ok(!ran(d).includes("the a one"), "the rest waited");
  fs.writeFileSync(path.join(d, "src/fixed.js"), "");
  assert.equal((await runChecks(d, { real: true, last })).ok, true);
  assert.deepEqual(ran(d), ["the a one", "the b one", "the b one"]);
  assert.equal(await where(d, "npm run test", ["a name nobody wrote"]), null);
});

test("sample code in a text is no skipped test, a real skip still is", () => {
  const of = (l) => dodges(`+++ b/test/a.test.js\n+${l}`, "").length;
  assert.deepEqual([`write(dir, "x.test.js", "test.skip('a', f)");`, "const s = 'it.only(1)';"].map(of), [0, 0]);
  assert.deepEqual(["test.skip('a', f);", `test("a", f); it.only("b", f);`, `x("it's"); test.skip("a")`, "describe.skip(`a`, f)"].map(of), [1, 1, 1, 1]);
});

test("a module loaded afresh each time, with ?1 behind its name, still leads to its tests", async () => {
  const d = project("", "", { "test/c.test.js": "await import(`../src/a.js?${1}`);\n" });
  assert.deepEqual((await reach(d, ["src/a.js"])).sort(), ["test/a.test.js", "test/c.test.js"]);
});
