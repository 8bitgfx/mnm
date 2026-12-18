// Hidden tests for P17: without click or hover, Settings shows LEVEL_LINE and each radio's name, says, and cost as text.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withLivePanel } from "./_helper.mjs";

const EXPECTED = [
  { name: "Auto", says: "MnM picks for each job, by how tricky it is", cost: "Cost varies" },
  { name: "Light", says: "All AIs think less. Fine for easy jobs", cost: "Costs least" },
  { name: "Balanced", says: "All AIs think a fair amount. For everyday work", cost: "Costs more" },
  { name: "Deep", says: "The planner, checkers and managers think harder", cost: "Costs a lot" },
  { name: "Deepest", says: "Only the planner and checkers think their hardest", cost: "Costs most" },
];

// Contract: "P17: Without any click or hover, Settings shows \"How hard your AIs think. Harder gives better work and uses more of your limits.\" and, in every radio, its name, its says and its cost as text."
test("P17 Settings shows LEVEL_LINE and every radio's name, says, and cost without click or hover", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined }, async ({ page }) => {
    const line = "How hard your AIs think. Harder gives better work and uses more of your limits.";
    const res = await page.js(`(() => {
      const text = document.body.innerText.replace(/\\u00a0/g, " ");
      const group = document.querySelector('[role="radiogroup"][aria-label="Quality and cost"]');
      if (!group) return { hasGroup: false, hasLine: text.includes(${JSON.stringify(line)}) };
      const radios = [...group.querySelectorAll('[role="radio"]')];
      return {
        hasGroup: true,
        hasLine: text.includes(${JSON.stringify(line)}),
        radios: radios.map((r) => ({
          text: r.innerText.replace(/\\u00a0/g, " ").replace(/\\s+/g, " ").trim(),
          box: r.getBoundingClientRect().toJSON(),
        })),
      };
    })()`);

    assert.equal(res.hasLine, true, `expected visible LEVEL_LINE: ${line}`);
    assert.equal(res.hasGroup, true, 'expected radiogroup "Quality and cost"');
    assert.equal(res.radios.length, 5);
    for (let i = 0; i < EXPECTED.length; i++) {
      const r = res.radios[i];
      assert.ok(r.box.width > 0 && r.box.height > 0, `radio ${i} should be visible`);
      assert.ok(r.text.includes(EXPECTED[i].name), `radio ${i} missing name "${EXPECTED[i].name}" in "${r.text}"`);
      assert.ok(r.text.includes(EXPECTED[i].says), `radio ${i} missing says "${EXPECTED[i].says}" in "${r.text}"`);
      assert.ok(r.text.includes(EXPECTED[i].cost), `radio ${i} missing cost "${EXPECTED[i].cost}" in "${r.text}"`);
    }
  });
});
