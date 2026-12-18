// Hidden tests for P7: partial saved effort { council: "max" } ignores passed level and fills from LEVELS.max.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, LEVELS, merge, withLevel } from "../../swarm/mnm/config.mjs";

// Contract: "P7: withLevel(merge(DEFAULTS, { effort: { council: \"max\" } }), \"low\").effort deep-equals LEVELS.max."
test("P7 partial effort { council: 'max' } merged over DEFAULTS fills from LEVELS.max and ignores 'low'", () => {
  const cfg = merge(DEFAULTS, { effort: { council: "max" } });
  assert.deepEqual(withLevel(cfg, "low").effort, LEVELS.max);
  assert.deepEqual(withLevel(cfg, "medium").effort, LEVELS.max);
});

// Contract: "council stays. Every manager or worker value that is \"auto\" or missing is filled from LEVELS[council] ?? LEVELS.high; level is ignored."
test("P7 partial effort with unknown council keeps council and fills auto/missing fields from LEVELS.high", () => {
  const cfg = merge(DEFAULTS, { effort: { council: "xhigh" } });
  assert.deepEqual(withLevel(cfg, "low").effort, {
    council: "xhigh",
    manager: LEVELS.high.manager,
    worker: LEVELS.high.worker,
  });
});
