// Hidden tests for P26: the five step switches still save ask, council.debate, harshTests, laneReview, review.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { loadPanelModule, withLivePanel } from "./_helper.mjs";

// Contract: "P26: The step switches still save the same settings as before: ask, council.debate, harshTests, laneReview, review."
test("P26 PARTS get/set still map to ask, council.debate, harshTests, laneReview, review", async () => {
  const { PARTS } = await loadPanelModule("src/options.ts");
  assert.deepEqual(PARTS[0].set(false), { ask: false });
  assert.deepEqual(PARTS[1].set(false), { council: { debate: false } });
  assert.deepEqual(PARTS[2].set(false), { harshTests: false });
  assert.deepEqual(PARTS[3].set(false), { laneReview: false });
  assert.deepEqual(PARTS[4].set(false), { review: false });

  const sample = { ask: false, council: { debate: false }, harshTests: false, laneReview: false, review: false };
  assert.deepEqual(PARTS.map((p) => p.get(sample)), [false, false, false, false, false]);
});

// Contract: "P26: The step switches still save the same settings as before: ask, council.debate, harshTests, laneReview, review."
test("P26 toggling all five step switches in Settings saves the exact keys to swarm.json", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined }, async ({ page, configPath }) => {
    await page.click("Steps", { only: "summary" });
    await page.says("Question the plan");

    const names = ["Ask questions", "Question the plan", "Hidden tests", "Check each part", "Final review"];
    for (const name of names) {
      await page.click(name, { only: "[role=switch]" });
    }

    await page.until("all five step settings saved false", () => {
      if (!fs.existsSync(configPath)) return false;
      try {
        const s = JSON.parse(fs.readFileSync(configPath, "utf8"));
        return (
          s.ask === false &&
          s.council?.debate === false &&
          s.harshTests === false &&
          s.laneReview === false &&
          s.review === false
        );
      } catch {
        return false;
      }
    }, 10000);

    const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
    assert.equal(saved.ask, false);
    assert.equal(saved.council.debate, false);
    assert.equal(saved.harshTests, false);
    assert.equal(saved.laneReview, false);
    assert.equal(saved.review, false);
  });
});
