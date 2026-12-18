// Hidden tests for P14: panel LEVELS names, order, says, cost, effort parity with config.mjs, LEVEL_LINE, LEVEL_INFO.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as config from "../../swarm/mnm/config.mjs";
import { loadPanelModule } from "./_helper.mjs";

// Contract: "P14: The panel's LEVELS are named Auto, Light, Balanced, Deep, Deepest in that order, each with a non-empty says and cost; the last four have the same effort objects as LEVELS.low, medium, high and max in config.mjs, and the names in LEVEL_NAMES."
test("P14 panel LEVELS names, says, cost, and exact effort parity with config.mjs", async () => {
  const { LEVELS, levelOf } = await loadPanelModule("src/options.ts");

  assert.deepEqual(
    LEVELS.map((l) => l.name),
    ["Auto", "Light", "Balanced", "Deep", "Deepest"],
  );
  assert.deepEqual(
    LEVELS.slice(1).map((l) => l.name),
    ["low", "medium", "high", "max"].map((k) => config.LEVEL_NAMES[k]),
  );

  const expectedCopy = [
    ["Auto", "MnM picks for each job, by how tricky it is", "Cost varies"],
    ["Light", "All AIs think less. Fine for easy jobs", "Costs least"],
    ["Balanced", "All AIs think a fair amount. For everyday work", "Costs more"],
    ["Deep", "The planner, checkers and managers think harder", "Costs a lot"],
    ["Deepest", "Only the planner and checkers think their hardest", "Costs most"],
  ];

  for (let i = 0; i < expectedCopy.length; i++) {
    const [name, says, cost] = expectedCopy[i];
    assert.equal(LEVELS[i].name, name);
    assert.equal(LEVELS[i].says, says);
    assert.equal(LEVELS[i].cost, cost);
    assert.ok(typeof LEVELS[i].says === "string" && LEVELS[i].says.length > 0);
    assert.ok(typeof LEVELS[i].cost === "string" && LEVELS[i].cost.length > 0);
  }

  assert.deepEqual(LEVELS[0].effort, {
    council: "auto",
    manager: "auto",
    worker: { easy: "auto", medium: "auto", hard: "auto" },
  });
  assert.deepEqual(LEVELS[1].effort, config.LEVELS.low);
  assert.deepEqual(LEVELS[2].effort, config.LEVELS.medium);
  assert.deepEqual(LEVELS[3].effort, config.LEVELS.high);
  assert.deepEqual(LEVELS[4].effort, config.LEVELS.max);

  // levelOf keeps its signature and meaning
  for (let i = 0; i < LEVELS.length; i++) {
    assert.equal(levelOf(LEVELS[i].effort), i);
  }
  assert.equal(levelOf({ council: "xhigh", manager: "high", worker: { easy: "low", medium: "medium", hard: "high" } }), -1);
});

// Contract: "LEVEL_LINE = \"How hard your AIs think. Harder gives better work and uses more of your limits.\" (new export)."
// Contract: "LEVEL_INFO.text is ... It has no choices."
test("P14 LEVEL_LINE and LEVEL_INFO match contract without choices", async () => {
  const { LEVEL_LINE, LEVEL_INFO } = await loadPanelModule("src/options.ts");
  assert.equal(
    LEVEL_LINE,
    "How hard your AIs think. Harder gives better work and uses more of your limits.",
  );
  assert.equal(
    LEVEL_INFO.text,
    "The three bars are those who plan and check, the managers, and the builders. From Balanced up, builders think as hard as their task needs. In a chat or terminal, Light to Deepest are called low, medium, high and max.",
  );
  assert.equal(LEVEL_INFO.choices, undefined);
});
