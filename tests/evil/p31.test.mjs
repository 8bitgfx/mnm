// P31: After a run that ended without plain words is explained from the panel, its report.md holds those words.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { swarm } from "../../swarm/test/fake-swarm.mjs";
import { loadMnm } from "./_helper.mjs";

// P31: "After a run that ended without plain words is explained from the panel, its report.md holds those words."
// Contract: "After explainLater put an ended run in plain words, the final report is written again with them, if the run has one; it asks for the report's fields then too."
test("P31 explainLater rewrites report.md with the Explainer's words and requests report fields", async () => {
  const { readReport } = await loadMnm("showtell.mjs");

  // 1. Run finishes with showAndTell on, but Explainer fails so report has no plain words yet.
  const first = await swarm(
    { explain: () => { throw new Error("temporary outage"); } },
    { "Round?": "You decide" },
    { config: { showAndTell: true, simple: true } },
  );
  assert.equal(first.out.ok, true);
  const run = first.events.find((e) => e.type === "start").runId;
  const before = readReport(run);
  assert.ok(before, "initial report must exist");
  assert.doesNotMatch(before.markdown, /LATER_EXPLAINED_ANSWER_99/);

  // 2. Explain later from the panel (payload: { explain: run }).
  const laterReply = {
    answer: "LATER_EXPLAINED_ANSWER_99",
    why: ["LATER_WHY_99"],
    sure: "All checks passed.",
    name: "LATER_TITLE_99",
    changes: [{ before: "No adder before", now: "LATER_CHANGE_NOW_99", why: "LATER_CHANGE_WHY_99" }],
    how: "LATER_HOW_99",
    left: [],
  };
  const later = await swarm(
    { explain: () => laterReply },
    {},
    { dir: first.dir, payload: { project: first.dir, goal: "", explain: run } },
  );
  const laterBrief = later.t3.seen.find((s) => s.name === "explain")?.brief ?? "";
  for (const field of ["name", "changes", "how", "left"]) {
    assert.match(laterBrief, new RegExp(`\\b${field}\\b`), `explainLater brief must ask for ${field}`);
  }

  const after = readReport(run);
  assert.ok(after);
  const diskMd = fs.readFileSync(after.path, "utf8");
  assert.match(diskMd, /LATER_TITLE_99/);
  assert.match(diskMd, /LATER_EXPLAINED_ANSWER_99/);
  assert.match(diskMd, /LATER_CHANGE_NOW_99/);
  assert.match(diskMd, /LATER_HOW_99/);
});
