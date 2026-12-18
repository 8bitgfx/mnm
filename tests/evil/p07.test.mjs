// P7: The Now nodes have the state ok only when the run ended well and nothing is unproven, whatever the Explainer wrote.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm } from "./_helper.mjs";

const optimisticSimple = {
  answer: "Everything is 100% perfect and verified!",
  why: ["Flawless."],
  sure: "Completely certain.",
  changes: [
    { before: "Broken login", now: "Perfect login", why: "Users can sign in" },
    { before: "Slow page", now: "Instant page", why: "Better UX" },
  ],
};

// P7: "The Now nodes have the state ok only when the run ended well and nothing is unproven, whatever the Explainer wrote."
test("P7 Now node states follow end.ok and end.unproven regardless of optimistic Explainer text", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const cases = [
    { end: { ok: true, unproven: [] }, want: "ok" },
    { end: { ok: true, unproven: ["Could not test Safari"] }, want: "unsure" },
    { end: { ok: false, unproven: [] }, want: "unsure" },
    { end: { ok: false, unproven: ["Timeout in integration suite"] }, want: "unsure" },
  ];
  for (const useSimple of [true, false]) {
    for (const c of cases) {
      const rep = reportOf(buildEvents({ simple: useSimple ? optimisticSimple : null, end: c.end }), { run: "r1" });
      const flow = rep.blocks.find((b) => b.kind === "flow" && b.title === "What is different now, and why");
      assert.ok(flow, `expected outcome flow (simple=${useSimple})`);
      const nowNodes = flow.nodes.filter((n) => n.label.startsWith("Now:"));
      assert.ok(nowNodes.length > 0, "expected at least one Now node");
      for (const n of nowNodes) {
        assert.equal(n.state, c.want, `simple=${useSimple} ok=${c.end.ok} unproven=${c.end.unproven.length}: got ${n.state}`);
      }
    }
  }
});

// Contract: "Interim report: ... when jobs are done, the picture of 2 as code makes it, titled 'What is done so far' and with unsure for every 'Now' node"
test("P7 interim report always marks Now nodes as unsure", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const rep = reportOf(buildEvents({ simple: optimisticSimple, end: null }), { run: "r1", file: "step-1-build", step: "build" });
  const flow = rep.blocks.find((b) => b.kind === "flow" && b.title === "What is done so far");
  assert.ok(flow, "expected 'What is done so far' flow in interim report");
  const nowNodes = flow.nodes.filter((n) => n.label.startsWith("Now:"));
  assert.ok(nowNodes.length > 0);
  for (const n of nowNodes) assert.equal(n.state, "unsure");
});
