import assert from "node:assert/strict";
import { test } from "node:test";
import { fresh, load } from "./help.mjs";

// P6: "28 cores & 2 slots -> 7, 16 & 2 -> 4, 8 & 2 -> 2, 4 & 2 -> 1, 2 & 2 -> 1"
test("P6 all checks together use at most half the cores, and each has one worker", async () => {
  const { runnerWorkers } = await load("cap");
  assert.deepEqual([28, 16, 8, 4, 2].map((cores) => runnerWorkers({ cores, slots: 2, env: {} })), [7, 4, 2, 1, 1]);
  for (let cores = 0; cores <= 130; cores++) for (let slots = 0; slots <= 9; slots++) {
    let most = 1; // counted up instead of divided
    while ((most + 1) * Math.max(1, slots) * 2 <= cores) most++;
    assert.equal(runnerWorkers({ cores, slots, env: {} }), most, `${cores} cores, ${slots} slots`);
  }
});

// P6: "honors positive integer MNM_RUNNER_WORKERS overrides". Contract: "parses to a finite number >= 1", floored; otherwise the formula. slots = most().
test("P6 an override counts only when it is a number from one", () => fresh({}, async () => {
  const { runnerWorkers } = await load("cap");
  const w = (v) => runnerWorkers({ cores: 16, slots: 2, env: { MNM_RUNNER_WORKERS: v } });
  assert.deepEqual(["1", "5", "64", "3.9"].map(w), [1, 5, 64, 3]);
  for (const bad of ["0", "-3", "0.9", "", "lots", "Infinity", "NaN", undefined]) assert.equal(w(bad), 4, `MNM_RUNNER_WORKERS=${bad}`);
  process.env.MNM_CHECKS = "4";
  assert.equal(runnerWorkers({ cores: 16 }), 2);
  process.env.MNM_RUNNER_WORKERS = "9";
  assert.equal(runnerWorkers({ cores: 16 }), 9);
}));
