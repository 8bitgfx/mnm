// Hidden tests for P8: withLevel preserves explicit manager/worker overrides while filling auto/missing fields.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, LEVELS, merge, withLevel } from "../../swarm/mnm/config.mjs";

// Contract: "P8: withLevel(merge(DEFAULTS, { effort: { council: \"medium\", manager: \"low\" } }), \"high\").effort has council medium, manager low, and the workers of LEVELS.medium."
test("P8 preserves explicit manager while filling auto workers from LEVELS[council]", () => {
  const cfg = merge(DEFAULTS, { effort: { council: "medium", manager: "low" } });
  const out = withLevel(cfg, "high");
  assert.deepEqual(out.effort, {
    council: "medium",
    manager: "low",
    worker: LEVELS.medium.worker,
  });
});

// Contract: "council stays. Every manager or worker value that is \"auto\" or missing is filled from LEVELS[council] ?? LEVELS.high; level is ignored."
test("P8 preserves explicit subset of worker difficulties while filling auto manager and other workers", () => {
  const cfg = merge(DEFAULTS, { effort: { council: "low", worker: { hard: "max" } } });
  const out = withLevel(cfg, "high");
  assert.deepEqual(out.effort, {
    council: "low",
    manager: LEVELS.low.manager,
    worker: {
      easy: LEVELS.low.worker.easy,
      medium: LEVELS.low.worker.medium,
      hard: "max",
    },
  });
});

// Contract: "council is \"auto\": ... manager and each worker value that is \"auto\" or missing comes from that level too; values the user set stay."
test("P8 when council is auto, preserves explicit manager and worker overrides while filling remaining from passed level", () => {
  const cfg = merge(DEFAULTS, { effort: { manager: "low", worker: { easy: "medium" } } });
  const out = withLevel(cfg, "max");
  assert.deepEqual(out.effort, {
    council: LEVELS.max.council,
    manager: "low",
    worker: {
      easy: "medium",
      medium: LEVELS.max.worker.medium,
      hard: LEVELS.max.worker.hard,
    },
  });
});
