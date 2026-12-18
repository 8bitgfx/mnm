// Hidden tests for P29: Settings provider row shows "82% left" when quota is known (matching ring rounding), and no "% left" when unknown.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withLivePanel } from "./_helper.mjs";

// Contract: "P29: In Settings a provider with 82% of its quota left shows the text \"82% left\"; one without a known quota shows no such text."
// Contract: "In the list of AIs, a provider with a known quota says it in words in its small text, such as 5 models · 82% left, with the same rounding as the ring; without a quota, only what it says today."
test("P29 provider with 82% quota shows '82% left' (with rounding) and provider without quota shows no '% left'", { timeout: 120000 }, async (t) => {
  await withLivePanel(
    t,
    {
      swarmJson: undefined,
      providers: {
        claude: {
          name: "Claude",
          models: ["claude-opus-5-5", "claude-sonnet-5-5"],
          // 100 - 18.4 = 81.6 -> rounds to 82, matching Math.round(p.quota.left)
          usageLimits: { windows: [{ id: "five_hour", usedPercent: 18.4 }] },
        },
        google: {
          name: "Google",
          models: ["gemini-4-neon"],
          // No usageLimits -> quota is null
        },
      },
    },
    async ({ page }) => {
      const rows = await page.js(`(() => {
        return [...document.querySelectorAll(".m-row button.m-open")].map((b) => ({
          text: b.innerText.replace(/\\u00a0/g, " "),
          smalls: [...b.querySelectorAll("small")].map((s) => s.innerText.replace(/\\u00a0/g, " ").trim()),
        }));
      })()`);

      const claude = rows.find((r) => r.text.includes("Claude"));
      const google = rows.find((r) => r.text.includes("Google"));
      assert.ok(claude, `expected Claude provider row in ${JSON.stringify(rows)}`);
      assert.ok(google, `expected Google provider row in ${JSON.stringify(rows)}`);

      assert.ok(
        claude.smalls.some((s) => s.includes("82% left")),
        `expected "82% left" in Claude small text, got: ${JSON.stringify(claude.smalls)}`,
      );
      assert.ok(
        !google.text.includes("% left"),
        `provider without quota should not show "% left", got: ${google.text}`,
      );
    },
  );
});
