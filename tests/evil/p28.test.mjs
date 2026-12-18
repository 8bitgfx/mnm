// P28: result(run) names the absolute path of report.md on a line starting with SHOW & TELL,
// within the first 5000 characters also when the summary and the lists are very long, and the wake message contains it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { result, status } from "../../swarm/mnm/follow.mjs";
import { note } from "../../swarm/mnm/runs.mjs";
import { swarm } from "../../swarm/test/fake-swarm.mjs";

// P28: "result(run) names the absolute path of report.md on a line starting with SHOW & TELL, within the first 5000 characters also when the summary and the lists are very long"
test("P28 result(run) puts SHOW & TELL with absolute path within first 5000 chars even with huge summary and lists", () => {
  const run = `p28-huge-${Date.now()}`;
  const reportPath = path.resolve(process.env.MNM_HOME, "runs", run, "report.md");
  note(run, { type: "start", mode: "build", goal: "Big task", project: "/p", runId: run, showAndTell: true });
  note(run, { type: "simple", who: "Explainer", answer: "Short plain answer.", why: ["Reason 1."], sure: "Checked." });
  note(run, { type: "report", file: "report", path: reportPath, title: "Big task", final: true, plain: "The report is ready." });
  note(run, {
    type: "end", ok: true, branch: "mnm/r/main",
    summary: "LONG_SUMMARY ".repeat(1500),
    checks: ["test: ok"],
    unfinished: Array.from({ length: 50 }, (_, i) => `unfinished ${i}`),
    openFindings: [], unproven: [],
    notes: Array.from({ length: 50 }, (_, i) => `note ${i}`),
  });

  const out = result(run);
  const line = out.split(/\r?\n/).find((l) => l.startsWith("SHOW & TELL"));
  assert.ok(line, `missing SHOW & TELL line in:\n${out.slice(0, 600)}`);
  assert.ok(line.includes(reportPath), `SHOW & TELL line must include absolute path ${reportPath}, got: ${line}`);
  const endPos = out.indexOf(line) + line.length;
  assert.ok(endPos < 5000, `SHOW & TELL line ends at ${endPos}, must be within first 5000 chars`);
  assert.ok(out.indexOf("IN PLAIN WORDS") < out.indexOf(line), "SHOW & TELL must come after IN PLAIN WORDS");
  assert.ok(out.indexOf(line) < out.indexOf("LONG_SUMMARY"), "SHOW & TELL must come before the long summary");
});

// P28: "...and the wake message contains it."
// Contract: "status(run) and result(run) of a run still going on name the newest interim report: Report so far: <path>."
test("P28 wake message carries SHOW & TELL, and in-progress status/result name newest interim report", async () => {
  const sentFile = path.join(process.env.MNM_HOME, "sent.jsonl");
  if (fs.existsSync(sentFile)) fs.unlinkSync(sentFile);

  const { events } = await swarm(
    {},
    { "Round?": "You decide" },
    { config: { showAndTell: true, simple: false }, payload: { wake: "thread-wake-p28" } },
  );
  const run = events.find((e) => e.type === "start").runId;
  const reportEv = events.find((e) => e.type === "report" && e.final);
  assert.ok(reportEv, "expected final report event");

  const sent = fs.readFileSync(sentFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const msg = sent.find((s) => s[0] === "thread-wake-p28")?.[1] ?? "";
  assert.match(msg, /^SHOW & TELL.*report\.md$/m, "wake message must contain SHOW & TELL line");
  assert.ok(msg.includes(reportEv.path), "wake message must contain the report's absolute path");

  // In-progress run with 2 interim reports
  const liveRun = `p28-live-${Date.now()}`;
  const p1 = path.resolve(process.env.MNM_HOME, "runs", liveRun, "step-1-plan.md");
  const p2 = path.resolve(process.env.MNM_HOME, "runs", liveRun, "step-2-build.md");
  note(liveRun, { type: "start", mode: "build", goal: "Ongoing", project: "/p", runId: liveRun, showAndTell: true });
  note(liveRun, { type: "phase", phase: "build" });
  note(liveRun, { type: "report", file: "step-1-plan", path: p1, title: "So far: Planning is done", final: false });
  note(liveRun, { type: "report", file: "step-2-build", path: p2, title: "So far: Building is done", final: false });

  assert.ok(status(liveRun).includes(`Report so far: ${p2}`), "status(run) must name newest interim report");
  assert.ok(result(liveRun).includes(`Report so far: ${p2}`), "result(run) of running job must name newest interim report");
});
