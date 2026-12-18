// Hidden tests for P5: withLevel on all-auto fills known levels and falls back to high.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, LEVELS, merge, withLevel } from "../../swarm/mnm/config.mjs";

// Contract: "P5: withLevel(merge(DEFAULTS, {}), \"low\").effort deep-equals LEVELS.low; with an unknown or missing level it deep-equals LEVELS.high."
test("P5 withLevel on all-auto fills each known level from LEVELS", () => {
  const base = merge(DEFAULTS, {});
  for (const key of ["low", "medium", "high", "max"]) {
    assert.deepEqual(withLevel(base, key).effort, LEVELS[key], `level ${key}`);
  }
});

// Contract: "P5: ... with an unknown or missing level it deep-equals LEVELS.high."
test("P5 withLevel on all-auto with unknown, empty, null, or missing level falls back to LEVELS.high", () => {
  const base = merge(DEFAULTS, {});
  assert.deepEqual(withLevel(base).effort, LEVELS.high);
  for (const bad of [undefined, null, "", "ultra", "xhigh", "Light", "Deepest", "auto"]) {
    assert.deepEqual(withLevel(base, bad).effort, LEVELS.high, `bad level ${String(bad)}`);
  }
});
