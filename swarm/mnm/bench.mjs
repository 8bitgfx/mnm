// Empirical swarm benchmark & ablation analyzer over real run logs and model scoreboard data (no API calls).
import fs from "node:fs";
import path from "node:path";
import { home } from "./config.mjs";
import { jsonLines, readText } from "./files.mjs";
import { wilsonBounds } from "./router.mjs";
import { tookOf } from "./runs.mjs";

const round1 = (n) => Math.round(n * 10) / 10;
const percentile = (xs, p) => {
  if (!xs.length) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
};

/** Summarizes a single run's event array: duration, phase breakdown, job retry waste, gates, and role contributions. */
export function summarizeRun(id, events) {
  const start = events.find((e) => e?.type === "start");
  if (!start) return null;
  const end = events.findLast((e) => e?.type === "end");
  const startMs = Date.parse(start.at);
  const endMs = Date.parse(end?.at ?? events.at(-1)?.at ?? start.at);
  const minutes = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, (endMs - startMs) / 60000) : 0;
  const phases = tookOf(events, endMs);
  const jobs = events.filter((e) => e?.type === "job");
  const gates = events.filter((e) => e?.type === "gate");
  const said = events.filter((e) => e?.type === "said");
  const debate = events.filter((e) => e?.type === "debate");
  const roleCalls = {};
  for (const s of said) roleCalls[s.who] = (roleCalls[s.who] ?? 0) + 1;
  const jobDone = jobs.filter((j) => j.state === "done").length;
  const jobRetries = jobs.filter((j) => j.state === "retrying").length;
  const jobFailed = jobs.filter((j) => j.state === "failed").length;
  const retryMinutes = jobs.filter((j) => j.state === "retrying" || j.state === "failed").reduce((s, j) => s + (Number(j.seconds) || 0) / 60, 0);
  const wildDebate = debate.find((d) => d.from === "Wildcard");
  const wildSaid = said.find((s) => s.who === "Wildcard");
  const wildOutcome = !wildSaid ? "skipped"
    : wildDebate && /Wildcard won/i.test(wildDebate.text) ? "won"
      : wildDebate && /tied|passed every check/i.test(wildDebate.text) ? "tie"
        : wildDebate ? "lost"
          : /\b(pass|passed|passing)\b/i.test(String(wildSaid.plain ?? "")) ? "pass" : "other";
  const questionerFindings = debate.filter((d) => d.from === "Questioner").length;
  const endSummary = String(end?.summary ?? end?.plain ?? "");
  const cancelled = Boolean(end && !end.ok && (end.outcome === "cancelled" || /\b(cancelled|stopped from the command line|stopped before it was finished\.\s*(?:cancelled|stopped))/i.test(`${end.plain ?? ""} ${endSummary}`)));
  const lastGate = gates.at(-1);
  const failureCause = !end || end.ok ? null
    : cancelled ? "cancelled"
      : /no plan:/i.test(endSummary) ? "empty-plan"
        : lastGate?.ok && !(end.openFindings?.length) && (end.unfinished?.length ?? 0) > 0 ? "stale-unfinished"
          : lastGate?.ok && (end.openFindings?.length ?? 0) > 0 ? "open-review"
            : lastGate && !lastGate.ok ? "gate-failed" : "other";
  return {
    id,
    mode: start.mode ?? "build",
    ok: end ? Boolean(end.ok) : null,
    cancelled,
    failureCause,
    finished: Boolean(end),
    size: events.find((e) => e?.type === "phase" && e.size)?.size ?? "unknown",
    minutes: round1(minutes),
    phases,
    jobs: { done: jobDone, retries: jobRetries, failed: jobFailed, retryMinutes: round1(retryMinutes) },
    gates: { total: gates.length, failed: gates.filter((g) => !g.ok).length },
    said: said.length,
    roleCalls,
    wildcard: wildOutcome,
    questionerFindings,
  };
}

/**
 * Calibrates the Bayesian prior strength (`PRIOR_JOBS`) against historical scoreboard outcomes using sequential log-loss.
 * Returns `{ bestPrior, results: [{ prior, logLoss, brier }] }`.
 */
export function calibratePrior(rows, candidates = [1, 2, 3, 5, 8, 12, 16, 20]) {
  const valid = (Array.isArray(rows) ? rows : []).filter((r) => r?.model && r?.difficulty && typeof r.ok === "boolean");
  const clampP = (p) => Math.min(0.999, Math.max(0.001, p));
  const results = candidates.map((prior) => {
    const counts = new Map();
    let ll = 0, brier = 0, n = 0;
    for (const r of valid) {
      const key = `${r.model}|${r.difficulty}`;
      const st = counts.get(key) ?? { passed: 0, n: 0 };
      const p = clampP((0.5 * prior + st.passed) / (prior + st.n));
      const y = r.ok ? 1 : 0;
      ll += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
      brier += (p - y) ** 2;
      n++;
      st.n++;
      if (r.ok) st.passed++;
      counts.set(key, st);
    }
    return { prior, logLoss: n ? round1((ll / n) * 1000) / 1000 : null, brier: n ? round1((brier / n) * 1000) / 1000 : null };
  });
  const best = results.filter((r) => r.logLoss !== null).sort((a, b) => a.logLoss - b.logLoss)[0] ?? null;
  return { samples: valid.length, bestPrior: best?.prior ?? null, results };
}

/** Reads every run log in `dir` and returns aggregate metrics plus per-model difficulty-adjusted Wilson confidence bounds. */
export function analyze({ runsDir = path.join(home(), "runs"), scoreboardFile = path.join(home(), "scoreboard.jsonl"), limit = 100 } = {}) {
  const runs = [];
  if (fs.existsSync(runsDir)) {
    const files = fs.readdirSync(runsDir)
      .filter((f) => f.endsWith(".jsonl"))
      .map((f) => ({ name: f, at: fs.statSync(path.join(runsDir, f)).mtimeMs }))
      .sort((a, b) => b.at - a.at)
      .slice(0, limit);
    for (const f of files) {
      const s = summarizeRun(f.name.replace(/\.jsonl$/, ""), jsonLines(readText(path.join(runsDir, f.name))));
      if (s) runs.push(s);
    }
  }
  const done = runs.filter((r) => r.finished);
  const byMode = {};
  for (const mode of ["plan", "build"]) {
    const group = done.filter((r) => r.mode === mode);
    if (!group.length) continue;
    const mins = group.map((r) => r.minutes);
    const phaseTotals = {};
    for (const r of group) for (const [k, v] of Object.entries(r.phases)) (phaseTotals[k] ??= []).push(v);
    const phaseMedian = Object.fromEntries(Object.entries(phaseTotals).map(([k, xs]) => [k, round1(percentile(xs, 0.5))]));
    const totalJobs = group.reduce((s, r) => s + r.jobs.done + r.jobs.failed, 0);
    const totalRetries = group.reduce((s, r) => s + r.jobs.retries, 0);
    const retryMinutes = round1(group.reduce((s, r) => s + r.jobs.retryMinutes, 0));
    const wildcard = {};
    for (const r of group) wildcard[r.wildcard] = (wildcard[r.wildcard] ?? 0) + 1;
    const cancelled = group.filter((r) => r.cancelled).length;
    const completed = group.filter((r) => !r.cancelled);
    const failures = {};
    for (const r of group) if (r.failureCause) failures[r.failureCause] = (failures[r.failureCause] ?? 0) + 1;
    byMode[mode] = {
      runs: group.length,
      completedRuns: completed.length,
      cancelled,
      passed: completed.filter((r) => r.ok).length,
      passRate: completed.length ? round1((100 * completed.filter((r) => r.ok).length) / completed.length) : 0,
      medianMinutes: round1(percentile(mins, 0.5)),
      p90Minutes: round1(percentile(mins, 0.9)),
      phaseMedian,
      totalJobs,
      totalRetries,
      retryMinutes,
      gatesFailed: group.reduce((s, r) => s + r.gates.failed, 0),
      gatesTotal: group.reduce((s, r) => s + r.gates.total, 0),
      wildcard,
      failures,
      questionerFindings: group.reduce((s, r) => s + r.questionerFindings, 0),
    };
  }
  const models = {};
  for (const row of jsonLines(readText(scoreboardFile))) {
    if (!row?.model || !row?.difficulty) continue;
    const key = `${row.model}|${row.difficulty}`;
    const entry = (models[key] ??= { model: row.model, difficulty: row.difficulty, n: 0, passed: 0, seconds: [] });
    entry.n++;
    if (row.ok) entry.passed++;
    if (Number(row.seconds) > 0) entry.seconds.push(Number(row.seconds));
  }
  const scoreboard = Object.values(models).map((m) => {
    const ci = wilsonBounds(m.passed, m.n, 1.96);
    return {
      model: m.model,
      difficulty: m.difficulty,
      passed: m.passed,
      n: m.n,
      rate: round1((100 * m.passed) / m.n),
      ci95: [round1(ci.low * 100), round1(ci.high * 100)],
      medianSeconds: Math.round(percentile(m.seconds, 0.5)),
    };
  }).sort((a, b) => b.n - a.n || b.rate - a.rate);
  return { totalRuns: runs.length, finishedRuns: done.length, byMode, scoreboard };
}

/**
 * Computes empirical pairwise error correlation across models that attempted the same task (`runId + label`).
 * High `sharedFailRate` means two models fail on the same tasks even across different families.
 */
export function errorCorrelation(runEventsList) {
  const byTask = new Map();
  for (const { id, events } of runEventsList ?? []) {
    for (const e of events ?? []) {
      if (e?.type !== "job" || !e.model || (e.state !== "done" && e.state !== "failed")) continue;
      const taskKey = `${id}:${e.label || e.job}`;
      const outcomes = byTask.get(taskKey) ?? new Map();
      outcomes.set(e.model, e.state === "done");
      byTask.set(taskKey, outcomes);
    }
  }
  const pairs = new Map();
  for (const outcomes of byTask.values()) {
    const entries = [...outcomes.entries()].sort(([a], [b]) => a.localeCompare(b));
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const [a, okA] = entries[i], [b, okB] = entries[j];
        const k = `${a}|||${b}`;
        const p = pairs.get(k) ?? { a, b, overlap: 0, bothFailed: 0, eitherFailed: 0 };
        p.overlap++;
        if (!okA && !okB) p.bothFailed++;
        if (!okA || !okB) p.eitherFailed++;
        pairs.set(k, p);
      }
    }
  }
  return [...pairs.values()].map((p) => ({
    a: p.a,
    b: p.b,
    overlap: p.overlap,
    bothFailed: p.bothFailed,
    eitherFailed: p.eitherFailed,
    sharedFailRate: p.eitherFailed > 0 ? round1((100 * p.bothFailed) / p.eitherFailed) : 0,
  })).sort((a, b) => b.overlap - a.overlap || b.sharedFailRate - a.sharedFailRate);
}

/** Human-readable report for terminal output. */
export function formatReport(report) {
  const lines = [`MnM Benchmark (${report.finishedRuns}/${report.totalRuns} finished runs)`];
  for (const [mode, m] of Object.entries(report.byMode)) {
    lines.push(
      `\n[${mode}] ${m.passed}/${m.completedRuns} passed (${m.passRate}%, ${m.cancelled} cancelled), median ${m.medianMinutes}m, p90 ${m.p90Minutes}m`,
      `  phases (median min): ${Object.entries(m.phaseMedian).map(([k, v]) => `${k}=${v}`).join(", ") || "none"}`,
      `  jobs: ${m.totalJobs} finished, ${m.totalRetries} retries (${m.retryMinutes}m in retries/failures)`,
      `  gates: ${m.gatesFailed}/${m.gatesTotal} failed`,
      `  causes: ${Object.entries(m.failures).map(([k, v]) => `${k}=${v}`).join(", ") || "none"}`,
      `  wildcard: ${Object.entries(m.wildcard).map(([k, v]) => `${k}=${v}`).join(", ")}`,
      `  questioner findings: ${m.questionerFindings}`,
    );
  }
  if (report.scoreboard.length) {
    lines.push("\n[scoreboard] (95% Wilson CI)");
    for (const s of report.scoreboard) {
      lines.push(`  ${`${s.model}|${s.difficulty}`.padEnd(48)} ${s.passed}/${s.n} (${s.rate}%, CI ${s.ci95[0]}-${s.ci95[1]}%) median=${s.medianSeconds}s`);
    }
  }
  return lines.join("\n");
}
