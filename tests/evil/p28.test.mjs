// Hidden tests for P28: Settings shows "Workers at once" (not "Parallel workers") with visible line, and +/- stop at 12 and 1.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withLivePanel } from "./_helper.mjs";

// Contract: "P28: Settings shows \"Workers at once\" and no longer \"Parallel workers\"; its plus and minus still stop at 12 and 1."
// Contract: "Parallel workers becomes Workers at once, with the visible line More is faster, and uses your limits sooner."
test("P28 More fold shows Workers at once with explanation, not Parallel workers, and stops at 1", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: { workers: 1 } }, async ({ page }) => {
    await page.click("More", { only: "summary" });
    await page.says("Workers at once");

    const text = await page.text();
    assert.ok(text.includes("Workers at once"), 'expected "Workers at once"');
    assert.ok(text.includes("More is faster, and uses your limits sooner"), "expected visible explanation line");
    assert.ok(!text.includes("Parallel workers"), '"Parallel workers" must no longer appear');

    const minus = await page.look("Fewer workers");
    const plus = await page.look("More workers");
    assert.equal(minus?.off, true, "minus must be disabled at 1");
    assert.equal(plus?.off, false, "plus must be enabled at 1");
  });
});

// Contract: "P28: ... its plus and minus still stop at 12 and 1."
test("P28 Workers at once plus stops at 12 and minus stays enabled", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: { workers: 12 } }, async ({ page }) => {
    await page.click("More", { only: "summary" });
    await page.says("Workers at once");

    const minus = await page.look("Fewer workers");
    const plus = await page.look("More workers");
    assert.equal(plus?.off, true, "plus must be disabled at 12");
    assert.equal(minus?.off, false, "minus must be enabled at 12");
  });
});
