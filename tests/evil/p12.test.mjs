// P12: With showAndTell off in the settings or in the run's options, no report event is logged,
// no report folder is written and result(run) has no SHOW & TELL line.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { result } from "../../swarm/mnm/follow.mjs";
import { note } from "../../swarm/mnm/runs.mjs";
import { swarm } from "../../swarm/test/fake-swarm.mjs";
import { loadMnm } from "./_helper.mjs";

// P12: "With showAndTell off in the settings or in the run's options, no report event is logged, no report folder is written and result(run) has no SHOW & TELL line."
test("P12 showAndTell false in settings writes no report event, no folder, and no SHOW & TELL line", async () => {
  const { events } = await swarm({}, { "Round?": "You decide" }, { config: { showAndTell: false, simple: false } });
  const start = events.find((e) => e.type === "start");
  assert.equal("showAndTell" in start, false, "start event must omit showAndTell when off");
  assert.equal(events.some((e) => e.type === "report"), false);
  assert.equal(fs.existsSync(path.join(process.env.MNM_HOME, "runs", start.runId)), false);
  assert.doesNotMatch(result(start.runId), /SHOW & TELL/);
});

// P12: "...or in the run's options..."
test("P12 showAndTell false in run options overrides true in settings", async () => {
  const { events } = await swarm({}, { "Round?": "You decide" }, { config: { showAndTell: true, simple: false }, options: { showAndTell: false } });
  const start = events.find((e) => e.type === "start");
  assert.equal("showAndTell" in start, false, "start event must omit showAndTell when overridden off");
  assert.equal(events.some((e) => e.type === "report"), false);
  assert.equal(fs.existsSync(path.join(process.env.MNM_HOME, "runs", start.runId)), false);
  assert.doesNotMatch(result(start.runId), /SHOW & TELL/);
});

// Contract: "Each writer returns null and writes nothing when the run's start lacks showAndTell: true"
test("P12 writers obey start event in log rather than current config", async () => {
  const { finalReport, stepReport, partReport, reportDir } = await loadMnm("showtell.mjs");
  const run = "p12-legacy-run";
  note(run, { type: "start", mode: "build", goal: "Old run without flag", project: "/p", runId: run });
  note(run, { type: "phase", phase: "build" });
  note(run, { type: "end", ok: true, summary: "Done." });

  assert.equal(await finalReport(run), null);
  assert.equal(await stepReport(run, Date.now() + 600_000), null);
  assert.equal(await partReport(run, { id: "a", title: "A", since: Date.now() - 600_000 }), null);
  assert.equal(fs.existsSync(reportDir(run)), false);
});
