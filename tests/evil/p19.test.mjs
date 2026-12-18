// Hidden tests for P19: Light..Deepest each show three aria-hidden bars with matching data-h values; Auto has its own decoration.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withLivePanel } from "./_helper.mjs";

const EXPECTED_BARS = [
  ["Light", ["1", "1", "1"]],
  ["Balanced", ["2", "2", "2"]],
  ["Deep", ["3", "3", "2"]],
  ["Deepest", ["4", "3", "2"]],
];

// Contract: "P19: Each of Light, Balanced, Deep and Deepest shows three bars (elements with data-h inside the radio) whose data-h values are those of its bars."
// Contract: "The picture is decoration: aria-hidden. Each bar carries data-h with its number. ... Auto has its own picture, so it doesn't read as \"none\"."
test("P19 Light to Deepest render three aria-hidden bars with exact data-h values and visible heights", { timeout: 120000 }, async (t) => {
  await withLivePanel(t, { swarmJson: undefined }, async ({ page }) => {
    const res = await page.js(`(() => {
      const group = document.querySelector('[role="radiogroup"][aria-label="Quality and cost"]');
      if (!group) return null;
      const radios = [...group.querySelectorAll('[role="radio"]')];
      return radios.map((r) => {
        const bars = [...r.querySelectorAll('[data-h]')].map((b) => ({
          h: b.getAttribute("data-h"),
          hidden: !!b.closest('[aria-hidden="true"]'),
          rect: b.getBoundingClientRect().toJSON(),
        }));
        const autoPic = r.querySelector('[aria-hidden="true"]');
        return {
          text: r.innerText.replace(/\\s+/g, " ").trim(),
          bars,
          hasAriaHiddenPic: !!autoPic && autoPic.getBoundingClientRect().width > 0 && autoPic.getBoundingClientRect().height > 0,
        };
      });
    })()`);

    assert.ok(res && res.length === 5, "expected 5 radios in Quality and cost radiogroup");
    assert.equal(res[0].bars.length, 0, "Auto should not have data-h fixed bars");
    assert.equal(res[0].hasAriaHiddenPic, true, "Auto should have its own visible aria-hidden picture");

    for (let i = 0; i < EXPECTED_BARS.length; i++) {
      const [name, wantH] = EXPECTED_BARS[i];
      const radio = res[i + 1];
      assert.ok(radio.text.includes(name), `expected radio ${i + 1} to be ${name}`);
      assert.deepEqual(radio.bars.map((b) => b.h), wantH, `${name} data-h mismatch`);
      for (const b of radio.bars) {
        assert.equal(b.hidden, true, `${name} bar should be inside aria-hidden="true"`);
        assert.ok(b.rect.width > 0 && b.rect.height > 0, `${name} bar should have non-zero rendered size`);
      }
    }

    // Deepest's bar 1 (data-h=4) must be strictly taller than bar 3 (data-h=2)
    const deepestBars = res[4].bars;
    assert.ok(deepestBars[0].rect.height > deepestBars[2].rect.height, "Deepest data-h=4 bar should be taller than data-h=2 bar");
  });
});
