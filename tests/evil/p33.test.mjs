// P33: tidyReport returns null for something that is no report, and drops blocks of an unknown kind without throwing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPanel, t } from "./_helper.mjs";

// P33: "tidyReport returns null for something that is no report, and drops blocks of an unknown kind without throwing."
test("P33 tidyReport returns null for non-reports and drops unknown or malformed blocks without throwing", async () => {
  const { tidyReport } = await loadPanel("report.ts");
  for (const bad of [null, undefined, 0, "hello", true, [], {}, { title: "no blocks" }]) {
    assert.equal(tidyReport(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }

  const raw = {
    run: "r1",
    file: "report",
    final: true,
    step: null,
    ok: true,
    title: "Add cache",
    verdict: "Done, and it passed every check",
    at: t(5),
    blocks: [
      null,
      42,
      { kind: "future_widget", title: "Unknown", payload: { nested: true } },
      { kind: "text", title: "What came out", text: "It works.", items: ["Fast"] },
      { kind: "flow", title: "What is different now, and why", nodes: [{ id: "a", label: "Before: slow", state: "plain" }, { id: "b", label: "Now: fast", state: "ok" }], edges: [{ from: "a", to: "b", label: "cached" }] },
      { kind: "bars", title: "Where the time went", unit: "minutes", items: [{ label: "Build", value: 2, say: "2 min" }] },
      { kind: "table", title: "Checks", head: ["Check", "Result"], rows: [["Lint", "✅ passed"]] },
      { kind: "details", title: "Technical details", items: [{ title: "Goal", lines: ["Add cache"] }] },
    ],
  };

  const clean = tidyReport(raw);
  assert.ok(clean, "valid report with extra unknown blocks must not be rejected");
  assert.deepEqual(
    clean.blocks.map((b) => b.kind),
    ["text", "flow", "bars", "table", "details"],
  );
});

// Contract: "newest(reports) gives the final report or else the latest, or null."
test("P33 newest prefers final report over interim, else picks latest interim, else null", async () => {
  const { newest } = await loadPanel("report.ts");
  assert.equal(newest([]), null);

  const r1 = { file: "step-1-plan", path: "/1.md", title: "Plan", final: false, at: t(1) };
  const r2 = { file: "step-2-build", path: "/2.md", title: "Build", final: false, at: t(5) };
  const fin = { file: "report", path: "/r.md", title: "Final", final: true, at: t(4) };

  assert.equal(newest([r1, r2])?.file, "step-2-build");
  assert.equal(newest([r2, r1])?.file, "step-2-build");
  assert.equal(newest([r1, fin, r2])?.file, "report");
});
