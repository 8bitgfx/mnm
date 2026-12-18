// Hidden tests for P30: memoryLine() formatting, clamping, fallback to tokens(), and no cache share in Doing.tsx.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { loadPanelModule, PANEL_DIR } from "./_helper.mjs";

// Contract: "P30: memoryLine({ used: 46000, max: 200000 }) is \"Its memory is 23% full.\"; with used above max it says 100%; with max missing, null or 0 it says \"It holds <tokens(used)> tokens in memory.\"."
test("P30 memoryLine formats percent with rounding and clamps at 100%", async () => {
  const { memoryLine } = await loadPanelModule("src/activity.ts");
  assert.equal(typeof memoryLine, "function", "memoryLine must be exported from activity.ts");

  assert.equal(memoryLine({ used: 46000, max: 200000 }), "Its memory is 23% full.");
  assert.equal(memoryLine({ used: 0, max: 200000 }), "Its memory is 0% full.");
  assert.equal(memoryLine({ used: 1, max: 3 }), "Its memory is 33% full.");
  assert.equal(memoryLine({ used: 2, max: 3 }), "Its memory is 67% full.");
  assert.equal(memoryLine({ used: 200000, max: 200000 }), "Its memory is 100% full.");
  assert.equal(memoryLine({ used: 250000, max: 200000 }), "Its memory is 100% full.");
  assert.equal(memoryLine({ used: 999999, max: 1 }), "Its memory is 100% full.");
});

// Contract: "Otherwise: It holds 45k tokens in memory., with the number from the existing tokens()."
test("P30 memoryLine falls back to tokens(used) when max is missing, null, 0, or negative", async () => {
  const { memoryLine, tokens } = await loadPanelModule("src/activity.ts");

  assert.equal(memoryLine({ used: 45000 }), "It holds 45k tokens in memory.");
  assert.equal(memoryLine({ used: 45000, max: null }), "It holds 45k tokens in memory.");
  assert.equal(memoryLine({ used: 45000, max: 0 }), "It holds 45k tokens in memory.");
  assert.equal(memoryLine({ used: 45000, max: -100 }), "It holds 45k tokens in memory.");

  for (const used of [0, 500, 1234, 9950, 1_500_000]) {
    assert.equal(memoryLine({ used, max: null }), `It holds ${tokens(used)} tokens in memory.`);
  }
});

// Contract: "The cache share is no longer shown there."
test("P30 Doing.tsx uses memoryLine and no longer displays cache share", () => {
  const src = fs.readFileSync(path.join(PANEL_DIR, "src", "Doing.tsx"), "utf8");
  assert.ok(src.includes("memoryLine"), "Doing.tsx should call memoryLine");
  assert.ok(!src.includes("came from the cache"), "Doing.tsx must no longer show cache share");
});
