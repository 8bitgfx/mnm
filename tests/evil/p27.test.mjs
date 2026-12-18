// Hidden tests for P27: Models per role shows each role's one-line job, or warning when nobody may do it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withLivePanel } from "./_helper.mjs";

// Contract: "P27: Each role under Models per role shows its one-line job; a role nobody who is on may do shows \"Nobody who is on may do this\" instead."
// Contract: "Council Plans and decides, Reviewers Check the work, Managers Question, split and test the work, Workers Do the work, Explainer Says the outcome in plain words. ... When nobody is picked for the Explainer, its line is Says the outcome in plain words. MnM picks who."
test("P27 Models per role shows each role's one-line job and Explainer's MnM picks who line", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined }, async ({ page }) => {
    await page.click("Models per role", { only: "summary" });
    await page.says("Plans and decides");

    const roles = await page.js(`(() => {
      const summary = [...document.querySelectorAll("summary")].find((s) => s.innerText.includes("Models per role"));
      const details = summary?.closest("details");
      if (!details) return [];
      return [...details.querySelectorAll("button.m-row[aria-expanded]")].map((b) => ({
        text: b.innerText.replace(/\\u00a0/g, " "),
        small: b.querySelector("small")?.innerText.replace(/\\u00a0/g, " ").trim() ?? "",
      }));
    })()`);

    assert.equal(roles.length, 5);
    assert.equal(roles[0].small, "Plans and decides");
    assert.equal(roles[1].small, "Check the work");
    assert.equal(roles[2].small, "Question, split and test the work");
    assert.equal(roles[3].small, "Do the work");
    assert.equal(roles[4].small, "Says the outcome in plain words. MnM picks who");
  });
});

// Contract: "When nobody who is on may do a role, the existing warning Nobody who is on may do this is shown instead."
test("P27 role with no available model shows Nobody who is on may do this instead, and picked Explainer omits MnM picks who", { timeout: 120000 }, async (t) => {
  await withLivePanel(
    t,
    { swarmJson: { roles: { manager: ["nonexistent-model-xyz"], explainer: ["claude-sonnet-5-5"] } } },
    async ({ page }) => {
      await page.click("Models per role", { only: "summary" });
      await page.says("Nobody who is on may do this");

      const roles = await page.js(`(() => {
        const summary = [...document.querySelectorAll("summary")].find((s) => s.innerText.includes("Models per role"));
        const details = summary?.closest("details");
        if (!details) return [];
        return [...details.querySelectorAll("button.m-row[aria-expanded]")].map((b) => ({
          small: b.querySelector("small")?.innerText.replace(/\\u00a0/g, " ").trim() ?? "",
        }));
      })()`);

      assert.equal(roles.length, 5);
      assert.equal(roles[2].small, "Nobody who is on may do this");
      assert.equal(roles[4].small, "Says the outcome in plain words");
    },
  );
});
