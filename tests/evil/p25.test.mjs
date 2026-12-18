// Hidden tests for P25: Steps fold lists the 5 renamed steps with visible one-line explanations; last 3 start with "Builds only. ".
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPanelModule, withLivePanel } from "./_helper.mjs";

const EXPECTED_PARTS = [
  { name: "Ask questions", onlyBuild: false, says: "The Questioner asks you before the work starts" },
  { name: "Question the plan", onlyBuild: false, says: "The Questioner tests the plan before the work starts" },
  { name: "Hidden tests", onlyBuild: true, says: "Another AI writes tests the builders never see" },
  { name: "Check each part", onlyBuild: true, says: "Managers look over their workers' work" },
  { name: "Final review", onlyBuild: true, says: "AIs that didn't plan it look for mistakes" },
];

// Contract: "Each entry of PARTS gets says: string, always visible under its name in Steps. For a part with onlyBuild the visible line starts with \"Builds only. \", which is not part of says itself."
test("P25 PARTS exports exact names, order, says (without Builds only prefix), and onlyBuild flags", async () => {
  const { PARTS } = await loadPanelModule("src/options.ts");
  assert.equal(PARTS.length, 5);
  for (let i = 0; i < EXPECTED_PARTS.length; i++) {
    assert.equal(PARTS[i].name, EXPECTED_PARTS[i].name);
    assert.equal(PARTS[i].says, EXPECTED_PARTS[i].says);
    assert.ok(!PARTS[i].says.startsWith("Builds only."), "Builds only. must not be part of says itself");
    assert.equal(Boolean(PARTS[i].onlyBuild), EXPECTED_PARTS[i].onlyBuild);
  }
});

// Contract: "P25: The Steps fold lists Ask questions, Question the plan, Hidden tests, Check each part and Final review, each with its one-line explanation visible; the last three start that line with \"Builds only.\"."
test("P25 Steps fold displays all five steps with visible explanations and Builds only. prefix on the last three", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined }, async ({ page }) => {
    await page.click("Steps", { only: "summary" });
    await page.until("Steps content", () => page.js(`document.body.innerText.includes("Ask questions")`));

    const rows = await page.js(`(() => {
      const summary = [...document.querySelectorAll("summary")].find((s) => s.innerText.includes("Steps"));
      const details = summary?.closest("details");
      if (!details) return [];
      return [...details.querySelectorAll(".m-row")].map((r) => ({
        text: r.innerText.replace(/\\u00a0/g, " "),
        small: r.querySelector("small")?.innerText.replace(/\\u00a0/g, " ").trim() ?? "",
      }));
    })()`);

    assert.equal(rows.length, 5);
    const fullText = rows.map((r) => r.text).join("\n");
    assert.ok(!fullText.includes("Plan debate"), "old name 'Plan debate' should be gone");
    assert.ok(!fullText.includes("Manager checks"), "old name 'Manager checks' should be gone");

    for (let i = 0; i < EXPECTED_PARTS.length; i++) {
      const want = EXPECTED_PARTS[i];
      const expectedLine = want.onlyBuild ? `Builds only. ${want.says}` : want.says;
      assert.ok(rows[i].text.includes(want.name), `row ${i} missing name "${want.name}"`);
      assert.equal(rows[i].small, expectedLine, `row ${i} explanation mismatch`);
    }
  });
});
