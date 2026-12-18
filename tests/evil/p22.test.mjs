// P22: Phases that took no time still appear in Where the time went with "under a minute",
// and the chart's axis goes above 0.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm, t } from "./_helper.mjs";

// P22: "Phases that took no time still appear in Where the time went with 'under a minute', and the chart's axis goes above 0."
test("P22 zero-duration phases appear with 'under a minute' and chart y-axis upper bound is > 0", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const { markdown } = await loadMnm("reportmd.mjs");
  const sameTime = t(0);
  const rep = reportOf(buildEvents({
    phases: [
      { at: sameTime, type: "phase", phase: "plan" },
      { at: sameTime, type: "phase", phase: "build" },
      { at: sameTime, type: "phase", phase: "test" },
      { at: sameTime, type: "phase", phase: "done" },
    ],
  }), { run: "r1", now: Date.parse(sameTime) });

  const timeBlock = rep.blocks.find((b) => b.kind === "bars" && b.title === "Where the time went");
  assert.ok(timeBlock, "expected 'Where the time went' bars block");
  assert.equal(timeBlock.unit, "minutes");
  assert.ok(timeBlock.items.length >= 3, `expected all 3 non-done phases, got ${timeBlock.items.length}`);
  for (const item of timeBlock.items) {
    assert.equal(item.say, "under a minute", `phase ${item.label} should say 'under a minute'`);
    assert.ok(Number.isFinite(item.value) && item.value >= 0);
  }

  const md = markdown(rep);
  const match = /## Where the time went[\s\S]*?```mermaid\r?\nxychart-beta horizontal[\s\S]*?y-axis[^\n]*0\s*-->\s*([0-9.]+)[\s\S]*?```/.exec(md);
  assert.ok(match, `expected xychart-beta horizontal with y-axis 0 --> <max> in:\n${md}`);
  assert.ok(Number(match[1]) > 0, `chart y-axis upper bound must be > 0, got ${match[1]}`);
});

// Contract: "runs.mjs: tookOf(events, end = Date.now()) is the pure form of took(run, end), which keeps its behaviour and uses it."
test("P22 tookOf sums repeated phases and excludes done", async () => {
  const { tookOf } = await loadMnm("runs.mjs");
  assert.equal(typeof tookOf, "function", "runs.mjs must export tookOf");
  const events = [
    { at: t(0), type: "phase", phase: "plan" },
    { at: t(2), type: "phase", phase: "test" },
    { at: t(5), type: "phase", phase: "build" },
    { at: t(5), type: "phase", phase: "test" },
    { at: t(7.5), type: "phase", phase: "done" },
  ];
  const got = tookOf(events, Date.parse(t(20)));
  assert.equal(got.plan, 2);
  assert.equal(got.build, 0);
  assert.equal(got.test, 5.5);
  assert.equal("done" in got, false);
});
