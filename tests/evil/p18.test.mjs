// Hidden tests for P18: Deepest and Deep radios contain their exact visible group descriptions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withLivePanel } from "./_helper.mjs";

// Contract: "P18: The Deepest radio contains the visible text \"Only the planner and checkers think their hardest\", and the Deep radio \"The planner, checkers and managers think harder\"."
test("P18 Deep and Deepest radios show exact visible descriptions of which AIs think harder", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined }, async ({ page }) => {
    const res = await page.js(`(() => {
      const group = document.querySelector('[role="radiogroup"][aria-label="Quality and cost"]');
      if (!group) return null;
      const radios = [...group.querySelectorAll('[role="radio"]')];
      const byName = (want) => radios.find((r) => r.innerText.split(/\\n/).some((line) => line.trim() === want));
      const inspect = (el) => {
        if (!el) return null;
        const st = getComputedStyle(el);
        const b = el.getBoundingClientRect();
        return { text: el.innerText.replace(/\\u00a0/g, " "), visible: b.width > 0 && b.height > 0 && st.visibility !== "hidden" && st.display !== "none" };
      };
      return { deep: inspect(byName("Deep")), deepest: inspect(byName("Deepest")) };
    })()`);

    assert.ok(res, 'expected radiogroup "Quality and cost"');
    assert.ok(res.deep?.visible, "Deep radio should be visible");
    assert.ok(res.deepest?.visible, "Deepest radio should be visible");
    assert.ok(
      res.deep.text.includes("The planner, checkers and managers think harder"),
      `Deep radio text mismatch: ${res.deep.text}`,
    );
    assert.ok(
      res.deepest.text.includes("Only the planner and checkers think their hardest"),
      `Deepest radio text mismatch: ${res.deepest.text}`,
    );
  });
});
