// Hidden tests for P16: fresh Settings shows "Quality and cost" radiogroup with 5 radios and only Auto checked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withLivePanel } from "./_helper.mjs";

// Contract: "P16: Settings on a computer with no saved settings shows a radiogroup labelled \"Quality and cost\" with five radios, and Auto is the only one with aria-checked=\"true\"."
test("P16 fresh Settings has Quality and cost radiogroup with five radios and only Auto checked", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined }, async ({ page }) => {
    const info = await page.js(`(() => {
      const heading = [...document.querySelectorAll('[role="heading"]')].find((h) => h.getAttribute("aria-label") === "Quality and cost" || h.innerText.trim() === "Quality and cost");
      const group = document.querySelector('[role="radiogroup"][aria-label="Quality and cost"]');
      if (!group) return { hasHeading: !!heading, hasGroup: false };
      const radios = [...group.querySelectorAll('[role="radio"]')];
      return {
        hasHeading: !!heading,
        hasGroup: true,
        allButtons: radios.every((r) => r.tagName === "BUTTON" && r.getAttribute("type") === "button"),
        count: radios.length,
        checked: radios.map((r) => r.getAttribute("aria-checked")),
        texts: radios.map((r) => r.innerText.replace(/\\s+/g, " ").trim()),
      };
    })()`);

    assert.equal(info.hasHeading, true, 'expected heading "Quality and cost"');
    assert.equal(info.hasGroup, true, 'expected radiogroup with aria-label="Quality and cost"');
    assert.equal(info.allButtons, true, "each radio should be <button type=\"button\">");
    assert.equal(info.count, 5, "expected 5 radios");
    assert.deepEqual(info.checked, ["true", "false", "false", "false", "false"]);
    assert.ok(info.texts[0].includes("Auto"), `first radio should be Auto, got: ${info.texts[0]}`);
  });
});
