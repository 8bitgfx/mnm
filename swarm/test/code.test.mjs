import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { added, doubles, reach, search, symbols, twins } from "../mnm/code.mjs";
import { runChecks } from "../mnm/gates.mjs";
import { matches, outline, seek, squeeze } from "../mnm/squeeze.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-code-"));
process.env.MNM_HOME = path.join(tmp, "home");
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
let n = 0;
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8" }).trim();
function repo(files) {
  const d = path.join(tmp, `r${n++}`);
  fs.mkdirSync(d); git(d, "init", "-q"); put(d, files); git(d, "commit", "-qm", "one");
  return d;
}
const put = (d, files) => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); } git(d, "add", "-A"); };

const RETRY = `// Tries again when a call fails
export async function withRetry(fn, tries = 3, wait = 100) {
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { if (i === tries - 1) throw e; await new Promise((r) => setTimeout(r, wait * 2 ** i)); }
  }
}
`;
const AGAIN = `export async function attempt(job, max = 5, delay = 50) {
  for (let k = 0; k < max; k++) {
    try { return await job(); } catch (err) { if (k === max - 1) throw err; await new Promise((ok) => setTimeout(ok, delay * 2 ** k)); }
  }
}
`;
const OTHER = `export function parseRow(line) {
  const cells = line.split(",").map((c) => c.trim());
  return { name: cells[0], price: Number(cells[1] ?? 0), tags: cells.slice(2).filter(Boolean) };
}
`;

test("functions are found in every language, strings and comments don't fool it", () => {
  const names = (f, t) => symbols(f, t).map((s) => `${s.name}:${s.line}-${s.end}`);
  assert.deepEqual(names("a.ts", 'const s = "function no() {";\nexport const add = (a: number, b: number): number =>\n  a + b;\nclass Box {\n  async open(key: string) {\n    if (key) {\n      return "}";\n    }\n  }\n}\n'), ["add:2-3", "Box:4-4", "open:5-9"]);
  assert.deepEqual(names("a.py", "def one(x):\n    # def no():\n    return x\n\n\nasync def two():\n    pass\n"), ["one:1-3", "two:6-7"]);
  assert.deepEqual(names("a.go", "func (s *S) Run(a int) error {\n\treturn nil\n}\n"), ["Run:1-3"]);
  assert.deepEqual(names("a.luau", "local function hit(p)\n\tprint(p)\nend\n"), ["hit:1-3"]);
});

test("a helper written again under another name is reported, old code and different code are not", async () => {
  const d = repo({ "src/retry.js": RETRY, "src/row.js": OTHER });
  put(d, { "src/net.js": AGAIN }); git(d, "commit", "-qm", "two");
  const found = await doubles(d, "HEAD~1", 5);
  assert.deepEqual(found.map((t) => [t.a.name, t.b.name]), [["attempt", "withRetry"]]);
  assert.deepEqual(twins([...symbols("a.js", RETRY), ...symbols("b.js", OTHER)]), []);
  assert.equal(search([...symbols("a.js", RETRY), ...symbols("b.js", OTHER)], "retry a failing request")[0].name, "withRetry");
  assert.deepEqual([...added("+++ b/x.js\n@@ -0,0 +3,2 @@\n+a\n+b\n@@ -9,2 +12,0 @@\n")], [["x.js", [[3, 4]]]]);
});

test("the tests that reach a change are found through other files", async () => {
  const d = repo({ "src/a.js": "export const a = 1;", "src/b.js": "import { a } from './a.js'; export const b = a;", "test/b.test.js": "import { b } from '../src/b.js';", "test/c.test.js": "", "pkg/__init__.py": "", "pkg/m.py": "x = 1", "tests/test_m.py": "from pkg.m import x" });
  assert.deepEqual(await reach(d, ["src/a.js"]), ["test/b.test.js"]);
  assert.deepEqual(await reach(d, ["pkg/m.py"]), ["tests/test_m.py"]);
});

test("long output keeps the failure and the end, and says a thing once", () => {
  const out = squeeze(`${"ok 1 - fine\n".repeat(900)}not ok 901 - adds\n  expected 5, got 4\n${"Error: boom 12\n".repeat(400)}${"ok 2 - fine\n".repeat(900)}# fail 1\n`);
  assert.ok(out.length < 3800, String(out.length));
  assert.match(out, /not ok 901 - adds\n {2}expected 5, got 4/); assert.match(out, /# fail 1/);
  assert.ok(out.match(/boom/g).length < 8);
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

test("a shortened list of matches still names every file, JSON shows its make-up, and a log search finds the best lines", () => {
  const out = Array.from({ length: 900 }, (_, i) => `src/f${i % 30}.js:${i}:const old = api(${i}); // ${"x".repeat(60)}`).join("\n"), short = matches(out, 4000);
  assert.ok(short.length < 5000); assert.match(short, /900 lines in 30 files/);
  for (let i = 0; i < 30; i++) assert.match(short, new RegExp(`src/f${i}\\.js \\(30\\)`));
  assert.equal(matches("a.js:1:x"), "a.js:1:x");
  assert.match(outline(JSON.stringify({ rows: Array.from({ length: 500 }, (_, i) => ({ id: i, name: "n" })) })), /rows: list of 500: \{ id: number, name: text \}[\s\S]*First 3 of 500 rows/);
  assert.equal(outline("not json"), null);
  assert.match(seek(`${"noise\n".repeat(50)}database refused\n${"the connection\n".repeat(300)}`, ["database", "connection"], 60), /^51: database refused/);
});

test("arrow functions over several lines and conftest fixtures are seen", async () => {
  assert.equal(symbols("a.ts", "export const makePlan = (\n  a: string,\n  b: number,\n) => {\n  return a + b;\n};\n")[0]?.name, "makePlan");
  const d = repo({ "lib.py": "x = 1", "tests/conftest.py": "import lib", "tests/test_a.py": "def test_a(db): pass", "other/test_b.py": "" });
  assert.deepEqual((await reach(d, ["lib.py"])).filter((f) => f.includes("test_")), ["tests/test_a.py"]);
});
