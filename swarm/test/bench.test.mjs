import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { analyze, calibratePrior, errorCorrelation, formatReport, summarizeRun } from "../mnm/bench.mjs";

test("summarizeRun computes phase durations, retry waste, gates, and wildcard/questioner outcomes", () => {
  const s = summarizeRun("r1", [
    { at: "2026-12-01T10:00:00.000Z", type: "start", mode: "build", goal: "test" },
    { at: "2026-12-01T10:00:00.000Z", type: "phase", phase: "plan", size: "normal" },
    { at: "2026-12-01T10:05:00.000Z", type: "phase", phase: "build" },
    { at: "2026-12-01T10:06:00.000Z", type: "job", state: "retrying", seconds: 300 },
    { at: "2026-12-01T10:15:00.000Z", type: "job", state: "done", seconds: 600 },
    { at: "2026-12-01T10:16:00.000Z", type: "gate", ok: false },
    { at: "2026-12-01T10:18:00.000Z", type: "gate", ok: true },
    { at: "2026-12-01T10:19:00.000Z", type: "said", who: "Wildcard", plain: "The Wildcard passed." },
    { at: "2026-12-01T10:19:00.000Z", type: "debate", from: "Questioner", text: "Weak assumption" },
    { at: "2026-12-01T10:20:00.000Z", type: "phase", phase: "done" },
    { at: "2026-12-01T10:20:00.000Z", type: "end", ok: true },
  ]);
  assert.equal(s.minutes, 20);
  assert.deepEqual(s.phases, { plan: 5, build: 15 });
  assert.deepEqual(s.jobs, { done: 1, retries: 1, failed: 0, retryMinutes: 5 });
  assert.deepEqual(s.gates, { total: 2, failed: 1 });
  assert.equal(s.wildcard, "pass");
  assert.equal(s.questionerFindings, 1);
});

test("analyze aggregates runs and scoreboard with Wilson 95% confidence intervals", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-bench-"));
  const runsDir = path.join(tmp, "runs");
  const sb = path.join(tmp, "scoreboard.jsonl");
  fs.mkdirSync(runsDir);
  fs.writeFileSync(path.join(runsDir, "a.jsonl"), [
    { at: "2026-12-01T10:00:00.000Z", type: "start", mode: "plan" },
    { at: "2026-12-01T10:10:00.000Z", type: "end", ok: true },
  ].map((x) => JSON.stringify(x)).join("\n"));
  fs.writeFileSync(sb, [
    { model: "a:m1", difficulty: "hard", ok: true, seconds: 100 },
    { model: "a:m1", difficulty: "hard", ok: false, seconds: 200 },
    { model: "a:m1", difficulty: "hard", ok: true, seconds: 150 },
  ].map((x) => JSON.stringify(x)).join("\n"));
  try {
    const r = analyze({ runsDir, scoreboardFile: sb });
    assert.equal(r.finishedRuns, 1);
    assert.equal(r.byMode.plan.passRate, 100);
    assert.equal(r.scoreboard.length, 1);
    assert.equal(r.scoreboard[0].medianSeconds, 150);
    assert.ok(r.scoreboard[0].ci95[0] < r.scoreboard[0].ci95[1]);
    const text = formatReport(r);
    assert.match(text, /MnM Benchmark \(1\/1 finished runs\)/);
    assert.match(text, /95% Wilson CI/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("errorCorrelation measures shared failures between models on the same tasks", () => {
  const corr = errorCorrelation([
    {
      id: "r1",
      events: [
        { type: "job", label: "Task A", model: "a:m1", state: "failed" },
        { type: "job", label: "Task A", model: "b:m2", state: "failed" },
        { type: "job", label: "Task B", model: "a:m1", state: "done" },
        { type: "job", label: "Task B", model: "b:m2", state: "failed" },
      ],
    },
  ]);
  assert.equal(corr.length, 1);
  assert.equal(corr[0].overlap, 2);
  assert.equal(corr[0].bothFailed, 1);
  assert.equal(corr[0].eitherFailed, 2);
  assert.equal(corr[0].sharedFailRate, 50);
});

test("summarizeRun separates cancellations from real failures and classifies stale-unfinished runs", () => {
  const cancelled = summarizeRun("c1", [
    { at: "2026-12-01T10:00:00.000Z", type: "start", mode: "build" },
    { at: "2026-12-01T10:05:00.000Z", type: "end", ok: false, plain: "Stopped before it was finished. Cancelled from the Swarm Inspector" },
  ]);
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.failureCause, "cancelled");

  const stale = summarizeRun("s1", [
    { at: "2026-12-01T10:00:00.000Z", type: "start", mode: "build" },
    { at: "2026-12-01T10:10:00.000Z", type: "gate", ok: true },
    { at: "2026-12-01T10:12:00.000Z", type: "end", ok: false, openFindings: [], unfinished: ["Part A: ### test failed"] },
  ]);
  assert.equal(stale.cancelled, false);
  assert.equal(stale.failureCause, "stale-unfinished");
});

test("calibratePrior scores candidate Bayesian prior strengths by sequential log-loss", () => {
  const rows = [
    ...Array.from({ length: 10 }, () => ({ model: "a:m1", difficulty: "hard", ok: true })),
    ...Array.from({ length: 10 }, () => ({ model: "b:m2", difficulty: "hard", ok: false })),
  ];
  const cal = calibratePrior(rows, [1, 5, 20]);
  assert.equal(cal.samples, 20);
  assert.equal(cal.bestPrior, 1);
  assert.ok(cal.results[0].logLoss < cal.results[2].logLoss);
});
