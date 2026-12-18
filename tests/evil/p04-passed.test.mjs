// P4: how many tests passed, read from what the runners print.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import * as G from "../../swarm/mnm/gates.mjs";

process.env.MNM_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-p4-"));

test("P4 each runner's own summary gives the number of tests that passed", () => {
  // "accurately parses passed test counts (or null when unrecognized) from node --test, pytest, jest/vitest, cargo test, unittest, and go test outputs"
  const said = {
    "node, spec": ["✔ shows 99 passed orders (1ms)\n✖ b (2ms)\nℹ tests 8\nℹ suites 0\nℹ pass 7\nℹ fail 1\nℹ skipped 0\n", 7],
    "node, tap": ["not ok 1 - a\n# tests 1\n# pass 0\n# fail 1\n", 0],
    "node, in colour": ["\u001b[34mℹ tests 12\u001b[39m\n\u001b[34mℹ pass 12\u001b[39m\n", 12],
    pytest: ["..F\n=== 2 failed, 13 passed, 4 skipped in 0.12s ===\n", 13],
    "pytest, in colour": ["\u001b[31m===== \u001b[31m\u001b[1m2 failed\u001b[0m, \u001b[32m130 passed\u001b[0m\u001b[31m in 0.12s\u001b[0m =====\n", 130],
    // Files are no tests.
    vitest: [" Test Files  1 failed | 2 passed (3)\n      Tests  1 failed | 41 passed (42)\n   Start at  10:00:00\n", 41],
    jest: ["Test Suites: 1 failed, 2 passed, 3 total\nTests:       1 failed, 41 passed, 42 total\nSnapshots:   0 total\nTime:        1.2 s\n", 41],
    // What `cargo test` prints for every library: its tests, and then those in the docs.
    cargo: ["running 3 tests\ntest result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out\n\n   Doc-tests shop\n\nrunning 0 tests\n\ntest result: ok. 0 passed; 0 failed; 0 ignored\n", 3],
    unittest: ["Ran 7 tests in 0.010s\n\nOK\n", 7],
    "unittest, one": ["Ran 1 test in 0.010s\n\nOK (skipped=1)\n", 1],
    "unittest, some fail": ["FAIL: test_a\n\nRan 7 tests in 0.010s\n\nFAILED (failures=2, errors=1, skipped=1)\n", 4],
    // "subtract `failures=(\d+)` and `errors=(\d+)` (clamped >= 0)"
    "unittest, broken": ["Ran 1 test in 0.000s\n\nFAILED (errors=3)\n", 0],
    go: ["=== RUN   TestA\n--- PASS: TestA (0.00s)\n--- PASS: TestB (0.00s)\n--- FAIL: TestC (0.00s)\nFAIL\n", 2],
    "go, all fail": ["--- FAIL: TestC (0.00s)\nFAIL\n", 0],
  };
  for (const [runner, [out, n]] of Object.entries(said)) assert.equal(G.passed(out), n, runner);
  for (const out of ["", "all good", "3 skipped", "ok  \texample.com/shop\t0.01s\n", "passed", "1 file checked"]) assert.equal(G.passed(out), null, JSON.stringify(out));
});

test("P4 a long output hides nothing, and an early number is not taken for the sum", () => {
  // "inspecting the tail up to 4000 chars, or full output for line-counted formats"
  const noise = "a line that says nothing at all\n".repeat(3000);
  assert.equal(G.passed(`999 passed\n${noise}=== 1 failed, 5 passed in 9s ===\n`), 5);
  assert.equal(G.passed(`${noise}ℹ tests 3\nℹ pass 3\nℹ fail 0\n`), 3);
  assert.equal(G.passed(Array.from({ length: 700 }, (_, i) => `--- PASS: Test${i} (0.00s)`).join("\n")), 700);
});

test("P4 the checks carry the count, also when some failed, and only where tests ran", async () => {
  // "runChecks() attaches numeric passed counts on test and harsh tests results even when ok is false"
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-p4p-"));
  const put = (f, text) => fs.writeFileSync(path.join(dir, f), text), say = (f, text, code = 0) => put(f, `console.log(${JSON.stringify(text)}); process.exitCode = ${code};\n`);
  put("package.json", JSON.stringify({ type: "module", scripts: { test: "node t.js", lint: "node l.js" } }));
  say("t.js", "✖ c\nℹ pass 2\nℹ fail 1", 1); say("l.js", "6 passed"); say("h.js", "=== 4 passed in 1s ==="); say("odd.js", "done");
  const of = async (cmd) => Object.fromEntries((await G.runChecks(dir, { extra: [{ name: "harsh tests", cmd }] })).results.map((r) => [r.name, r]));
  const r = await of("node h.js");
  assert.deepEqual([r.test.ok, r.test.passed, r["harsh tests"].ok, r["harsh tests"].passed], [false, 2, true, 4]);
  // "for `c.name === "test" || c.name === "harsh tests"`"
  assert.equal("passed" in r.lint, false, "a linter runs no tests");
  // "...(pass !== null && { passed: pass })": nothing is said when nobody knows
  assert.equal("passed" in (await of("node odd.js"))["harsh tests"], false);
});
