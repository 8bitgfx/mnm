// Hidden tests for P21: single roving tabindex=0 and four-arrow keyboard navigation with wrap + focus movement.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pressKey, withLivePanel } from "./_helper.mjs";

// Contract: "P21: The group has exactly one element with tabindex 0. ArrowDown and ArrowRight choose the next level, ArrowUp and ArrowLeft the one before, they wrap at both ends, and focus moves along."
test("P21 radiogroup has one tabindex=0 and all four arrows move selection, focus, and wrap", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined }, async ({ page }) => {
    const state = () =>
      page.js(`(() => {
        const group = document.querySelector('[role="radiogroup"][aria-label="Quality and cost"]');
        if (!group) return null;
        const radios = [...group.querySelectorAll('[role="radio"]')];
        return {
          tabZeroCount: group.querySelectorAll('[tabindex="0"]').length,
          tabIndices: radios.map((r) => r.getAttribute("tabindex")),
          checked: radios.map((r) => r.getAttribute("aria-checked")),
          focusedIdx: radios.indexOf(document.activeElement),
        };
      })()`);

    const checkAt = async (idx, label) => {
      const s = await state();
      assert.ok(s, `radiogroup missing (${label})`);
      assert.equal(s.tabZeroCount, 1, `expected exactly one tabindex=0 (${label})`);
      assert.equal(s.tabIndices[idx], "0", `expected radio ${idx} tabindex=0 (${label})`);
      assert.equal(s.checked[idx], "true", `expected radio ${idx} aria-checked=true (${label})`);
      assert.equal(s.focusedIdx, idx, `expected focus on radio ${idx} (${label})`);
    };

    // Focus the first radio (Auto, index 0)
    await page.js(`document.querySelectorAll('[role="radiogroup"][aria-label="Quality and cost"] [role="radio"]')[0]?.focus()`);
    await checkAt(0, "initial Auto");

    await pressKey(page, "ArrowDown");
    await checkAt(1, "after ArrowDown -> Light");

    await pressKey(page, "ArrowRight");
    await checkAt(2, "after ArrowRight -> Balanced");

    await pressKey(page, "ArrowUp");
    await checkAt(1, "after ArrowUp -> Light");

    await pressKey(page, "ArrowLeft");
    await checkAt(0, "after ArrowLeft -> Auto");

    // Wrap start -> end via ArrowLeft
    await pressKey(page, "ArrowLeft");
    await checkAt(4, "after ArrowLeft wrap -> Deepest");

    // Wrap end -> start via ArrowDown
    await pressKey(page, "ArrowDown");
    await checkAt(0, "after ArrowDown wrap -> Auto");

    // Wrap start -> end via ArrowUp
    await pressKey(page, "ArrowUp");
    await checkAt(4, "after ArrowUp wrap -> Deepest");

    // Wrap end -> start via ArrowRight
    await pressKey(page, "ArrowRight");
    await checkAt(0, "after ArrowRight wrap -> Auto");
  });
});
