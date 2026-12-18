// P9: A plan-mode run with showAndTell on gets a report whose first visual block is the flow
// What was decided, and why, with its reasons leading to the decision, a table of the chosen and
// not chosen options, and bars on how well its reasons held when it has claims.
import assert from "node:assert/strict";
import { test } from "node:test";
import { swarm } from "../../swarm/test/fake-swarm.mjs";
import { assertValidFlow, loadMnm, planEvents } from "./_helper.mjs";

const VISUAL = new Set(["flow", "bars", "table"]);

// P9: "first visual block is the flow What was decided, and why, with its reasons leading to the decision, a table of the chosen and not chosen options, and bars on how well its reasons held when it has claims."
test("P9 plan-mode reportOf produces What was decided flow, What was chosen table, and How well the reasons held bars", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const rep = reportOf(planEvents(), { run: "p1" });

  const firstVisual = rep.blocks.find((b) => VISUAL.has(b.kind));
  assert.ok(firstVisual, "expected a visual block");
  assert.equal(firstVisual.kind, "flow");
  assert.equal(firstVisual.title, "What was decided, and why");
  assertValidFlow(assert, firstVisual);

  const decided = firstVisual.nodes.find((n) => n.label.startsWith("Decided:"));
  assert.ok(decided, "expected a Decided: node");
  assert.match(decided.label, /Keep SQLite with WAL mode/);
  // Without simple.why, reasons come from claims with checked->ok, wrong->bad, unsure->unsure
  assert.equal(firstVisual.nodes.find((n) => n.label.includes("50 writes/sec"))?.state, "ok");
  assert.equal(firstVisual.nodes.find((n) => n.label.includes("doubles ops cost"))?.state, "unsure");
  assert.equal(firstVisual.nodes.find((n) => n.label.includes("locks readers"))?.state, "bad");
  for (const n of firstVisual.nodes) {
    if (n.id !== decided.id) {
      assert.ok(firstVisual.edges.some((e) => e.from === n.id && e.to === decided.id), `reason ${n.label} must point to Decided node`);
    }
  }

  const table = rep.blocks.find((b) => b.kind === "table" && b.title === "What was chosen");
  assert.ok(table, "expected 'What was chosen' table");
  assert.deepEqual(table.head, ["Option", "Chosen", "Why"]);
  assert.equal(table.rows[0][1], "✅ yes");
  assert.ok(table.rows.some((r) => r[0].includes("Postgres") && r[1] === "no"));

  const bars = rep.blocks.find((b) => b.kind === "bars" && b.title === "How well the reasons held");
  assert.ok(bars, "expected 'How well the reasons held' bars");
  assert.equal(bars.unit, "reasons");
  const byLabel = Object.fromEntries(bars.items.map((i) => [i.label, i]));
  assert.equal(byLabel["Held when tested"]?.value, 1);
  assert.equal(byLabel["Not confirmed"]?.value, 1);
  assert.equal(byLabel["Turned out false"]?.value, 1);
  for (const item of bars.items) assert.equal(item.of, 3);
});

// P9: "A plan-mode run with showAndTell on gets a report..."
test("P9 plan-mode fake-swarm run writes report.json with plan blocks", async () => {
  const { readReport } = await loadMnm("showtell.mjs");
  const lead = ({ dir }) => ({
    decision: "Use SQLite", why: "Simpler.", worktree: dir,
    claims: [{ text: "Handles load", how: "tested", basis: "measured" }],
    rejected: [{ option: "Postgres", why: "Too heavy" }],
    unsure: [], next: [],
  });
  const referee = () => ({ verdicts: [{ n: 1, state: "held", how: "verified" }] });
  const { events } = await swarm({ lead, referee }, { "Round?": "You decide" }, { config: { mode: "plan", showAndTell: true, simple: false } });
  const run = events.find((e) => e.type === "start").runId;
  const got = readReport(run);
  assert.ok(got, "plan-mode run should produce a final report");
  assert.equal(got.report.blocks.find((b) => VISUAL.has(b.kind))?.title, "What was decided, and why");
  assert.ok(got.report.blocks.some((b) => b.kind === "table" && b.title === "What was chosen"));
  assert.ok(got.report.blocks.some((b) => b.kind === "bars" && b.title === "How well the reasons held"));
});
