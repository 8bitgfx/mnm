// Hidden tests for P6: partial saved effort { council: "low" } ignores passed level and fills from LEVELS.low.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, LEVELS, merge, withLevel } from "../../swarm/mnm/config.mjs";

// Contract: "P6: withLevel(merge(DEFAULTS, { effort: { council: \"low\" } }), \"max\").effort deep-equals LEVELS.low."
test("P6 partial effort { council: 'low' } merged over DEFAULTS fills from LEVELS.low and ignores 'max'", () => {
  const cfg = merge(DEFAULTS, { effort: { council: "low" } });
  assert.deepEqual(withLevel(cfg, "max").effort, LEVELS.low);
  assert.deepEqual(withLevel(cfg, "high").effort, LEVELS.low);
  assert.deepEqual(withLevel(cfg).effort, LEVELS.low);
});

// Contract: "Every manager or worker value that is \"auto\" or missing is filled from LEVELS[council] ?? LEVELS.high; level is ignored."
test("P6 partial effort { council: 'low' } with missing manager and worker fills them from LEVELS.low", () => {
  const cfg = { ...DEFAULTS, effort: { council: "low" } };
  assert.deepEqual(withLevel(cfg, "max").effort, LEVELS.low);
});
