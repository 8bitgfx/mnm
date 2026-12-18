// Hidden tests for P15: bars derived independently from effort match [1,1,1], [2,2,2], [3,3,2], [4,3,2] and Auto is null.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPanelModule } from "./_helper.mjs";

const RANK = { low: 1, medium: 2, high: 3, max: 4 };

// Contract: "P15: For Light to Deepest, bars equals [council, manager, worker.medium] of its effort with low 1, medium 2, high 3, max 4: [1,1,1], [2,2,2], [3,3,2], [4,3,2]. Auto's bars are null."
test("P15 bars independently derived from effort match expected tuples and Auto is null", async () => {
  const { LEVELS } = await loadPanelModule("src/options.ts");
  assert.equal(LEVELS[0].name, "Auto");
  assert.equal(LEVELS[0].bars, null);

  const expected = [
    [1, 1, 1],
    [2, 2, 2],
    [3, 3, 2],
    [4, 3, 2],
  ];

  for (let i = 1; i < LEVELS.length; i++) {
    const level = LEVELS[i];
    const derived = [
      RANK[level.effort.council],
      RANK[level.effort.manager],
      RANK[level.effort.worker.medium],
    ];
    assert.deepEqual(level.bars, derived, `${level.name} bars must match derived effort`);
    assert.deepEqual(level.bars, expected[i - 1], `${level.name} bars must match contract`);
  }
});
