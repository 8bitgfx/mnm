// Hidden tests for P23: unknown council effort (e.g. xhigh) checks no radio and leaves first radio as Tab stop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pressKey, withLivePanel } from "./_helper.mjs";

// Contract: "P23: An effort whose council value is no known level, such as xhigh, checks no radio, and the first radio is the Tab stop."
test("P23 unknown council effort 'xhigh' checks no radio and sets first radio as tabindex=0", { timeout: 120000 }, async (t) => {
  const unknownEffort = {
    council: "xhigh",
    manager: "high",
    worker: { easy: "low", medium: "medium", hard: "high" },
  };
  await withLivePanel(t, { swarmJson: { effort: unknownEffort } }, async ({ page }) => {
    const res = await page.js(`(() => {
      const group = document.querySelector('[role="radiogroup"][aria-label="Quality and cost"]');
      if (!group) return null;
      const radios = [...group.querySelectorAll('[role="radio"]')];
      return {
        checked: radios.map((r) => r.getAttribute("aria-checked")),
        tabIndices: radios.map((r) => r.getAttribute("tabindex")),
      };
    })()`);

    assert.ok(res, 'expected radiogroup "Quality and cost"');
    assert.deepEqual(res.checked, ["false", "false", "false", "false", "false"]);
    assert.deepEqual(res.tabIndices, ["0", "-1", "-1", "-1", "-1"]);

    // Focusing the first radio and pressing ArrowDown selects index 0 (same as Segment when at === -1)
    await page.js(`document.querySelectorAll('[role="radiogroup"][aria-label="Quality and cost"] [role="radio"]')[0]?.focus()`);
    await pressKey(page, "ArrowDown");
    const after = await page.js(`[...document.querySelectorAll('[role="radiogroup"][aria-label="Quality and cost"] [role="radio"]')].map((r) => r.getAttribute("aria-checked"))`);
    assert.deepEqual(after, ["true", "false", "false", "false", "false"]);
  });
});
