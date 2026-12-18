// P23: Without spend data there is no cost block. A model with usd null says price unknown
// and is never shown as costing 0 dollars.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm } from "./_helper.mjs";

// P23: "Without spend data there is no cost block."
test("P23 omits What it cost when spend is null or has no models", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  for (const spend of [null, undefined, { models: [], total: { tokens: 0, usd: 0 }, missing: 0 }]) {
    const rep = reportOf(buildEvents(), { run: "r1", spend });
    assert.equal(rep.blocks.some((b) => b.title === "What it cost"), false);
  }
});

// P23: "A model with usd null says price unknown and is never shown as costing 0 dollars."
// Contract: "one item per model, dearest first, at most 6. With a total of 0 dollars the unit is 'tokens'. note says: these are API prices, with a subscription it is no extra bill, and 'at least' when spend.missing or a price is missing."
test("P23 unknown price says price unknown, never $0, notes API/subscription/at least, and caps at 6 dearest first", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const spend = {
    models: [
      { model: "m-unknown", used: 1, tokens: 80_000, cached: 0, usd: null, missing: 0 },
      { model: "m-cheap", used: 1, tokens: 10_000, cached: 0, usd: 0.12, missing: 0 },
      { model: "m-dear", used: 2, tokens: 50_000, cached: 0, usd: 3.45, missing: 0 },
      { model: "m-4", used: 1, tokens: 10_000, cached: 0, usd: 0.5, missing: 0 },
      { model: "m-5", used: 1, tokens: 10_000, cached: 0, usd: 0.4, missing: 0 },
      { model: "m-6", used: 1, tokens: 10_000, cached: 0, usd: 0.3, missing: 0 },
      { model: "m-7", used: 1, tokens: 10_000, cached: 0, usd: 0.01, missing: 0 },
    ],
    total: { tokens: 180_000, usd: 4.78, priced: false },
    missing: 0,
  };
  const rep = reportOf(buildEvents(), { run: "r1", spend });
  const cost = rep.blocks.find((b) => b.kind === "bars" && b.title === "What it cost");
  assert.ok(cost, "expected 'What it cost' bars block");
  assert.equal(cost.unit, "dollars");
  assert.ok(cost.items.length <= 6, `expected at most 6 models, got ${cost.items.length}`);
  assert.ok(cost.items[0].label.includes("m-dear"), "dearest model must come first");

  const unknown = cost.items.find((i) => i.label.includes("m-unknown"));
  assert.ok(unknown, "unpriced model should be shown");
  assert.match(unknown.say, /price unknown/i);
  assert.doesNotMatch(unknown.say, /\$0(\.00)?\b|0\s*dollars/i);
  assert.match(cost.note ?? "", /API/i);
  assert.match(cost.note ?? "", /subscription/i);
  assert.match(cost.note ?? "", /at least/i);
});

// Contract: "With a total of 0 dollars the unit is 'tokens'."
test("P23 zero dollar total switches unit to tokens", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const spend = {
    models: [{ model: "local-free", used: 2, tokens: 42_000, cached: 0, usd: 0, missing: 0 }],
    total: { tokens: 42_000, usd: 0, priced: true },
    missing: 0,
  };
  const rep = reportOf(buildEvents(), { run: "r1", spend });
  const cost = rep.blocks.find((b) => b.kind === "bars" && b.title === "What it cost");
  assert.ok(cost);
  assert.equal(cost.unit, "tokens");
});
