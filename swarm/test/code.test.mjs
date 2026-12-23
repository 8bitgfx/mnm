import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { added, doubles, reach, search, symbols, twins } from "../mnm/kit/code.mjs";
import { git, put, repo, tmp } from "./repos.mjs";

after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));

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
  // What a builder is told it may reuse: one shared word in a comment is chance.
  const named = (text) => search([...symbols("a.py", "def list_limits():\n    \"\"\"Kept in the checkpoint.\"\"\"\n    pass\n\ndef __init__(checkpoint):\n    pass\n\ndef save_checkpoint(path):\n    pass\n")], text).filter((s) => s.named).map((s) => s.name);
  assert.deepEqual(named("save each checkpoint and init the rest"), ["save_checkpoint"]);
  assert.deepEqual([...added("+++ b/x.js\n@@ -0,0 +3,2 @@\n+a\n+b\n@@ -9,2 +12,0 @@\n")], [["x.js", [[3, 4]]]]);
});

test("the tests that reach a change are found through other files", async () => {
  const d = repo({ "src/a.js": "export const a = 1;", "src/b.js": "import { a } from './a.js'; export const b = a;", "test/b.test.js": "import { b } from '../src/b.js';", "test/c.test.js": "", "pkg/__init__.py": "", "pkg/m.py": "x = 1", "tests/test_m.py": "from pkg.m import x" });
  assert.deepEqual(await reach(d, ["src/a.js"]), ["test/b.test.js"]);
  assert.deepEqual(await reach(d, ["pkg/m.py"]), ["tests/test_m.py"]);
});

test("arrow functions over several lines and conftest fixtures are seen", async () => {
  assert.equal(symbols("a.ts", "export const makePlan = (\n  a: string,\n  b: number,\n) => {\n  return a + b;\n};\n")[0]?.name, "makePlan");
  const d = repo({ "lib.py": "x = 1", "tests/conftest.py": "import lib", "tests/test_a.py": "def test_a(db): pass", "other/test_b.py": "" });
  assert.deepEqual((await reach(d, ["lib.py"])).filter((f) => f.includes("test_")), ["tests/test_a.py"]);
});

test("kit map finds a file by its name from where you are, and from the top of the project", () => {
  const kit = path.resolve(import.meta.dirname, "../mnm/kit/kit.mjs"), dir = path.resolve(import.meta.dirname, "..");
  for (const file of ["test/helpers.mjs", "swarm/test/helpers.mjs"]) assert.match(execFileSync(process.execPath, [kit, "map", file], { cwd: dir, encoding: "utf8" }), /\d+ .*\brepo\b/, file);
});
