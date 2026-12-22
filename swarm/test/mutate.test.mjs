import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { flips, mutationReport, survivors } from "../mnm/mutate.mjs";
import { folder } from "./helpers.mjs";

process.env.MNM_HOME = folder({}); // it takes a place among the checks, and not among the user's own

test("a flip never touches strings, comments or tests", () => {
  const diff = (f, l) => `+++ b/${f}\n@@ -0,0 +7,1 @@\n+${l}`;
  assert.deepEqual(flips(diff("src/a.js", 'if (a > b) say("x > y"); // c < d')), [{ file: "src/a.js", n: 7, at: 5, from: " > ", to: " >= " }]);
  assert.deepEqual(flips(diff("test/a.test.js", "if (a > b) x();")), []);
  assert.equal(flips(diff("a.py", "return total // people  # a > b"))[0].to, " / ", "// divides in Python");
  assert.deepEqual(flips(diff("a.py", "return row * 1000")).map((f) => f.to), [" / "], "a number only when nothing else can change");
  assert.deepEqual(flips(diff("a.js", "const LIMIT = 20;")).map((f) => f.to), ["21"]);
});

test("a change a Python test does notice is never reported as unnoticed", async () => {
  const dir = folder({ "area.py": "def area(w, h):\n    return 0\n", "check.py": "import os\nfrom area import area\nassert os.listdir(os.environ['MNM_HOME'] + '/slots') == ['0']  # it is our turn\nassert area(3, 2) == 6\n" }), g = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir });
  g("init", "-q"); g("add", "."); g("commit", "-qm", "a");
  fs.writeFileSync(path.join(dir, "area.py"), "def area(w, h):\n    big = w + 100\n    return w * h\n");
  g("commit", "-qam", "b");
  const seen = await survivors(dir, "HEAD~1", [{ cmd: "python check.py" }], { budget: 240000 }); // a cold Python on a slow computer takes its time
  assert.deepEqual(seen.map((s) => s.split(" ")[0]), ["area.py:2"], "only the line nothing checks");
  assert.match(fs.readFileSync(path.join(dir, "area.py"), "utf8"), /w \+ 100\n    return w \* h/, "and the file is put back");
});

test("mutationReport computes kill rate cleanly", () => {
  assert.deepEqual(mutationReport(["a:1"], 4), { killed: 3, survived: 1, total: 4, score: 75, survivors: ["a:1"] });
  assert.deepEqual(mutationReport([], 0), { killed: 0, survived: 0, total: 0, score: null, survivors: [] });
});
