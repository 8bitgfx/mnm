// P10: The title is the Explainer's name for the job when there is one, else the first line of the goal.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm } from "./_helper.mjs";

// P10: "The title is the Explainer's name for the job when there is one, else the first line of the goal."
// Contract: "title: final, the simple event's name, else the goal's first line, at most 80 characters"
test("P10 uses Explainer name when present, else first line of goal capped at 80 chars, ignoring failed simple", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const named = reportOf(buildEvents({
    goal: "Very technical first line\nSecond line of goal",
    simple: { answer: "Done.", why: ["Ok."], sure: "High.", name: "Faster profile lookups" },
  }), { run: "r1" });
  assert.equal(named.title, "Faster profile lookups");

  const longFirstLine = "A".repeat(120) + "\nSecond line should never appear";
  const unnamed = reportOf(buildEvents({ goal: longFirstLine, simple: null }), { run: "r1" });
  assert.ok(unnamed.title.length <= 80, `expected title <= 80 chars, got ${unnamed.title.length}`);
  assert.ok(!unnamed.title.includes("\n"), "title must only use the first line");
  assert.ok(!unnamed.title.includes("Second line"));

  const failedSimple = reportOf(buildEvents({
    goal: "Fallback goal line\nMore details",
    simple: { failed: true, name: "Should be ignored" },
  }), { run: "r1" });
  assert.equal(failedSimple.title, "Fallback goal line");
});

// Contract: "interim, 'So far: <step in plain words> is done'. Phases in plain words: questions 'Asking', plan 'Planning', build 'Building', join 'Putting it together', test 'Testing', review 'Double-checking'."
test("P10 interim report title translates every phase name into plain words", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const expected = {
    questions: "Asking",
    plan: "Planning",
    build: "Building",
    join: "Putting it together",
    test: "Testing",
    review: "Double-checking",
  };
  for (const [phase, plain] of Object.entries(expected)) {
    const rep = reportOf(buildEvents({ end: null }), { run: "r1", file: `step-1-${phase}`, step: phase });
    assert.equal(rep.title, `So far: ${plain} is done`);
  }
});
