// Hidden tests for P20: clicking Light checks it, unchecks Auto, saves LEVELS.low, and survives reload.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { LEVELS } from "../../swarm/mnm/config.mjs";
import { withLivePanel } from "./_helper.mjs";

// Contract: "P20: Clicking Light checks it, unchecks Auto, and saves exactly LEVELS.low as effort; after a reload Light is still checked."
test("P20 clicking Light checks it, unchecks Auto, saves LEVELS.low, and persists across reload", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined }, async ({ page, configPath }) => {
    const clickRadio = async (idx) => {
      const pos = await page.js(`(() => {
        const r = document.querySelectorAll('[role="radiogroup"][aria-label="Quality and cost"] [role="radio"]')[${idx}];
        if (!r) return null;
        r.scrollIntoView({ block: "nearest", behavior: "instant" });
        const b = r.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      })()`);
      assert.ok(pos, `expected radio ${idx} in Quality and cost radiogroup`);
      for (const type of ["mousePressed", "mouseReleased"]) {
        await page.send("Input.dispatchMouseEvent", { type, ...pos, button: "left", clickCount: 1 });
      }
      await page.wait(50);
    };

    await clickRadio(1); // Light

    const checked = await page.js(`(() => {
      const radios = [...document.querySelectorAll('[role="radiogroup"][aria-label="Quality and cost"] [role="radio"]')];
      return radios.map((r) => r.getAttribute("aria-checked"));
    })()`);
    assert.deepEqual(checked, ["false", "true", "false", "false", "false"]);

    await page.until("swarm.json written with LEVELS.low", () => {
      if (!fs.existsSync(configPath)) return false;
      try {
        const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
        return saved.effort?.council === "low";
      } catch {
        return false;
      }
    }, 10000);

    const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
    assert.deepEqual(saved.effort, LEVELS.low);

    await page.reload();
    await page.click("Settings");
    await page.until("Quality and cost radiogroup", () => page.js(`!!document.querySelector('[role="radiogroup"][aria-label="Quality and cost"]')`));

    const checkedAfter = await page.js(`(() => {
      const radios = [...document.querySelectorAll('[role="radiogroup"][aria-label="Quality and cost"] [role="radio"]')];
      return radios.map((r) => r.getAttribute("aria-checked"));
    })()`);
    assert.deepEqual(checkedAfter, ["false", "true", "false", "false", "false"]);
  });
});
