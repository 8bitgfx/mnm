import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { analyze, calibratePrior, errorCorrelation, formatReport, suggest, summarizeRun, tokensByRole } from "../mnm/bench.mjs";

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
  assert.deepEqual(s.gates, { total: 2, failed: 1, repairMinutes: 2 });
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
    assert.match(text, /^1 of 1 run worked\./);
    assert.match(text, /too few to conclude/);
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

const at = (minute) => new Date(Date.UTC(2026, 11, 1, 10, 0) + minute * 60000).toISOString();
const run = (events, mode = "build") => summarizeRun("r", [{ at: at(0), type: "start", mode }, ...events]);

test("summarizeRun doesn't count the time before a failed check twice", () => {
  const s = run([
    { type: "job", job: "1 a", state: "retrying", seconds: 120 },
    { type: "job", job: "1 a", state: "retrying", seconds: 240 },
    { type: "job", job: "1 a", state: "failed", seconds: 300 },
    { type: "job", job: "1 a", state: "done", seconds: 600 },
  ]);
  assert.equal(s.jobs.retryMinutes, 5); // all of the try that failed, and nothing of the one that passed at once
  assert.deepEqual(s.tasks, { total: 1, secondTry: 1, lost: 0 });
});

test("summarizeRun doesn't take a lost attempt at a score for a failed job", () => {
  const s = run([{ type: "job", job: "try 1.2", lane: "council", state: "failed", model: "a:m" }]);
  assert.equal(s.jobs.failed, 0);
  assert.equal(s.tasks.total, 0);
});

test("summarizeRun reads the Wildcard's result as the workflow writes it", () => {
  const said = { type: "said", who: "Wildcard", ok: true, text: { idea: "x", plain: "I will pass on the old way" } };
  const contest = (plain, text) => run([said, { type: "debate", from: "Wildcard", plain, text }]).wildcard;
  assert.equal(contest("Wildcard won: Wildcard passed every check and the safe build didn't.", "Outcome: Wildcard passed every check and the safe build didn't"), "won");
  assert.equal(contest("Wildcard tied the safe build: both passed every check.", "Outcome: Both builds passed every check"), "tie");
  assert.equal(contest("Safe build kept: no better.", "Outcome: no better"), "lost");
  const proposal = { type: "debate", from: "Wildcard", plain: "The Wildcard proposed a bold alternative: x" };
  assert.equal(run([said, proposal, { type: "debate", from: "Lead", to: "Wildcard", stance: "dispute" }], "plan").wildcard, "refused");
  assert.equal(run([{ ...said, text: { idea: "" } }]).wildcard, "pass");
});

test("summarizeRun counts waiting once, and what each step changed", () => {
  const s = run([
    { at: at(1), type: "wait", state: "waiting" },
    { at: at(2), type: "wait", state: "waiting" },
    { at: at(11), type: "wait", state: "over" },
    { at: at(11), type: "question", id: "q", state: "open" },
    { at: at(14), type: "question", id: "q", state: "answered" },
    { at: at(15), type: "said", who: "Auth manager", text: { fixes: [] } },
    { at: at(15), type: "gate", name: "build", ok: false, results: [{ name: "harsh tests", ok: false }] },
    { at: at(15), type: "said", who: "Checker", ok: true, text: { wrongTests: [], broken: ["the sum is wrong"] } },
    { at: at(16), type: "debate", from: "Questioner" },
    { at: at(16), type: "debate", from: "Questioner", push: true },
    { at: at(16), type: "debate", from: "Lead", to: "Questioner", stance: "agree", push: true },
    { at: at(16), type: "debate", from: "Lead", to: "Questioner", stance: "dispute", push: true },
    { at: at(16), type: "debate", from: "Lead", to: "Questioner", stance: "agree" },
    { at: at(17), type: "end", ok: false, unfinished: ["Part: not started"] },
  ]);
  assert.deepEqual(s.waited, { limit: 10, user: 3 });
  assert.deepEqual(s.steps.managerCheck, { ran: 1, changed: 0 });
  assert.deepEqual(s.steps.hiddenTests, { ran: 1, changed: 1 });
  assert.deepEqual(s.steps.pushes, { ran: 2, changed: 1 });
  assert.deepEqual(s.steps.questioner, { ran: 1, changed: 1 });
  assert.equal(s.failureCause, "gate-failed");
});

test("errorCorrelation keeps apart jobs of the same name in different parts", () => {
  const job = (name, model) => ({ type: "job", job: name, label: "Tests", model, state: "failed" });
  assert.deepEqual(errorCorrelation([{ id: "r", events: [job("1 t", "a:m"), job("2 t", "b:m")] }]), []);
});

test("suggest asks for enough runs before naming a setting", () => {
  const quiet = { minutes: 100, waste: { limitRuns: 0, userRuns: 0 }, tries: [], steps: { wildcard: { ran: 7, changed: 0 } } };
  assert.deepEqual(suggest(quiet), []);
  const [s] = suggest({ ...quiet, steps: { wildcard: { ran: 8, changed: 0 } } });
  assert.match(s.change, /--off wildcard/);
  assert.equal(s.n, 8);
  const many = suggest({
    minutes: 100, waste: { limitRuns: 3, limitMinutes: 40, userRuns: 3, userMinutes: 30 },
    tries: [{ model: "a:bad", difficulty: "easy", n: 6, passed: 1, lostMinutes: 50 }, { model: "a:good", difficulty: "easy", n: 20, passed: 19, lostMinutes: 1 }],
    steps: { wildcard: { ran: 9, changed: 0 } },
  });
  assert.equal(many.length, 3);
  assert.match(many[0].change, /--without bad/);
  const uneven = { ...quiet, steps: {}, tries: [{ model: "a:strong", difficulty: "hard", n: 9, passed: 3, lostMinutes: 50 }, { model: "a:small", difficulty: "easy", n: 20, passed: 19, lostMinutes: 1 }] };
  assert.deepEqual(suggest(uneven), [], "hard jobs aren't held against whoever gets them");
});

test("a second try at a job that somebody else failed doesn't count against a model", () => {
  const job = (name, model, state, difficulty) => ({ type: "job", job: name, model, state, difficulty, seconds: 60 });
  const { tries } = summarizeRun("r", [{ type: "start", at: "2026-01-01T00:00:00Z" }, job("a", "x:small", "failed", "easy"), job("a", "x:strong", "failed", "hard"), job("b", "x:small", "failed", "easy"), job("b", "x:strong", "done", "hard"), job("c", "x:strong", "done", "hard")]);
  assert.deepEqual(tries.map((t) => [t.model, t.again]), [["x:small", false], ["x:strong", true], ["x:small", false], ["x:strong", true], ["x:strong", false]]);
});

test("tokensByRole names no job or part, and is null without T3 Code's count", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-bench-"));
  fs.writeFileSync(path.join(dir, "a.jsonl"), JSON.stringify({ type: "job", label: "Secret job" }));
  try {
    const agent = (who, tokens) => ({ who, tokens, usd: 1 });
    const got = await tokensByRole(["a"], async () => ({ missing: 0, agents: [agent("Secret job", 5), agent("Billing manager", 3), agent("Odd name", 1)] }), { runsDir: dir });
    assert.deepEqual(got.roles.map((r) => r.role), ["workers", "managers", "others"]);
    assert.equal(await tokensByRole(["a"], async () => null, { runsDir: dir }), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mnm swarm bench reads the user's own runs", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-bench-home-"));
  const cli = fileURLToPath(new URL("../cli.mjs", import.meta.url));
  const bench = (...args) => execFileSync(process.execPath, [cli, "bench", ...args], { encoding: "utf8", env: { ...process.env, MNM_HOME: home, T3CODE_HOME: home }, stdio: "pipe" });
  try {
    assert.match(bench(), /^No runs to look at yet/);
    fs.mkdirSync(path.join(home, "runs"));
    const project = path.join(home, "project");
    fs.mkdirSync(project);
    execFileSync("git", ["init", "-q", project]);
    for (let i = 0; i < 6; i++) {
      fs.writeFileSync(path.join(home, "runs", `r${i}.jsonl`), [
        { at: at(0), type: "start", mode: "build", goal: "a secret goal", project: i < 2 ? project : "/elsewhere" },
        { at: at(0), type: "phase", phase: "build" },
        { at: at(5), type: "job", job: "1 a", label: "secret job", model: "a:m", state: "done", seconds: 60 },
        { at: at(10), type: "end", ok: i > 0 },
      ].map((x) => JSON.stringify(x)).join("\n"));
    }
    const text = bench();
    assert.match(text, /^5 of 6 runs worked\./);
    assert.match(text, /Where the time went/);
    assert.match(text, /What to change:/);
    const json = bench("--json");
    assert.equal(JSON.parse(json).finishedRuns, 6);
    assert.doesNotMatch(json, /secret|elsewhere|"ids"/);
    assert.equal(JSON.parse(bench("--last", "3", "--json")).totalRuns, 3);
    assert.equal(JSON.parse(bench(project, "--json")).totalRuns, 2);
    assert.throws(() => bench("--last", "none"), /--last takes/);
    assert.throws(() => bench("--jsn"), /no option --jsn/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
