// P15: When every Explainer fails, the run ends as it would have and the report is still written,
// with end.summary under What came out.
import assert from "node:assert/strict";
import { test } from "node:test";
import { swarm } from "../../swarm/test/fake-swarm.mjs";
import { loadMnm } from "./_helper.mjs";

// P15: "When every Explainer fails, the run ends as it would have and the report is still written, with end.summary under What came out."
test("P15 failing Explainers do not fail the run and report falls back to end.summary under What came out", async () => {
  const { readReport } = await loadMnm("showtell.mjs");
  const { out, events } = await swarm(
    { explain: () => { throw new Error("explainer offline"); } },
    { "Round?": "You decide" },
    { config: { simple: true, showAndTell: true } },
  );
  assert.equal(out.ok, true);
  const run = events.find((e) => e.type === "start").runId;
  const endEv = events.findLast((e) => e.type === "end");
  assert.equal(events.some((e) => e.type === "simple" && e.failed), true);

  const got = readReport(run);
  assert.ok(got, "report must still be written when Explainer fails");
  assert.equal(got.report.final, true);
  const cameOut = got.report.blocks.find((b) => b.kind === "text" && b.title === "What came out");
  assert.ok(cameOut, "expected 'What came out' text block");
  assert.equal(cameOut.text, endEv.summary);
  assert.ok(
    got.report.blocks.some((b) => b.kind === "flow" && b.title === "What is different now, and why"),
    "code must still build the outcome flow from the log",
  );
});
