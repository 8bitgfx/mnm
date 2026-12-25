// What a command printed, shorter: everything an agent acts on stays, whatever command it came from.
import assert from "node:assert/strict";
import { test } from "node:test";
import { shrink } from "../mnm/kit/shrink.mjs";

test("every search hit stays, and the file is named once", () => {
  assert.equal(shrink("src/a.js:1:one\nsrc/a.js:20:two\nsrc/b.js:3:three\n"), "src/a.js\n 1:one\n 20:two\nsrc/b.js:3:three\n");
  assert.equal(shrink("C:\\x\\a.py:1:one\nC:\\x\\a.py:2:two"), "C:\\x\\a.py\n 1:one\n 2:two");
  assert.equal(shrink("12:30:01 started\n12:30:05 ended"), "12:30:01 started\n12:30:05 ended");
});

test("a diff keeps every changed line and one line around it", () => {
  const d = "diff --git a/x.js b/x.js\nindex 111..222 100644\n--- a/x.js\n+++ b/x.js\n@@ -1,7 +1,7 @@\n a\n b\n c\n-old\n+new\n d\n e\n f\n";
  assert.equal(shrink(d), "diff --git a/x.js b/x.js\n@@ -1,7 +1,7 @@\n …\n c\n-old\n+new\n d\n …");
  assert.match(shrink("diff --git a/n b/n\nnew file mode 100644\n--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+--- a/fake"), /--- \/dev\/null[^]*\+--- a\/fake/);
});

test("passed tests, inner stack lines, repeated lines and listings are counted, never failures", () => {
  const t = [...Array(9)].map((_, i) => `✔ test ${i} (1.${i}ms)`).join("\n");
  assert.equal(shrink(`${t}\n✖ add is wrong\n    at add (src/a.js:1:2)\n    at run (node:internal/x:1)\n    at go (node:internal/y:2)`), "[9 passed]\n✖ add is wrong\n    at add (src/a.js:1:2)\n    [2 lines inside packages]");
  assert.equal(shrink([1, 2, 3, 4, 5].map((n) => `step ${n} of the download`).join("\n")), "step 1 of the download\n[3 more like it]\nstep 5 of the download");
  assert.equal(shrink("total 9\ndrwxr-xr-x 1 u 1 0 Dec 1 10:00 .\ndrwxr-xr-x 1 u 1 0 Dec 1 10:00 src\n-rw-r--r-- 1 u 1 2048 Dec 1 10:00 a b.md"), "total 9\nsrc/\na b.md  2K");
});

test("a printed file stays as it is", () => {
  const f = [1, 2, 3, 4, 5].map((n) => `  row_${n} = ${n}000,   `).join("\n\n\n");
  assert.equal(shrink(f, "cd x && cat a.py"), f);
});
