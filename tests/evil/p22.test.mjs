// Hidden tests for P22: saved max effort shows Deepest checked in Settings.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVELS } from "../../swarm/mnm/config.mjs";
import { withLivePanel } from "./_helper.mjs";

// Contract: "P22: Somebody whose saved setting is max sees Deepest checked."
test("P22 saved full LEVELS.max shows Deepest as the only checked radio", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: { effort: LEVELS.max } }, async ({ page }) => {
    const res = await page.js(`(() => {
      const radios = [...document.querySelectorAll('[role="radiogroup"][aria-label="Quality and cost"] [role="radio"]')];
      return {
        checked: radios.map((r) => r.getAttribute("aria-checked")),
        tabIndices: radios.map((r) => r.getAttribute("tabindex")),
        lastText: radios[4]?.innerText ?? "",
      };
    })()`);

    assert.deepEqual(res.checked, ["false", "false", "false", "false", "true"]);
    assert.deepEqual(res.tabIndices, ["-1", "-1", "-1", "-1", "0"]);
    assert.ok(res.lastText.includes("Deepest"));
  });
});

// Contract: "P22: Somebody whose saved setting is max sees Deepest checked."
test("P22 saved partial { effort: { council: 'max' } } also shows Deepest checked", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: { effort: { council: "max" } } }, async ({ page }) => {
    const checked = await page.js(`(() => {
      const radios = [...document.querySelectorAll('[role="radiogroup"][aria-label="Quality and cost"] [role="radio"]')];
      return radios.map((r) => r.getAttribute("aria-checked"));
    })()`);
    assert.deepEqual(checked, ["false", "false", "false", "false", "true"]);
  });
});
