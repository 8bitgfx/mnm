// P32: The panel's reducer keeps one entry per report file, a later event replacing the earlier one,
// and tidy drops a report event without file.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPanel, t } from "./_helper.mjs";

// P32: "tidy drops a report event without file."
// Contract: "ReportEvent { type: 'report', file, path?, title?, final?, step? }. tidy needs file."
test("P32 tidy accepts report event with file and drops report events without file", async () => {
  const { tidy } = await loadPanel("tidy.ts");
  const good = tidy({ at: t(1), type: "report", file: "report", path: "/r/report.md", title: "Done", final: true });
  assert.ok(good && good.type === "report" && good.file === "report");

  for (const bad of [
    { at: t(1), type: "report", title: "Missing file" },
    { at: t(1), type: "report", file: "", title: "Empty file" },
    { at: t(1), type: "report", file: 123, title: "Numeric file" },
  ]) {
    assert.equal(tidy(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

// P32: "The panel's reducer keeps one entry per report file, a later event replacing the earlier one"
// Contract: "RunState.reports: { file, path, title, final, at }[], one for each file, a later event replacing the earlier one in place."
test("P32 reduceEvents replaces duplicate report file in place and preserves order", async () => {
  const { reduceEvents } = await loadPanel("reducer.ts");
  const events = [
    { at: t(0), type: "start", goal: "Build X", project: "/p", runId: "r1" },
    { at: t(1), type: "report", file: "step-1-plan", path: "/r/step-1-plan.md", title: "Plan v1", final: false },
    { at: t(2), type: "report", file: "report", path: "/r/report.md", title: "Final v1", final: true },
    { at: t(3), type: "report", file: "step-1-plan", path: "/r/step-1-plan.md", title: "Plan v2", final: false },
    { at: t(4), type: "report", file: "report", path: "/r/report.md", title: "Final v2", final: true },
  ];
  const state = reduceEvents(events);
  assert.ok(Array.isArray(state.reports), "RunState must have reports array");
  assert.equal(state.reports.length, 2, "must deduplicate by file");
  assert.equal(state.reports[0].file, "step-1-plan");
  assert.equal(state.reports[0].title, "Plan v2");
  assert.equal(state.reports[0].at, t(3));
  assert.equal(state.reports[1].file, "report");
  assert.equal(state.reports[1].title, "Final v2");
  assert.equal(state.reports[1].at, t(4));
});
