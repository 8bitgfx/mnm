// Hidden tests for P24: at 320px width, picker and Steps list have no sideways scrolling and no clipped text.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withLivePanel } from "./_helper.mjs";

// Contract: "P24: At a panel width of 320px the picker and the Steps list have no sideways scrolling and no clipped text."
test("P24 at 320px width, Quality and cost picker and Steps list have no horizontal overflow or clipped text", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined, width: 320, height: 860 }, async ({ page }) => {
    await page.click("Steps", { only: "summary" });
    await page.says("Question the plan");

    const check = await page.js(`(() => {
      const vw = document.documentElement.clientWidth;
      const docOverflow = document.documentElement.scrollWidth > vw + 1;
      const panel = document.querySelector(".m-panel");
      const panelOverflow = panel ? panel.scrollWidth > panel.clientWidth + 1 : false;

      const group = document.querySelector('[role="radiogroup"][aria-label="Quality and cost"]');
      if (!group) return { hasGroup: false };
      const radios = [...group.querySelectorAll('[role="radio"]')];
      const radioIssues = [];
      for (const r of radios) {
        const b = r.getBoundingClientRect();
        if (b.right > vw + 1 || b.left < -1) radioIssues.push(\`radio out of viewport: \${r.innerText.slice(0, 20)}\`);
        if (r.scrollWidth > r.clientWidth + 1) radioIssues.push(\`radio overflows: \${r.innerText.slice(0, 20)}\`);
        for (const el of r.querySelectorAll("*")) {
          if (el.closest('[aria-hidden="true"]')) continue;
          const st = getComputedStyle(el);
          if ((st.overflowX === "hidden" || st.overflowX === "clip") && el.scrollWidth > el.clientWidth + 1) {
            radioIssues.push(\`clipped text in radio: \${el.innerText.slice(0, 30)}\`);
          }
        }
      }

      const stepsSummary = [...document.querySelectorAll("summary")].find((s) => s.innerText.includes("Steps"));
      const stepsDetails = stepsSummary?.closest("details");
      const stepRows = stepsDetails ? [...stepsDetails.querySelectorAll(".m-row")] : [];
      const stepIssues = [];
      for (const row of stepRows) {
        const b = row.getBoundingClientRect();
        if (b.right > vw + 1 || b.left < -1) stepIssues.push(\`step row out of viewport: \${row.innerText.slice(0, 20)}\`);
        if (row.scrollWidth > row.clientWidth + 1) stepIssues.push(\`step row overflows: \${row.innerText.slice(0, 20)}\`);
        for (const el of row.querySelectorAll("*")) {
          const st = getComputedStyle(el);
          if ((st.overflowX === "hidden" || st.overflowX === "clip") && el.scrollWidth > el.clientWidth + 1) {
            stepIssues.push(\`clipped text in step: \${el.innerText.slice(0, 30)}\`);
          }
        }
      }

      return {
        hasGroup: true,
        docOverflow,
        panelOverflow,
        radioCount: radios.length,
        radioIssues,
        stepCount: stepRows.length,
        stepIssues,
      };
    })()`);

    assert.equal(check.hasGroup, true, 'expected "Quality and cost" radiogroup');
    assert.equal(check.docOverflow, false, "document should not overflow horizontally at 320px");
    assert.equal(check.panelOverflow, false, "panel should not overflow horizontally at 320px");
    assert.equal(check.radioCount, 5);
    assert.deepEqual(check.radioIssues, []);
    assert.equal(check.stepCount, 5);
    assert.deepEqual(check.stepIssues, []);
  });
});
