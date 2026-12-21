import assert from "node:assert/strict";
import { test } from "node:test";
import { beats, paretoFront, uncertainty } from "../mnm/measure.mjs";

test("uncertainty computes mean, SE, and Student-t confidence interval", () => {
  const u = uncertainty([10, 12, 14]);
  assert.equal(u.n, 3);
  assert.equal(u.mean, 12);
  assert.ok(u.se > 1 && u.se < 1.2);
  assert.ok(u.low < 10 && u.high > 14);
});

test("beats rejects noisy overlapping samples even when median slightly improves", () => {
  const m = { better: "higher" };
  assert.equal(beats(m, { valid: true, score: 10, spread: 1 }, { valid: true, score: 12, spread: 1 }), true);
  // Wide variance across samples makes mean separation insignificant.
  assert.equal(beats(m, { valid: true, score: 10, spread: 1, samples: [2, 10, 18] }, { valid: true, score: 12, spread: 1, samples: [4, 12, 20] }), false);
  // Tight, clearly separated samples pass.
  assert.equal(beats(m, { valid: true, score: 10, spread: 0.2, samples: [9.9, 10, 10.1] }, { valid: true, score: 12, spread: 0.2, samples: [11.9, 12, 12.1] }), true);
});

test("paretoFront returns only non-dominated trade-off candidates", () => {
  const front = paretoFront([
    { name: "fast-weak", accuracy: 0.7, latencyMs: 10 },
    { name: "balanced", accuracy: 0.85, latencyMs: 20 },
    { name: "accurate-slow", accuracy: 0.95, latencyMs: 100 },
    { name: "dominated", accuracy: 0.8, latencyMs: 50 },
  ], [{ key: "accuracy", better: "higher" }, { key: "latencyMs", better: "lower" }]);
  assert.deepEqual(front.map((x) => x.name), ["fast-weak", "balanced", "accurate-slow"]);
});
