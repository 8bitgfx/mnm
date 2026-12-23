import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { tempDir } from "./helpers.mjs";
import { holdsTests, quotes, unpromised } from "../mnm/checks/promised.mjs";

test("a hidden test file stays only when it quotes words that were really promised", () => {
  const dir = tempDir("mnm-promised-"), at = path.join(dir, "tests/evil");
  fs.mkdirSync(at, { recursive: true });
  const put = (f, t) => fs.writeFileSync(path.join(at, f), t);
  put("p1.test.js", "// Promise: \"An empty name is `rejected`\"\ntest('P1', () => {});\n");
  put("test_p2.py", "# Promise: \"Two calls at once\n#   give two different ids\"\n# The obvious shortcut is a timestamp.\n");
  put("p3.test.js", "// Promise: \"It answers within a millisecond\"\n");
  put("p4.test.js", "test('nobody asked for this', () => {});\n");
  put("p5.test.js", "// Promise: \"empty\"\n"); // fits anywhere, so it proves nothing
  put("inputs.js", "export const xs = [];\n");
  const sources = ["Names. An empty name is rejected, with a reason.", "Two calls at once give two different ids."];
  assert.deepEqual(unpromised(dir, sources).sort(), ["tests/evil/p3.test.js", "tests/evil/p4.test.js", "tests/evil/p5.test.js"]);
  assert.deepEqual(unpromised(path.join(dir, "nowhere"), sources), []);
});

test("quotes are read out of any kind of comment, and helpers aren't taken for tests", () => {
  assert.equal(quotes("/*\n * Promise: \"a b\"\n */").length, 1);
  assert.equal(quotes("const promise = Promise.all([]);").length, 0);
  for (const f of ["a.test.ts", "test_a.py", "a_test.go", "FooTest.java", "a.spec.js"]) assert.ok(holdsTests(f), f);
  for (const f of ["helpers.js", "latest.json", "contest.py"]) assert.ok(!holdsTests(f), f);
});
