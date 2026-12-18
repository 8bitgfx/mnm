// P17: longStep returns null for a phase shorter than the limit, for phase done and for no phases;
// it gives the step and its minutes at or above the limit, and counts consecutive events of the same phase from the first one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadMnm, t } from "./_helper.mjs";

// P17: "longStep returns null for a phase shorter than the limit, for phase done and for no phases; it gives the step and its minutes at or above the limit"
// Contract: "The limit is Number(process.env.MNM_LONG_STEP ?? 3) minutes, read at each call; 0 makes every phase long."
test("P17 longStep handles empty, done, below/at threshold, and dynamic MNM_LONG_STEP env", async () => {
  const { longStep } = await loadMnm("report.mjs");
  const prev = process.env.MNM_LONG_STEP;
  delete process.env.MNM_LONG_STEP;
  try {
    assert.equal(longStep([], Date.parse(t(10))), null, "empty events");
    assert.equal(longStep([{ type: "start", at: t(0) }], Date.parse(t(10))), null, "no phases");
    assert.equal(longStep([{ type: "phase", phase: "done", at: t(0) }], Date.parse(t(60))), null, "done phase");
    assert.equal(longStep([{ type: "phase", phase: "build", at: t(0) }], Date.parse(t(0)) + 179_999), null, "just under 3 min");

    const exact = longStep([{ type: "phase", phase: "build", at: t(0) }], Date.parse(t(3)));
    assert.ok(exact && exact.step === "build" && exact.minutes >= 3, `expected build >= 3 min, got ${JSON.stringify(exact)}`);

    process.env.MNM_LONG_STEP = "0";
    const zero = longStep([{ type: "phase", phase: "plan", at: t(5) }], Date.parse(t(5)));
    assert.ok(zero && zero.step === "plan", "MNM_LONG_STEP=0 makes 0-minute phase long");

    process.env.MNM_LONG_STEP = "10";
    assert.equal(longStep([{ type: "phase", phase: "plan", at: t(0) }], Date.parse(t(9))), null, "reads MNM_LONG_STEP on each call");
    assert.equal(longStep([{ type: "phase", phase: "plan", at: t(0) }], Date.parse(t(10)))?.step, "plan");
  } finally {
    if (prev === undefined) delete process.env.MNM_LONG_STEP;
    else process.env.MNM_LONG_STEP = prev;
  }
});

// P17: "...and counts consecutive events of the same phase from the first one."
test("P17 consecutive duplicate phase events count from the first one, while an intervening phase resets", async () => {
  const { longStep } = await loadMnm("report.mjs");
  const prev = process.env.MNM_LONG_STEP;
  delete process.env.MNM_LONG_STEP;
  try {
    const dup = [
      { type: "phase", phase: "plan", at: t(0) },
      { type: "phase", phase: "build", at: t(1) },
      { type: "phase", phase: "build", at: t(3.5) },
      { type: "phase", phase: "build", at: t(4) },
    ];
    const hit = longStep(dup, Date.parse(t(4.5)));
    assert.ok(hit, "consecutive build events from t(1) to t(4.5) = 3.5 min >= 3");
    assert.equal(hit.step, "build");
    assert.ok(hit.minutes >= 3.4 && hit.minutes <= 3.6, `expected ~3.5 min, got ${hit.minutes}`);

    const split = [
      { type: "phase", phase: "build", at: t(0) },
      { type: "phase", phase: "test", at: t(2) },
      { type: "phase", phase: "build", at: t(3) },
    ];
    assert.equal(longStep(split, Date.parse(t(5))), null, "non-consecutive build from t(3) to t(5) is only 2 min");
  } finally {
    if (prev !== undefined) process.env.MNM_LONG_STEP = prev;
  }
});
