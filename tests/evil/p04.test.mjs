// Hidden tests for P4: LEVELS keys/values unchanged and LEVEL_NAMES export exact.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as config from "../../swarm/mnm/config.mjs";

// Contract: "P4: LEVELS in config.mjs still has exactly the keys low, medium, high, max with the same values as before; LEVEL_NAMES is { low: \"Light\", medium: \"Balanced\", high: \"Deep\", max: \"Deepest\" }."
test("P4 LEVELS has exact keys low, medium, high, max with exact effort values", () => {
  assert.deepEqual(Object.keys(config.LEVELS), ["low", "medium", "high", "max"]);
  assert.deepEqual(config.LEVELS, {
    low: { council: "low", manager: "low", worker: { easy: "low", medium: "low", hard: "medium" } },
    medium: { council: "medium", manager: "medium", worker: { easy: "low", medium: "medium", hard: "high" } },
    high: { council: "high", manager: "high", worker: { easy: "low", medium: "medium", hard: "high" } },
    max: { council: "max", manager: "high", worker: { easy: "low", medium: "medium", hard: "high" } },
  });
});

// Contract: "New export LEVEL_NAMES = { low: \"Light\", medium: \"Balanced\", high: \"Deep\", max: \"Deepest\" }."
test("P4 LEVEL_NAMES is exported with exact mapping", () => {
  assert.deepEqual(config.LEVEL_NAMES, {
    low: "Light",
    medium: "Balanced",
    high: "Deep",
    max: "Deepest",
  });
  assert.deepEqual(Object.keys(config.LEVEL_NAMES), Object.keys(config.LEVELS));
});
