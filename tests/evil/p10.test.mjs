// Hidden tests for P10: rank() never returns effort "auto" with defaults or partial saved effort.council.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, merge } from "../../swarm/mnm/config.mjs";
import { rank } from "../../swarm/mnm/router.mjs";
import { model } from "../../swarm/test/helpers.mjs";

const MODELS = [
  model("claude:claude-opus-5-5", 80),
  model("claude:claude-sonnet-5-5", 80),
  model("google:gemini-4-neon", 80),
  model("open:deepseek-flash-free", 80),
];

const ROLES_AND_DIFFS = [
  { role: "council" },
  { role: "reviewer" },
  { role: "manager" },
  { role: "worker", difficulty: "easy" },
  { role: "worker", difficulty: "medium" },
  { role: "worker", difficulty: "hard" },
  { role: "manager", need: "quick" },
  { role: "worker", need: "search" },
  { role: "manager", need: "tests" },
];

// Contract: "P10: rank() with the defaults, or with only effort.council saved, never returns a row whose effort is \"auto\" for a model that has effort levels."
test("P10 rank() with DEFAULTS never returns effort 'auto' for any role or difficulty", () => {
  for (const spec of ROLES_AND_DIFFS) {
    const rows = rank({ ...spec, models: MODELS, config: DEFAULTS });
    assert.ok(rows.length > 0, `expected rows for ${JSON.stringify(spec)}`);
    for (const r of rows) {
      assert.notEqual(r.effort, "auto", `got auto for ${r.id} in ${JSON.stringify(spec)}`);
      assert.ok(r.efforts.includes(r.effort), `effort ${r.effort} not in ${r.efforts}`);
    }
  }
});

// Contract: "P10: rank() with the defaults, or with only effort.council saved, never returns a row whose effort is \"auto\" for a model that has effort levels."
test("P10 rank() with only effort.council saved never returns effort 'auto'", () => {
  for (const council of ["low", "medium", "high", "max"]) {
    const cfg = merge(DEFAULTS, { effort: { council } });
    for (const spec of ROLES_AND_DIFFS) {
      const rows = rank({ ...spec, models: MODELS, config: cfg });
      assert.ok(rows.length > 0, `expected rows for council=${council} ${JSON.stringify(spec)}`);
      for (const r of rows) {
        assert.notEqual(r.effort, "auto", `got auto for ${r.id} (council=${council}, ${JSON.stringify(spec)})`);
        assert.ok(r.efforts.includes(r.effort), `effort ${r.effort} not in ${r.efforts}`);
      }
    }
  }
});
