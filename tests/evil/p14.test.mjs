// P14: With simple off and showAndTell on, the simple event has only: "report",
// result(run) has no IN PLAIN WORDS part, and the report uses the Explainer's words.
import assert from "node:assert/strict";
import { test } from "node:test";
import { result } from "../../swarm/mnm/follow.mjs";
import { swarm } from "../../swarm/test/fake-swarm.mjs";
import { loadMnm, loadPanel } from "./_helper.mjs";

// P14: "With simple off and showAndTell on, the simple event has only: 'report', result(run) has no IN PLAIN WORDS part, and the report uses the Explainer's words."
// Contract: "When only showAndTell is on, its simple event carries only: 'report'; then result in follow.mjs, the panel's reducer and the plain of end treat it as if it weren't there."
test("P14 simple off + showAndTell on tags simple with only: report, hides IN PLAIN WORDS, and feeds report", async () => {
  const { readReport } = await loadMnm("showtell.mjs");
  const { reduceEvents } = await loadPanel("reducer.ts");
  const explainReply = {
    answer: "UNIQUE_PLAIN_ANSWER_777",
    why: ["UNIQUE_REASON_777"],
    sure: "All checks passed.",
    name: "UNIQUE_TITLE_777",
    changes: [{ before: "No adder", now: "Fast adder", why: "Sums numbers" }],
    how: "Built and tested cleanly.",
    left: [],
  };

  const { events } = await swarm(
    { explain: () => explainReply },
    { "Round?": "You decide" },
    { config: { simple: false, showAndTell: true } },
  );
  const run = events.find((e) => e.type === "start").runId;
  const simpleEv = events.findLast((e) => e.type === "simple" && !e.failed);
  assert.ok(simpleEv, "expected a simple event");
  assert.equal(simpleEv.only, "report");

  const res = result(run);
  assert.doesNotMatch(res, /IN PLAIN WORDS/);
  assert.doesNotMatch(res, /UNIQUE_PLAIN_ANSWER_777/);
  assert.match(res, /SHOW & TELL/);

  const endEv = events.findLast((e) => e.type === "end");
  assert.doesNotMatch(endEv.plain ?? "", /UNIQUE_PLAIN_ANSWER_777/, "end.plain must treat only:'report' as absent");

  const panelState = reduceEvents(events);
  assert.equal(panelState.simple, null, "panel reducer must treat simple with only:'report' as absent");

  const got = readReport(run);
  assert.ok(got, "report must exist");
  assert.equal(got.report.title, "UNIQUE_TITLE_777");
  assert.match(got.markdown, /UNIQUE_PLAIN_ANSWER_777/);
  assert.match(got.markdown, /Fast adder/);
});
