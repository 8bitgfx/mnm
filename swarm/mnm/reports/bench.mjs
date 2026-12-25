// `mnm swarm bench`: what the user's own run logs say worked, took the time and was wasted, and what to change. No AI, no network.
// Nothing it returns holds a goal, code or folder: only counts, times and model names.
import fs from "node:fs";
import path from "node:path";
import { home, MNM } from "../basics/config.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { wilsonBounds } from "../models/router.mjs";
import { asleep, tookOf } from "../run/runs.mjs";
import { hasIdea } from "../agents/wildcard.mjs";

/** Whom the Questioner talks with when repairs go in circles. It was the Checker until the Judge had a job of its own. */
const CIRCLES = new Set(["Judge", "Checker"]);

export const FEW = 5; // finished runs, under which nothing is concluded
const SEEN = 8; // times a step must have run before it is called rarely useful
const RARELY = 0.1;
const DIFFER = 6; // cases in which a step disagreed with every other check, under which nothing is concluded: even all 6 one way is luck in 3 of 100

const round1 = (n) => Math.round(n * 10) / 10;
const sum = (xs) => xs.reduce((a, x) => a + x, 0);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b), mid = Math.floor(s.length / 2);
  return !s.length ? 0 : s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
/** Nearest rank: the smallest value that `p` of them don't go over. */
const percentile = (xs, p) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(xs.length * p) - 1)] ?? 0;
/** Attempts at a score are a contest: "failed" there only means another one won. */
const attempt = (e) => e.lane === "council" && /^try /.test(e.job ?? "");
const isBuildCheck = (g) => !String(g.name ?? "").startsWith("claims ");

/**
 * Each try at a job ends "done" or "failed", and its `seconds` count from the start of that try, "retrying" ones too.
 * So the time lost to a failed check is what came after the first one, and all of a try that failed.
 */
function jobsOf(events) {
  const open = new Map(), jobs = new Map(), tries = [];
  let retries = 0, fixing = 0, nothing = 0;
  for (const e of events) {
    if (e?.type !== "job" || attempt(e)) continue;
    const key = e.job ?? e.label, seconds = Number(e.seconds) || 0;
    if (e.state === "retrying") { retries++; if (!open.has(key)) open.set(key, seconds); }
    if (e.state !== "done" && e.state !== "failed") continue;
    const first = open.get(key);
    open.delete(key);
    if (e.state === "failed") nothing += seconds;
    else if (first !== undefined) fixing += Math.max(0, seconds - first);
    const job = jobs.get(key) ?? { failed: 0, ok: false };
    job.ok = e.state === "done";
    if (!job.ok) job.failed++;
    jobs.set(key, job);
    // Who takes over after a failure gets the jobs that somebody else couldn't do, so that says little about who is better.
    tries.push({ model: e.model, ok: job.ok, minutes: seconds / 60, difficulty: e.difficulty ?? "medium", again: job.failed > (job.ok ? 0 : 1) });
  }
  const all = [...jobs.values()], failed = tries.filter((t) => !t.ok).length;
  return {
    counts: { done: tries.length - failed, retries, failed, retryMinutes: round1((fixing + nothing) / 60) },
    tasks: { total: all.length, secondTry: all.filter((j) => j.failed).length, lost: all.filter((j) => !j.ok).length },
    tries,
  };
}

/** Minutes during which `pairs` of [from, to] were open, counted once where they overlap. */
function covered(pairs) {
  let total = 0, upTo = -Infinity;
  for (const [from, to] of pairs.sort((a, b) => a[0] - b[0])) {
    if (to > upTo) total += to - Math.max(from, upTo);
    upTo = Math.max(upTo, to);
  }
  return round1(total / 60000);
}

/** Minutes somebody waited for a provider's limit, or for the user's answer. */
function waited(events, endMs) {
  const limit = [], user = new Map(), answered = [];
  let since = null;
  for (const e of events) {
    const at = Date.parse(e?.at);
    if (e?.type === "wait" && e.state === "waiting") since ??= at;
    else if (e?.type === "wait" && since !== null) { limit.push([since, at]); since = null; }
    if (e?.type !== "question") continue;
    if (e.state === "open") user.set(e.id, at);
    else if (user.has(e.id)) { answered.push([user.get(e.id), at]); user.delete(e.id); }
  }
  if (since !== null) limit.push([since, endMs]);
  return { limit: covered(limit), user: covered([...answered, ...[...user.values()].map((from) => [from, endMs])]) };
}

/** Without what a replay wrote down again. The same words from the same mouth to the same ear are one event. */
function onceEach(events) {
  const seen = new Set();
  return events.filter((e) => {
    if (!["said", "debate"].includes(e?.type) || !e.text) return true;
    const { at, thread, ...rest } = e, key = JSON.stringify(rest);
    return !seen.has(key) && seen.add(key);
  });
}

const fine = (r) => r.ok || r.known;
/**
 * What the hidden tests brought. A case goes from the first check in which they failed to the one in which they pass again, because a mistake that takes
 * three repairs is one mistake. `caught`: whoever ruled blamed the work. `alone`: and nothing else failed in that check. `wrong`: nothing else failed, and only the tests were to blame.
 */
function hiddenCases(events) {
  const cases = [];
  let now = null, only = false, ruled = true;
  for (const e of events) {
    if (e?.type === "gate" && isBuildCheck(e)) {
      const own = (e.results ?? []).filter((r) => r.name === "harsh tests");
      if (!own.length) continue;
      if (own.every(fine)) { now = null; continue; }
      if (!now) cases.push(now = { caught: false, alone: false, blamed: false });
      only = e.results.every((r) => r.name === "harsh tests" || fine(r));
      ruled = false;
    } else if (now && !ruled && e?.type === "said" && Array.isArray(e.text?.wrongTests)) {
      ruled = true;
      if (e.text.broken?.length) { now.caught = true; now.alone ||= only; }
      else if (e.text.wrongTests.length && only) now.blamed = true;
    }
  }
  return { caught: cases.filter((c) => c.caught).length, alone: cases.filter((c) => c.alone).length, wrong: cases.filter((c) => c.blamed && !c.caught).length };
}

/**
 * What the review brought: repairs of its findings that were merged. `alone`: every check was green when the repair began, so nothing else had seen it.
 * `wrong`: whoever had to repair it found nothing to change. A later round repairs the same findings, so the best round counts and not their sum.
 */
function reviewCases(events) {
  const jobs = new Map();
  let green = false;
  for (const e of events) {
    if (e?.type === "gate" && isBuildCheck(e)) green = !!e.ok;
    if (e?.type !== "job" || !(/^fix review/.test(e.job ?? "") || e.label?.startsWith("Fix review findings"))) continue;
    const name = e.job ?? e.label, j = jobs.get(name) ?? { round: Number(/^fix review (\d+)(?!\d| of)/.exec(name)?.[1] ?? 1), green };
    if (e.state === "done" || e.state === "failed") Object.assign(j, { idle: /^Nothing to change:/.test(e.text ?? ""), ok: e.state === "done" });
    jobs.set(name, j);
  }
  const all = [...jobs.values()], best = (f) => Math.max(0, ...[...new Set(all.map((j) => j.round))].map((n) => all.filter((j) => j.round === n && j.ok && !j.idle && f(j)).length));
  return { caught: best(() => true), alone: best((j) => j.green), wrong: all.filter((j) => j.round === 1 && j.green && j.ok && j.idle).length };
}

/** Minutes of the hidden tests: writing them (from "thinking" to the last word before the next step) and running them. Null when the log has neither. */
function hiddenMinutes(events) {
  const from = events.findIndex((e) => e?.type === "thinking" && e.step === "breaker"), who = events[from]?.who;
  const after = from < 0 ? [] : events.slice(from + 1), next = after.findIndex((e) => e?.type === "thinking" && e.who === who && !/^breaker/.test(e.step ?? ""));
  const last = (next < 0 ? after : after.slice(0, next)).findLast((e) => e?.type === "said" && e.who === who && typeof e.text === "string");
  const wrote = last ? (Date.parse(last.at) - Date.parse(events[from].at)) / 60000 || 0 : 0;
  const ran = sum(events.filter((e) => e?.type === "gate").flatMap((g) => (g.results ?? []).filter((r) => r.name === "harsh tests" && !r.reused).map((r) => Number(r.seconds) || 0))) / 60;
  return wrote + ran > 0 ? round1(wrote + ran) : null;
}

/**
 * What became of the jobs in which code spoke up ("pulse"), by the kind of pulse: how often it fired, and how the jobs it was about ended after it.
 * A pulse names the step, such as "1-core add 0", which is the job and its try. A step that is no job is over when that agent says something.
 */
function pulsesOf(events) {
  const names = [...new Set(events.filter((e) => e?.type === "job" && e.job).map((e) => e.job))].sort((a, b) => b.length - a.length), out = {}, seen = new Set(), fates = new Map();
  events.forEach((e, i) => {
    const key = JSON.stringify([e?.kind, e?.minute, e?.who, e?.step]);
    if (e?.type !== "pulse" || seen.has(key)) return;
    seen.add(key);
    const step = String(e.step ?? ""), job = names.find((n) => step === n || step.startsWith(`${n} `)), later = events.slice(i + 1);
    const end = job ? later.findLast((x) => x?.type === "job" && x.job === job && ["done", "failed"].includes(x.state)) : later.find((x) => x?.type === "said" && x.who === e.who);
    const kind = /^[\w -]{1,40}$/.test(e.kind ?? "") ? e.kind : "other", fate = !end ? "open" : (job ? end.state === "done" : end.ok !== false) ? "done" : "failed";
    (out[kind] ??= { fired: 0, done: 0, failed: 0, open: 0 }).fired++;
    fates.set(JSON.stringify([kind, job ?? step, job ? "" : e.who]), [kind, fate]);
  });
  for (const [kind, fate] of fates.values()) out[kind][fate]++;
  return out;
}

/**
 * How often each extra step ran in this run, and how often it changed something. For what the Lead rules on, that is only his yes. Where the log has proof:
 * `caught`, `alone` and `wrong` (hiddenCases, reviewCases), and the `minutes` it took.
 */
function stepsOf(log, mode) {
  const out = {}, events = onceEach(log);
  const add = (name, ran, changed, more) => { if (ran) out[name] = { ran, changed, ...more }; };
  const of = (type) => events.filter((e) => e?.type === type);
  const all = of("debate").filter((d) => d.from === "Lead"), rulings = all.filter((d) => !d.push), kept = (who) => rulings.filter((d) => d.to === who && d.stance !== "dispute").length;
  const points = of("debate").filter((d) => d.from === "Questioner" && !CIRCLES.has(d.to) && !d.push).length;
  add("questioner", points, Math.min(points, kept("Questioner")));
  const pushed = all.filter((d) => d.push);
  add("pushes", pushed.length, pushed.filter((d) => d.stance !== "dispute").length);
  const wild = wildcardOf(events);
  add("wildcard", ["won", "tie", "lost", "pass", "failed", "taken", "refused"].includes(wild) ? 1 : 0, ["won", "taken"].includes(wild) ? 1 : 0);
  // Coming back later, with what the team had learned: how often it was asked, and how often it had something new that was shown to work.
  add("wildcardBack", Math.max(0, of("said").filter((e) => e.who === "Wildcard").length - 1), of("debate").filter((d) => d.from === "Wildcard" && d.later).length);
  if (mode !== "build") return out;
  const checks = of("said").filter((e) => Array.isArray(e.text?.fixes));
  add("managerCheck", checks.length, checks.filter((e) => e.text.fixes.length).length);
  // A hidden test that fails proves nothing yet: most were wrong themselves. It caught something when whoever ruled on it blamed the work.
  const hidden = hiddenCases(events), found = reviewCases(events), took = hiddenMinutes(events), read = tookOf(events, Date.parse(events.at(-1)?.at)).review;
  add("hiddenTests", of("gate").some((g) => (g.results ?? []).some((r) => r.name === "harsh tests")) ? 1 : 0, hidden.caught ? 1 : 0, { ...hidden, ...(took !== null && { minutes: took }) });
  // How often the Questioner came back because repairs went in circles, and whether the checks passed after that.
  const back = events.findIndex((e) => e?.type === "debate" && e.from === "Questioner" && CIRCLES.has(e.to));
  add("rethink", back >= 0 ? 1 : 0, back >= 0 && events.slice(back).some((e) => e?.type === "gate" && e.ok) ? 1 : 0);
  add("review", of("phase").some((e) => e.phase === "review") ? 1 : 0, found.caught ? 1 : 0, { ...found, ...(read && { minutes: read }) });
  return out;
}

/**
 * What became of the bold alternative: a proposal that the Lead takes or refuses (taken, refused). Builds before 0.3.16 made
 * two results and compared them (won, tie, lost). Now lost means that a helper's test proved the idea wrong.
 */
function wildcardOf(events) {
  const said = events.find((e) => e?.type === "said" && e.who === "Wildcard");
  if (!said) return "skipped";
  const point = events.findLast((e) => e?.type === "debate" && e.from === "Wildcard" && !e.later);
  if (point) {
    const contest = /^(Wildcard won|Wildcard tied|Safe build kept)/.exec(point.plain ?? "")?.[1];
    if (contest) return { "Wildcard won": "won", "Wildcard tied": "tie", "Safe build kept": "lost" }[contest];
    const ruling = events.find((e) => e?.type === "debate" && e.from === "Lead" && e.to === "Wildcard");
    return ruling ? (ruling.stance === "dispute" ? "refused" : "taken") : "other";
  }
  if (said.ok === false) return "failed";
  if (events.some((e) => e?.type === "debate" && e.from === "Helper" && e.to === "Wildcard")) return "lost";
  return hasIdea(said.text) ? "other" : "pass";
}

/** One run's event log in numbers, or null when it never started. */
export function summarizeRun(id, events) {
  const start = events.find((e) => e?.type === "start");
  if (!start) return null;
  const end = events.findLast((e) => e?.type === "end");
  const startMs = Date.parse(start.at), endMs = Date.parse(end?.at ?? events.at(-1)?.at ?? start.at);
  const napped = asleep(events).reduce((n, [a, b]) => n + b - a, 0);
  const minutes = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, (endMs - startMs - napped) / 60000) : 0;
  const mode = start.mode ?? "build";
  const gates = events.filter((e) => e?.type === "gate");
  const { counts, tasks, tries } = jobsOf(events);
  const checks = gates.filter(isBuildCheck);
  const repairMinutes = sum(checks.map((g, i) => (!g.ok && checks[i + 1] ? (Date.parse(checks[i + 1].at) - Date.parse(g.at)) / 60000 || 0 : 0)));
  const endSummary = String(end?.summary ?? end?.plain ?? "");
  const cancelled = Boolean(end && !end.ok && (end.outcome === "cancelled" || /\b(cancelled|stopped from the command line|stopped before it was finished\.\s*(?:cancelled|stopped))/i.test(`${end.plain ?? ""} ${endSummary}`)));
  const lastGate = gates.at(-1), left = end?.unfinished ?? [], open = end?.openFindings?.length ?? 0;
  const failureCause = !end || end.ok ? null
    : cancelled ? "cancelled"
      : /no plan:/i.test(endSummary) ? "empty-plan"
        : end.outcome && end.outcome !== "completed" ? "crashed"
          : lastGate && !lastGate.ok ? "gate-failed"
            : open ? "open-review"
              // Older versions left a part "unfinished" after a later repair had already made its checks pass.
              : lastGate && left.length ? (left.every((u) => /### (test|lint|types|build|harsh tests) failed\b/.test(u)) ? "stale-unfinished" : "unfinished")
                : "other";
  return {
    id, mode,
    ok: end ? Boolean(end.ok) : null,
    cancelled, failureCause,
    finished: Boolean(end),
    size: events.find((e) => e?.type === "phase" && e.size)?.size ?? "unknown",
    minutes: round1(minutes),
    phases: tookOf(events, endMs),
    jobs: counts, tasks, tries,
    gates: { total: gates.length, failed: gates.filter((g) => !g.ok).length, repairMinutes: round1(repairMinutes) },
    waited: waited(events, endMs),
    steps: stepsOf(events, mode),
    pulses: pulsesOf(events),
    wildcard: wildcardOf(events),
    questionerFindings: events.filter((e) => e?.type === "debate" && e.from === "Questioner").length,
  };
}

/** The newest `limit` runs that started, of one project when `project` is its folder. */
function readRuns(runsDir, limit, project) {
  if (!fs.existsSync(runsDir)) return [];
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const want = project && real(project), runs = [];
  const files = fs.readdirSync(runsDir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => ({ name: f, at: fs.statSync(path.join(runsDir, f)).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  for (const f of files) {
    if (runs.length >= limit) break;
    const events = jsonLines(readText(path.join(runsDir, f.name))), start = events.find((e) => e?.type === "start");
    if (!start || (want && (!start.project || real(start.project) !== want))) continue;
    runs.push(summarizeRun(f.name.replace(/\.jsonl$/, ""), events));
  }
  return runs;
}

function ofMode(group) {
  const completed = group.filter((r) => !r.cancelled), passed = completed.filter((r) => r.ok).length;
  const phases = {}, failures = {}, wildcard = {};
  for (const r of group) {
    for (const [k, v] of Object.entries(r.phases)) (phases[k] ??= []).push(v);
    if (r.failureCause) failures[r.failureCause] = (failures[r.failureCause] ?? 0) + 1;
    wildcard[r.wildcard] = (wildcard[r.wildcard] ?? 0) + 1;
  }
  const total = (f) => round1(sum(group.map(f)));
  return {
    runs: group.length,
    completedRuns: completed.length,
    cancelled: group.length - completed.length,
    passed,
    passRate: completed.length ? round1((100 * passed) / completed.length) : 0,
    medianMinutes: round1(median(group.map((r) => r.minutes))),
    p90Minutes: round1(percentile(group.map((r) => r.minutes), 0.9)),
    phaseMedian: Object.fromEntries(Object.entries(phases).map(([k, xs]) => [k, round1(median(xs))])),
    totalJobs: total((r) => r.jobs.done + r.jobs.failed),
    totalRetries: total((r) => r.jobs.retries),
    retryMinutes: total((r) => r.jobs.retryMinutes),
    gatesFailed: total((r) => r.gates.failed),
    gatesTotal: total((r) => r.gates.total),
    wildcard,
    failures,
    questionerFindings: total((r) => r.questionerFindings),
  };
}

/** What all the finished runs spent their time on, and what of it was for nothing. Minutes of side by side work overlap. */
function totals(done) {
  const phases = {}, steps = {}, models = {}, pulses = {};
  /** Adds each number up under its own name. */
  const count = (into, name, more) => { const s = (into[name] ??= {}); for (const [k, n] of Object.entries(more)) s[k] = round1((s[k] ?? 0) + n); };
  for (const r of done) {
    for (const [k, v] of Object.entries(r.phases)) phases[k] = round1((phases[k] ?? 0) + v);
    for (const [k, v] of Object.entries(r.steps)) count(steps, k, v);
    for (const [k, v] of Object.entries(r.pulses)) count(pulses, k, v);
    for (const t of r.tries) {
      if (!t.model) continue;
      if (t.again) continue;
      const m = (models[`${t.model}|${t.difficulty}`] ??= { model: t.model, difficulty: t.difficulty, n: 0, passed: 0, lostMinutes: 0 });
      m.n++;
      if (t.ok) m.passed++;
      else m.lostMinutes = round1(m.lostMinutes + t.minutes);
    }
  }
  const total = (f) => round1(sum(done.map(f)));
  return {
    minutes: total((r) => r.minutes),
    phases,
    waste: {
      tasks: total((r) => r.tasks.total), secondTry: total((r) => r.tasks.secondTry), lost: total((r) => r.tasks.lost),
      checksSentBack: total((r) => r.jobs.retries), retryMinutes: total((r) => r.jobs.retryMinutes),
      failedChecks: total((r) => r.gates.failed), repairMinutes: total((r) => r.gates.repairMinutes),
      limitMinutes: total((r) => r.waited.limit), limitRuns: done.filter((r) => r.waited.limit >= 1).length,
      userMinutes: total((r) => r.waited.user), userRuns: done.filter((r) => r.waited.user >= 1).length,
    },
    steps, pulses,
    tries: Object.values(models),
  };
}

/** At most 3 changes, each to a real setting or flag, each only when enough runs show it. Biggest loss of time first. */
export function suggest({ minutes, waste, steps, tries }) {
  const out = [], add = (change, because, n, lost = 0) => out.push({ change, because, n, lost });
  const share = (m) => Math.round((100 * m) / minutes);
  if (waste.limitRuns >= 2 && waste.limitMinutes >= minutes * 0.15) {
    add("Switch on another provider under Settings > AIs, so that work goes on when one is at its limit.", `AIs waited for a limit ${share(waste.limitMinutes)}% of the time`, waste.limitRuns, waste.limitMinutes);
  }
  if (waste.userRuns >= 2 && waste.userMinutes >= minutes * 0.15) {
    add("Start jobs you won't watch with --user-away, so nothing waits for an answer.", `runs waited for your answer ${share(waste.userMinutes)}% of the time`, waste.userRuns, waste.userMinutes);
  }
  const named = new Set();
  for (const t of tries) {
    const same = tries.filter((x) => x !== t && x.difficulty === t.difficulty); // whoever gets the hard jobs fails more often
    const rest = sum(same.map((x) => x.n)), others = rest ? sum(same.map((x) => x.passed)) / rest : 0;
    if (!named.has(t.model) && t.n >= 5 && rest >= 5 && wilsonBounds(t.passed, t.n).high < others) {
      named.add(t.model);
      add(`Leave ${t.model.slice(t.model.indexOf(":") + 1)} out: --without ${t.model.slice(t.model.indexOf(":") + 1)}, or switch it off under Settings > AIs.`, `it passed ${t.passed} of ${t.n} first tries at ${t.difficulty} jobs, the other models ${Math.round(100 * others)}%`, t.n, t.lostMinutes);
    }
  }
  const rarely = (name) => steps[name]?.ran >= SEEN && steps[name].changed / steps[name].ran < RARELY;
  if (rarely("wildcard")) add("Turn the Wildcard off: --off wildcard, or \"wildcard\": false in swarm.json.", `its idea was used ${steps.wildcard.changed} of ${steps.wildcard.ran} times`, steps.wildcard.ran);
  return out.sort((a, b) => b.lost - a.lost).slice(0, 3).map(({ lost, ...x }) => x);
}

/**
 * Reads the newest run logs. `ids` are the runs behind the numbers, for counting their tokens: they are not part of the report.
 * The record of which models passed (`scoreboard`) doesn't say for which project, so one project has none.
 */
export function analyze({ runsDir = path.join(home(), "runs"), scoreboardFile = path.join(home(), "scoreboard.jsonl"), limit = 100, project } = {}) {
  const runs = readRuns(runsDir, limit, project), done = runs.filter((r) => r.finished), counted = done.filter((r) => !r.cancelled);
  const byMode = {};
  for (const mode of ["plan", "build"]) {
    const group = done.filter((r) => r.mode === mode);
    if (group.length) byMode[mode] = ofMode(group);
  }
  const models = {};
  for (const row of project ? [] : jsonLines(readText(scoreboardFile))) {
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
      medianSeconds: Math.round(median(m.seconds)),
    };
  }).sort((a, b) => b.n - a.n || b.rate - a.rate);
  const all = totals(done), few = counted.length < FEW;
  const { tries, ...rest } = all;
  return {
    totalRuns: runs.length, finishedRuns: done.length, worked: counted.filter((r) => r.ok).length, counted: counted.length, few,
    ...rest, suggestions: few ? [] : suggest(all), byMode, scoreboard,
    ids: done.map((r) => r.id),
  };
}

/** Who a name in T3 Code stands for, without any of the user's own words: job titles and part names are left out. */
function roleOf(who, labels) {
  if (labels.has(who) || /^Attempt /.test(who)) return "workers";
  if (/ manager$/.test(who)) return "managers";
  const known = ["Lead", "Questioner", "Checker", "Wildcard", "Reviewer", "Referee", "Judge", "Scout", "Dispatcher", "Librarian", "Explainer", "Harsh test writer", "Helper"];
  return known.find((k) => who === k || who.startsWith(`${k} `)) ?? "others";
}

/** Tokens by role over `ids`, from `spend` (spend.mjs). Null when T3 Code has no count for any of them. */
export async function tokensByRole(ids, spend, { runsDir = path.join(home(), "runs") } = {}) {
  const by = new Map();
  let runs = 0, missing = 0;
  for (const id of ids) {
    const s = await spend(id);
    if (!s?.agents.length) continue;
    runs++;
    missing += s.missing;
    const labels = new Set(jsonLines(readText(path.join(runsDir, `${id}.jsonl`))).filter((e) => e.type === "job").map((e) => e.label));
    for (const a of s.agents) {
      const role = roleOf(a.who, labels), r = by.get(role) ?? { role, tokens: 0, usd: 0, priced: true };
      r.tokens += a.tokens;
      r.usd += a.usd ?? 0;
      if (a.usd === null) r.priced = false;
      by.set(role, r);
    }
  }
  return runs ? { runs, missing, roles: [...by.values()].sort((a, b) => b.tokens - a.tokens) } : null;
}

const STEPS = {
  questioner: ["Questioner", "points accepted", "yes"], pushes: ["Questions that push", "answers accepted", "yes"], wildcard: ["Wildcard", "ideas accepted", "yes"], wildcardBack: ["Wildcard, coming back", "new ideas shown to work"], managerCheck: ["Managers' check", "checks asked for a fix"], rethink: ["Questioner, back when repairs went in circles", "times the checks passed after it"],
  hiddenTests: ["Hidden tests", "runs where they caught a real mistake"], review: ["Final review", "runs where a finding led to a merged repair"],
};
/** One step in plain words. Accepted is what the Lead said yes to, which is no proof. Caught alone is: the numbers say so, or that there are too few of them. */
function stepLine(k, s) {
  const [name, what, yes] = STEPS[k], line = `- ${name}: ${s.changed} of ${s.ran} ${what}`;
  if (yes) return `${line}. The Lead said yes to them, which is no proof that they helped.`;
  if (s.alone === undefined) return `${line}.`;
  const differ = s.alone + s.wrong, { low, high } = wilsonBounds(s.alone, differ, 1.96);
  const cost = !s.minutes ? "" : s.caught ? ` ${mins(s.minutes / s.caught)} for each of the ${many(s.caught, "real catch", "real catches")}.` : ` ${mins(s.minutes)} for no real catch.`;
  return `${line}. Alone, with every other check green, it was right ${many(s.alone, "time")} and wrong ${many(s.wrong, "time")}.${cost} ${
    differ < DIFFER ? `Only ${many(differ, "case")} in which it differed from the other checks: too few to conclude anything (${DIFFER} needed).`
      : low > 0.5 ? "When it alone objects, it is mostly right." : high < 0.5 ? "When it alone objects, it is mostly wrong." : "When it alone objects, it can go either way."}`;
}
const mins = (m) => (m >= 120 ? `${round1(m / 60)} hours` : `${Math.round(m)} minutes`);
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const short = (n) => (n < 1000 ? String(n) : n < 999500 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`);

/** The report in plain words: the answer first, then the detail. `tokens`: what tokensByRole found. */
export function formatReport(report, tokens = null) {
  if (!report.totalRuns) return `No runs to look at yet. Start one with: ${MNM} build "<goal>" or ${MNM} ask "<question>".`;
  const { waste, byMode } = report, stopped = report.finishedRuns - report.counted, going = report.totalRuns - report.finishedRuns;
  const lines = [
    `${report.worked} of ${many(report.counted, "run")} worked.${stopped ? ` ${stopped} more stopped by hand.` : ""}${going ? ` ${going} never ended or still going.` : ""}`,
  ];
  if (report.few) lines.push(`That is too few to conclude anything: ${FEW} finished runs are needed before MnM suggests a change.`);
  const time = Object.entries(report.phases).sort((a, b) => b[1] - a[1]), phased = sum(time.map(([, m]) => m));
  if (phased) lines.push(`\nWhere the time went (${mins(report.minutes)} in all): ${time.map(([k, m]) => `${k} ${Math.round((100 * m) / phased)}%`).join(", ")}.`);
  lines.push("\nWhat was wasted (work runs side by side, so these overlap):",
    `- ${waste.secondTry} of ${many(waste.tasks, "job")} needed a stronger model for a second try, ${waste.lost} never worked.`,
    `- The checks sent work back ${many(waste.checksSentBack, "time")}. Fixing that and failed tries took ${mins(waste.retryMinutes)}.`,
    `- The joined work failed its checks ${many(waste.failedChecks, "time")}, and repairing it took ${mins(waste.repairMinutes)}.`);
  if (waste.limitMinutes) lines.push(`- Waiting for a provider's limit: ${mins(waste.limitMinutes)}.`);
  if (waste.userMinutes) lines.push(`- Waiting for your answer: ${mins(waste.userMinutes)}.`);
  const steps = Object.entries(report.steps);
  if (steps.length) lines.push("\nWhich steps changed something:", ...steps.map(([k, s]) => stepLine(k, s)));
  const pulses = Object.entries(report.pulses);
  if (pulses.length) lines.push("\nWhere code spoke up during a job, and how those jobs ended:", ...pulses.map(([k, p]) => `- ${k}: ${many(p.fired, "time")}, afterwards ${p.done} done, ${p.failed} failed, ${p.open} never ended.`));
  if (!report.few) {
    lines.push("\nWhat to change:");
    if (!report.suggestions.length) lines.push("Nothing: these runs don't show a setting that would clearly help.");
    for (const [i, s] of report.suggestions.entries()) lines.push(`${i + 1}. ${s.change} Because ${s.because} (n=${s.n}).`);
  }
  if (tokens) {
    lines.push(`\nTokens by role (${many(tokens.runs, "run")} counted${tokens.missing ? ", some turns not counted, so more than this" : ""}):`,
      ...tokens.roles.map((r) => `- ${r.role}: ${short(r.tokens)}${r.priced ? `, $${r.usd.toFixed(2)} at API prices` : ""}`));
  }
  lines.push("\nDetail");
  for (const [mode, m] of Object.entries(byMode)) {
    const list = (o) => Object.entries(o).map(([k, v]) => `${k}=${v}`).join(", ") || "none";
    lines.push(
      `[${mode}] ${m.passed}/${m.completedRuns} worked (${m.passRate}%, ${m.cancelled} stopped by hand), median ${m.medianMinutes}m, 9 in 10 within ${m.p90Minutes}m`,
      `  phases (median min): ${list(m.phaseMedian)}`,
      `  tries: ${m.totalJobs}, checks sent back ${m.totalRetries} (${m.retryMinutes}m lost)`,
      `  checks of the whole: ${m.gatesFailed}/${m.gatesTotal} failed`,
      `  why runs didn't work: ${list(m.failures)}`,
      `  wildcard: ${list(m.wildcard)}`,
      `  questioner findings: ${m.questionerFindings}`,
    );
  }
  if (report.scoreboard.length) {
    lines.push("\nJobs passed by model, over all time (95% Wilson CI)");
    for (const s of report.scoreboard) {
      lines.push(`  ${`${s.model}|${s.difficulty}`.padEnd(48)} ${s.passed}/${s.n} (${s.rate}%, CI ${s.ci95[0]}-${s.ci95[1]}%) median=${s.medianSeconds}s`);
    }
  }
  return lines.join("\n");
}
