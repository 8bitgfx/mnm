// P4: For the same build without any Explainer words, the first visual block is still that flow,
// made from the log: it names what was asked, the first sentence of what the builder said it made,
// and the part's goal on the arrow.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertValidFlow, buildEvents, loadMnm, t } from "./_helper.mjs";

const VISUAL = new Set(["flow", "bars", "table"]);

// P4: "without any Explainer words, the first visual block is still that flow, made from the log: it names what was asked, the first sentence of what the builder said it made, and the part's goal on the arrow."
// Contract: "Jobs of the lane council don't count here."
test("P4 builds What is different now flow from log without Explainer, using first sentences and ignoring council jobs", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const events = buildEvents({
    goal: "Speed up user profile queries",
    lanes: [{ id: "cache", title: "Cache", goal: "Avoid repeated DB hits. Keep RAM low.", tasks: [{ id: "t1", title: "Cache", needs: [], difficulty: "easy" }] }],
    jobs: [
      { at: t(3), type: "job", job: "try1", lane: "council", label: "Council attempt", state: "done", text: "Council noise that must not appear." },
      { at: t(4), type: "job", job: "t1", lane: "cache", label: "Add cache", state: "done", text: "Added LRU cache for profiles. Also refactored helper utils." },
    ],
    simple: null,
  });
  const rep = reportOf(events, { run: "r1" });
  const firstVisual = rep.blocks.find((b) => VISUAL.has(b.kind));
  assert.ok(firstVisual, "expected a visual block");
  assert.equal(firstVisual.kind, "flow");
  assert.equal(firstVisual.title, "What is different now, and why");
  assertValidFlow(assert, firstVisual);

  const asked = firstVisual.nodes.find((n) => n.label.startsWith("Asked for:"));
  assert.ok(asked, "expected an 'Asked for:' node");
  assert.match(asked.label, /Speed up user profile queries/);

  const now = firstVisual.nodes.find((n) => n.label.startsWith("Now:"));
  assert.ok(now, "expected a 'Now:' node");
  assert.match(now.label, /Added LRU cache for profiles/);
  assert.doesNotMatch(now.label, /refactored helper utils/, "should only take first sentence of job text");
  assert.ok(!firstVisual.nodes.some((n) => n.label.includes("Council noise")), "council lane jobs must not count");

  const edge = firstVisual.edges.find((e) => e.from === asked.id && e.to === now.id);
  assert.ok(edge, "expected edge from Asked for to Now");
  assert.match(edge.label ?? "", /Avoid repeated DB hits/);
  assert.doesNotMatch(edge.label ?? "", /Keep RAM low/, "edge should take first sentence of part goal");
});

// Contract: "else the job's label ... Left out when there are no changes and no done job, and for an idle build."
test("P4 falls back to job label when text is empty, and omits block when no done non-council jobs or idle", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const withLabel = reportOf(buildEvents({
    jobs: [{ at: t(4), type: "job", job: "t1", lane: "cache", label: "Wire cache middleware", state: "done", text: "" }],
    simple: null,
  }), { run: "r1" });
  const flow = withLabel.blocks.find((b) => b.kind === "flow" && b.title === "What is different now, and why");
  assert.ok(flow && flow.nodes.some((n) => n.label.includes("Wire cache middleware")));

  const noDone = reportOf(buildEvents({
    jobs: [{ at: t(4), type: "job", job: "t1", lane: "cache", label: "Failed job", state: "failed", text: "Oops." }],
    simple: null,
  }), { run: "r1" });
  assert.equal(noDone.blocks.some((b) => b.title === "What is different now, and why"), false);

  const idle = reportOf(buildEvents({ end: { ok: true, idle: true } }), { run: "r1" });
  assert.equal(idle.blocks.some((b) => b.title === "What is different now, and why"), false);
});
