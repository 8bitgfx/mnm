// Pure report data from a run's events: blocks for diagrams, charts, tables, plain text and technical details.
import { clip, count, short } from "./plan.mjs";
import { tookOf } from "./runs.mjs";

const PHASE = {
  questions: "Asking",
  plan: "Planning",
  build: "Building",
  join: "Putting it together",
  test: "Testing",
  review: "Double-checking",
};

const CHECK_NAME = {
  lint: "Code style",
  types: "Types",
  build: "It builds",
  test: "The project's own tests",
  "harsh tests": "Hidden tests",
};

const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" ? v.trim() : "");
const oneLine = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
const phaseWord = (p) => PHASE[p] ?? String(p ?? "");
const bareModel = (id) => String(id ?? "unknown").replace(/^.*[/:]/, "") || String(id ?? "unknown");

function fit(s, max) {
  const t = oneLine(s);
  if (t.length <= max) return t;
  const cut = short(t, Math.max(1, max - 2));
  return cut.length <= max ? cut : clip(t, max);
}

function firstSentence(s) {
  const t = oneLine(s);
  if (!t) return "";
  const m = /[.!?](?=\s|$)/.exec(t);
  const first = m ? t.slice(0, m.index + 1) : t;
  return first.length > 160 ? short(first, 160) : first;
}

function fmtTokens(n) {
  const v = Math.max(0, Number(n) || 0);
  if (v < 1000) return `${Math.round(v)} tokens`;
  if (v < 999500) return `${(v / 1000).toFixed(0)}k tokens`;
  return `${(v / 1e6).toFixed(1)}M tokens`;
}

/** Reads MNM_LONG_STEP in minutes at each call; defaults to 3. Zero makes every phase long. */
export function longStepLimit() {
  const raw = process.env.MNM_LONG_STEP;
  const n = raw === undefined || raw === "" ? 3 : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 3;
}

/** Returns { step, minutes } for the current phase when it took at least the limit, else null. */
export function longStep(events, now = Date.now()) {
  const phases = arr(events).filter((e) => e && e.type === "phase" && typeof e.phase === "string" && e.phase);
  if (!phases.length) return null;
  const last = phases.at(-1);
  if (last.phase === "done") return null;
  let i = phases.length - 1;
  while (i > 0 && phases[i - 1].phase === last.phase) i--;
  const started = Date.parse(phases[i].at);
  const nowMs = typeof now === "number" ? now : Date.parse(now);
  if (!Number.isFinite(started) || !Number.isFinite(nowMs)) return null;
  const rawMin = Math.max(0, (nowMs - started) / 60000);
  if (rawMin < longStepLimit()) return null;
  return { step: last.phase, minutes: Math.round(rawMin * 10) / 10 };
}

/** Last state of every job per (lane, label), preserving order of last update. */
function lastJobs(events) {
  const by = new Map();
  for (const e of events) {
    if (e.type !== "job") continue;
    const key = `${e.lane ?? ""}\0${e.label ?? e.job ?? ""}`;
    by.delete(key);
    by.set(key, e);
  }
  return [...by.values()];
}

function checkCell(results, name) {
  const hits = results.filter((r) => r && r.name === name);
  if (!hits.length) return "not run";
  if (hits.some((r) => !r.ok && !r.known)) return "❌ failed";
  if (hits.some((r) => !r.ok && r.known)) return "⚠️ failed before this work too";
  return "✅ passed";
}

function checksTable(buildGates) {
  if (!buildGates.length) return null;
  const first = arr(buildGates[0].results), last = arr(buildGates.at(-1).results);
  const names = [];
  for (const g of buildGates) {
    for (const r of arr(g.results)) {
      if (r?.name && !names.includes(r.name)) names.push(r.name);
    }
  }
  if (!names.length) return null;
  return {
    kind: "table",
    title: "Checks, before and after",
    head: ["Check", "First try", "At the end"],
    rows: names.map((n) => [CHECK_NAME[n] ?? String(n), checkCell(first, n), checkCell(last, n)]),
  };
}

function testsBars(buildGates) {
  const items = [];
  for (const g of buildGates) {
    const withCounts = arr(g.results).filter((r) => r?.counts && (typeof r.counts.passed === "number" || typeof r.counts.failed === "number"));
    if (!withCounts.length) continue;
    let passed = 0, failed = 0;
    for (const r of withCounts) {
      passed += Math.max(0, Number(r.counts.passed) || 0);
      failed += Math.max(0, Number(r.counts.failed) || 0);
    }
    const of = passed + failed;
    items.push({ label: `Round ${items.length + 1}`, value: passed, of, say: `${passed} of ${of}` });
  }
  return items.length ? { kind: "bars", title: "Tests passed in each round", unit: "tests", items } : null;
}

function buildAskedFlow(title, flowTitle, items) {
  if (!items.length) return null;
  const nodes = [{ id: "a0", label: `Asked for: ${title}`, state: "plain" }];
  const edges = [];
  items.forEach((e, i) => {
    const id = `n${i}`;
    nodes.push({ id, label: e.label, state: e.state });
    edges.push(e.goal ? { from: "a0", to: id, label: e.goal } : { from: "a0", to: id });
  });
  return { kind: "flow", title: flowTitle, nodes, edges };
}

function codeOutcomeFlow({ title, flowTitle, lanes, jobs, nowState }) {
  const done = jobs.filter((j) => j.lane !== "council" && j.state === "done");
  if (!done.length) return null;
  const entries = [];
  if (lanes.length) {
    for (const l of lanes) {
      const hit = done.filter((j) => j.lane === l.id);
      if (hit.length) entries.push({ goal: firstSentence(l.goal) || str(l.title), job: hit.at(-1) });
      if (entries.length >= 4) break;
    }
  } else {
    const seen = new Set();
    for (const j of [...done].reverse()) {
      const lane = j.lane ?? "";
      if (seen.has(lane)) continue;
      seen.add(lane);
      entries.unshift({ goal: "", job: j });
      if (entries.length >= 4) break;
    }
  }
  return buildAskedFlow(
    title,
    flowTitle,
    entries.map((e) => ({
      goal: e.goal,
      label: `Now: ${firstSentence(e.job.text) || str(e.job.label) || str(e.job.job)}`,
      state: nowState,
    })),
  );
}

function failedOutcomeFlow({ title, lanes, jobs, final, end }) {
  if (end?.idle) return null;
  const work = jobs.filter((j) => j.lane !== "council");
  const itemFor = (j, fallbackLabel) => {
    const failed = j.state === "failed";
    const text = firstSentence(j.text) || str(j.label) || str(j.job) || fallbackLabel;
    return { label: `${failed ? "Failed" : "Not finished"}: ${text}`, state: failed ? "bad" : "unsure" };
  };
  const items = [];
  if (lanes.length) {
    for (const l of lanes.slice(0, 4)) {
      const hit = work.filter((j) => j.lane === l.id);
      const goal = firstSentence(l.goal) || str(l.title);
      if (hit.length) {
        items.push({ goal, ...itemFor(hit.at(-1), str(l.title) || str(l.id)) });
      } else {
        items.push({ goal, label: `Not built: ${str(l.title) || str(l.id) || "Part"}`, state: final && end && !end.ok ? "bad" : "unsure" });
      }
    }
  } else {
    for (const j of work.slice(-4)) items.push({ goal: "", ...itemFor(j, "Job") });
  }
  return buildAskedFlow(title, "What was asked for, and what happened", items);
}

function buildOutcomeFlow({ title, simple, lanes, jobs, end, hasUnproven }) {
  if (end?.idle) return null;
  const nowState = end?.ok && !hasUnproven ? "ok" : "unsure";
  const changes = arr(simple?.changes).filter((c) => c && str(c.before) && str(c.now)).slice(0, 4);
  if (changes.length) {
    const nodes = [], edges = [];
    changes.forEach((c, i) => {
      nodes.push({ id: `b${i}`, label: `Before: ${str(c.before)}`, state: "plain" });
      nodes.push({ id: `n${i}`, label: `Now: ${str(c.now)}`, state: nowState });
      const why = str(c.why);
      edges.push(why ? { from: `b${i}`, to: `n${i}`, label: why } : { from: `b${i}`, to: `n${i}` });
    });
    return { kind: "flow", title: "What is different now, and why", nodes, edges };
  }
  return codeOutcomeFlow({ title, flowTitle: "What is different now, and why", lanes, jobs, nowState });
}

function planOutcomeFlow({ simple, end, hasUnproven }) {
  const decision = str(simple?.answer) || str(end?.answer?.decision);
  if (!decision) return null;
  const nowState = end?.ok && !hasUnproven ? "ok" : "unsure";
  const nodes = [], edges = [];
  const why = arr(simple?.why).map(str).filter(Boolean).slice(0, 4);
  if (why.length) {
    why.forEach((w, i) => {
      nodes.push({ id: `r${i}`, label: w, state: "plain" });
      edges.push({ from: `r${i}`, to: "d0" });
    });
  } else {
    const claims = arr(end?.answer?.claims).filter((c) => c && str(c.text)).slice(0, 4);
    const map = { checked: "ok", wrong: "bad", unsure: "unsure" };
    claims.forEach((c, i) => {
      nodes.push({ id: `r${i}`, label: str(c.text), state: map[c.state] ?? "unsure" });
      edges.push({ from: `r${i}`, to: "d0" });
    });
  }
  nodes.push({ id: "d0", label: `Decided: ${decision}`, state: nowState });
  return { kind: "flow", title: "What was decided, and why", nodes, edges };
}

function teamFlow({ mode, runTitle, start, lanes, jobs, buildGates, claimsGates, events, end, draft, verdict, final, ok, hasUnproven }) {
  if (!events.length) return null;
  const phases = events.filter((e) => e.type === "phase" && e.phase).map((e) => e.phase);
  const reached = new Set(phases);
  const lastPhase = phases.filter((p) => p !== "done").at(-1);
  const verdictState = !final ? "plain" : ok === false ? "bad" : hasUnproven ? "unsure" : "ok";

  if (mode === "plan") {
    const decision = str(end?.answer?.decision) || str(draft?.decision);
    const ansLabel = decision ? `Answer: ${short(decision, 80)}` : "The answer";
    const ansState = decision || reached.has("review") || reached.has("done") ? "ok" : reached.has("plan") ? "unsure" : "plain";
    const claims = arr(end?.answer?.claims);
    let testState = "plain";
    if (reached.has("review") || claims.length || claimsGates.length) {
      if (claims.some((c) => c?.state === "wrong") || claimsGates.some((g) => g.ok === false)) testState = "bad";
      else if (claims.some((c) => c?.state === "unsure") || hasUnproven) testState = "unsure";
      else if (claims.length || claimsGates.length || (final && end?.ok)) testState = "ok";
      else testState = "unsure";
    }
    return {
      kind: "flow",
      title: "How the team worked",
      nodes: [
        { id: "s0", label: runTitle, state: "plain" },
        { id: "a0", label: ansLabel, state: ansState },
        { id: "t0", label: "Test of its reasons", state: testState },
        { id: "v0", label: verdict, state: verdictState },
      ],
      edges: [
        { from: "s0", to: "a0" },
        { from: "a0", to: "t0" },
        { from: "t0", to: "v0" },
      ],
    };
  }

  const nodes = [{ id: "s0", label: runTitle, state: "plain" }];
  const edges = [];
  const shownLanes = lanes.slice(0, 4);
  if (shownLanes.length) {
    shownLanes.forEach((l, i) => {
      const id = `p${i}`, mine = jobs.filter((j) => j.lane === l.id);
      let state = "plain";
      if (mine.some((j) => j.state === "failed")) state = "bad";
      else if (mine.length && mine.every((j) => j.state === "done")) state = "ok";
      else if (mine.length) state = "unsure";
      nodes.push({ id, label: str(l.title) || str(l.id) || `Part ${i + 1}`, state });
      edges.push({ from: "s0", to: id });
    });
  }

  const joinReached = reached.has("join") || reached.has("test") || reached.has("review") || buildGates.length > 0;
  const joinState = !joinReached ? "plain" : final && end?.outcome && lastPhase === "join" ? "bad" : "ok";
  nodes.push({ id: "j0", label: "Put together", state: joinState });
  if (shownLanes.length) shownLanes.forEach((_, i) => edges.push({ from: `p${i}`, to: "j0" }));
  else edges.push({ from: "s0", to: "j0" });

  let checkLabel = "Automatic checks";
  if (buildGates.length > 1) {
    checkLabel = buildGates.at(-1).ok
      ? `Automatic checks: passed in round ${buildGates.length}`
      : `Automatic checks: still failing after ${buildGates.length} rounds`;
  }
  const checkState = buildGates.length ? (buildGates.at(-1).ok ? "ok" : "bad") : reached.has("test") ? (final ? "bad" : "unsure") : "plain";
  nodes.push({ id: "c0", label: checkLabel, state: checkState });
  edges.push({ from: "j0", to: "c0" });

  let prev = "c0";
  if (arr(start?.steps).includes("review")) {
    let revState = "plain";
    if (reached.has("review")) {
      if (arr(end?.openFindings).length) revState = "bad";
      else if (final && end?.outcome && lastPhase === "review") revState = "unsure";
      else revState = "ok";
    }
    nodes.push({ id: "r0", label: "Double-check by another AI", state: revState });
    edges.push({ from: "c0", to: "r0" });
    prev = "r0";
  }

  nodes.push({ id: "v0", label: verdict, state: verdictState });
  edges.push({ from: prev, to: "v0" });
  return { kind: "flow", title: "How the team worked", nodes, edges };
}

function tasksFlow(lanes, jobs) {
  const all = lanes.flatMap((l, li) =>
    arr(l.tasks).map((t) => ({
      li,
      laneId: l.id,
      id: str(t?.id),
      title: str(t?.title) || str(t?.id),
      needs: arr(t?.needs).map(str).filter(Boolean),
    })),
  );
  if (all.length < 2) return null;
  const truncated = all.length > 16;
  const kept = truncated ? all.slice(0, 16) : all;
  const idMap = new Map();
  kept.forEach((t, i) => {
    if (t.id) idMap.set(`${t.li}\0${t.id}`, `t${i}`);
  });
  const nodes = kept.map((t, i) => {
    const job = jobs.find((j) => j.lane === t.laneId && (j.label === t.title || (t.id && String(j.job ?? "").endsWith(` ${t.id}`))));
    const state = !job ? "plain" : job.state === "done" ? "ok" : job.state === "failed" ? "bad" : "unsure";
    return { id: `t${i}`, label: t.title || `Task ${i + 1}`, state };
  });
  const edges = [];
  kept.forEach((t, i) => {
    const to = `t${i}`;
    for (const need of t.needs) {
      const from = idMap.get(`${t.li}\0${need}`);
      if (from && from !== to) edges.push({ from, to });
    }
  });
  if (truncated) nodes.push({ id: "more", label: `and ${all.length - 16} more`, state: "plain" });
  return { kind: "flow", title: "How the parts fit together", nodes, edges };
}

function timeBars(events, endMs) {
  const times = tookOf(events, endMs);
  const entries = Object.entries(times);
  if (!entries.length) return null;
  return {
    kind: "bars",
    title: "Where the time went",
    unit: "minutes",
    items: entries.map(([phase, min]) => ({
      label: phaseWord(phase),
      value: min,
      say: min < 1 ? "under a minute" : `${min} min`,
    })),
  };
}

function costBars(spend) {
  if (!spend || !Array.isArray(spend.models) || !spend.models.length) return null;
  const totalUsd = Number(spend.total?.usd ?? spend.models.reduce((s, m) => s + (typeof m?.usd === "number" ? m.usd : 0), 0)) || 0;
  const byTokens = totalUsd === 0;
  const byTokensDesc = (a, b) => (Number(b?.tokens) || 0) - (Number(a?.tokens) || 0);
  const unknownUsd = (m) => m?.usd === null || m?.usd === undefined;
  let sorted;
  if (byTokens) {
    sorted = [...spend.models].sort(byTokensDesc).slice(0, 6);
  } else {
    const priced = spend.models.filter((m) => !unknownUsd(m)).sort((a, b) => Number(b.usd) - Number(a.usd) || byTokensDesc(a, b));
    const unpriced = spend.models.filter(unknownUsd).sort(byTokensDesc);
    // Reserve room for unpriced models when capping at 6 so high-token unpriced models are not hidden.
    const keepUnpriced = Math.min(unpriced.length, 6 - Math.min(priced.length, 4));
    const keepPriced = Math.min(priced.length, 6 - keepUnpriced);
    sorted = [...priced.slice(0, keepPriced), ...unpriced.slice(0, keepUnpriced)];
  }
  const missing = Boolean(spend.missing) || spend.total?.priced === false || spend.models.some((m) => unknownUsd(m) || m?.missing);
  const items = sorted.map((m) => {
    const label = bareModel(m?.model);
    const unknown = unknownUsd(m);
    if (byTokens) {
      const tokens = Math.max(0, Number(m?.tokens) || 0);
      return { label, value: tokens, say: unknown ? `${fmtTokens(tokens)} (price unknown)` : fmtTokens(tokens) };
    }
    const usd = unknown ? 0 : Math.max(0, Number(m.usd) || 0);
    return { label, value: Math.round(usd * 10000) / 10000, say: unknown ? "price unknown" : `$${usd.toFixed(2)}` };
  });
  const omitted = spend.models.length - sorted.length;
  const noteParts = [
    missing
      ? "These are API prices (at least — some turns or prices were missing)."
      : "These are API prices.",
    ...(omitted > 0 ? [`Showing ${sorted.length} of ${spend.models.length} models (${omitted} ${omitted === 1 ? "model" : "models"} left out).`] : []),
    "With a subscription that is no extra bill.",
  ];
  return { kind: "bars", title: "What it cost", unit: byTokens ? "tokens" : "dollars", items, note: noteParts.join(" ") };
}

function howDoneText({ mode, simple, lanes, jobs, buildGates, claimsGates, events, end }) {
  if (str(simple?.how)) return { kind: "text", title: "How it was done", text: str(simple.how) };
  const sentences = [];
  if (mode === "plan") {
    const debates = events.filter((e) => e.type === "debate").length;
    const claims = arr(end?.answer?.claims).length;
    sentences.push(
      `The council worked out an answer${debates ? ` after ${count(debates, "round")} of debate` : ""}${claims ? ` backed by ${count(claims, "reason")}` : ""}.`,
    );
    const reviewed = events.some((e) => e.type === "phase" && e.phase === "review") || claimsGates.length > 0;
    if (reviewed) sentences.push(`Another AI tested the reasons${claimsGates.length ? ` across ${count(claimsGates.length, "check")}` : ""}.`);
  } else {
    const workJobs = jobs.filter((j) => j.lane !== "council");
    const repairs = new Set(events.filter((e) => e.type === "job" && e.lane === "council" && (e.state === "done" || e.state === "failed")).map((e) => e.job ?? e.label)).size;
    if (lanes.length) sentences.push(`The plan split the work into ${count(lanes.length, "part")} and ${count(workJobs.length, "job")}.`);
    else if (workJobs.length) sentences.push(`The team ran ${count(workJobs.length, "job")}.`);
    if (buildGates.length) {
      sentences.push(`Automatic checks ran in ${count(buildGates.length, "round")}${repairs ? ` with ${count(repairs, "repair")}` : ""}.`);
    }
    const harsh = events.some((e) => e.type === "said" && e.who === "Harsh test writer")
      || buildGates.some((g) => arr(g.results).some((r) => r?.name === "harsh tests"));
    const reviewed = events.some((e) => (e.type === "phase" && e.phase === "review") || (e.type === "said" && e.who === "Reviewer"));
    if (harsh && reviewed) sentences.push("Another AI wrote hidden tests, and an independent reviewer checked the finished work.");
    else if (harsh) sentences.push("Another AI wrote hidden tests to check the work.");
    else if (reviewed) sentences.push("An independent reviewer checked the finished work.");
  }
  return sentences.length ? { kind: "text", title: "How it was done", text: sentences.join(" ") } : null;
}

function gateLines(gates, fallbackChecks) {
  const lines = [];
  for (const g of gates) {
    for (const r of arr(g.results)) {
      if (!r || typeof r !== "object") continue;
      const status = r.ok ? "passed" : r.known ? "failed (known before this work)" : "failed";
      const counts = r.counts && (typeof r.counts.passed === "number" || typeof r.counts.failed === "number")
        ? ` (${r.counts.passed ?? 0} passed, ${r.counts.failed ?? 0} failed)`
        : "";
      const cmd = r.cmd ? ` [${r.cmd}]` : "";
      lines.push(`${g.name ? `${g.name} / ` : ""}${r.name ?? "check"}: ${status}${counts}${cmd}`);
      for (const f of arr(r.failing)) lines.push(`  failing: ${String(f)}`);
    }
  }
  if (!lines.length) {
    for (const c of arr(fallbackChecks)) lines.push(String(c));
  }
  return lines;
}

function finalDetails({ runId, mode, start, end, verdict, gates }) {
  const items = [];
  const push = (title, lines) => {
    const clean = lines.map((l) => String(l ?? "")).filter((l) => l.length > 0);
    if (clean.length) items.push({ title, lines: clean });
  };

  const out = [];
  if (runId) out.push(`Run: ${runId}`);
  if (start?.mode) out.push(`Mode: ${mode}`);
  if (str(end?.branch)) out.push(`Branch: ${end.branch}`);
  if (str(end?.size)) out.push(`Size: ${end.size}`);
  if (str(end?.outcome)) out.push(`Outcome: ${end.outcome}`);
  if (verdict) out.push(`Verdict: ${verdict}`);
  push("Outcome", out);

  if (typeof start?.goal === "string" && start.goal.trim()) push("Goal", start.goal.split(/\r?\n/));
  if (typeof end?.summary === "string" && end.summary.trim()) push("Summary", end.summary.split(/\r?\n/));
  if (typeof end?.answer?.why === "string" && end.answer.why.trim()) push("Answer reason", end.answer.why.split(/\r?\n/));
  if (arr(end?.answer?.claims).length) {
    push(
      "Claims",
      end.answer.claims.map((c) => `[${c?.mark ?? c?.state ?? "unsure"}] ${c?.text ?? ""}${c?.how ? ` — ${c.how}` : ""}`),
    );
  }
  if (arr(end?.files).length) push("Files changed", end.files);
  push("Checks", gateLines(gates, end?.checks));
  if (arr(end?.unfinished).length) push("Unfinished", end.unfinished);
  if (arr(end?.openFindings).length) push("Open problems", end.openFindings);
  if (arr(end?.unproven).length) push("Not proven", end.unproven);
  if (arr(end?.droppedTests).length) push("Dropped tests", end.droppedTests);
  if (arr(end?.notes).length) push("Notes", end.notes);

  return { kind: "details", title: "Technical details", items };
}

function interimDetails({ runId, step, start, jobs, gates }) {
  const items = [];
  const push = (title, lines) => {
    const clean = lines.map((l) => String(l ?? "")).filter((l) => l.length > 0);
    if (clean.length) items.push({ title, lines: clean });
  };
  const info = [];
  if (runId) info.push(`Run: ${runId}`);
  if (step) info.push(`Step: ${step}`);
  push("Run", info);
  if (typeof start?.goal === "string" && start.goal.trim()) push("Goal", start.goal.split(/\r?\n/));
  if (jobs.length) {
    push(
      "Jobs so far",
      jobs.map((j) => `${j.lane ? `${j.lane} / ` : ""}${j.label ?? j.job ?? "job"}: ${j.state ?? "unknown"}${j.text ? ` — ${j.text}` : ""}`),
    );
  }
  push("Checks so far", gateLines(gates, []));
  return { kind: "details", title: "Technical details", items };
}

function stepDuration(events, step, nowMs) {
  if (step.startsWith("part ")) {
    const laneId = step.slice(5);
    const first = events.find((e) => e.type === "job" && e.lane === laneId && e.at);
    const startMs = first ? Date.parse(first.at) : NaN;
    return Number.isFinite(startMs) ? Math.round(Math.max(0, (nowMs - startMs) / 60000) * 10) / 10 : 0;
  }
  const phases = events.filter((e) => e.type === "phase" && e.phase);
  let idx = -1;
  for (let i = phases.length - 1; i >= 0; i--) {
    if (phases[i].phase === step) { idx = i; break; }
  }
  if (idx < 0) return 0;
  while (idx > 0 && phases[idx - 1].phase === step) idx--;
  const startMs = Date.parse(phases[idx].at);
  const next = phases.slice(idx + 1).find((p) => p.phase !== step && p.at);
  const endMs = next ? Date.parse(next.at) : nowMs;
  return Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.round(Math.max(0, (endMs - startMs) / 60000) * 10) / 10 : 0;
}

function stepHighlights(events, step) {
  const seen = new Set(), out = [];
  const add = (text) => {
    const t = short(oneLine(text), 140);
    if (t && !seen.has(t)) { seen.add(t); out.push(t); }
  };
  if (step.startsWith("part ")) {
    const laneId = step.slice(5);
    for (const e of events) {
      if (e.type === "job" && e.lane === laneId) add(str(e.plain) || str(e.label));
      if (out.length >= 6) break;
    }
    return out;
  }
  let startIdx = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === "phase" && events[i].phase === step) {
      startIdx = i;
      while (i > 0) {
        const prevPhase = events.slice(0, i).findLastIndex((e) => e.type === "phase");
        if (prevPhase >= 0 && events[prevPhase].phase === step) { startIdx = prevPhase; i = prevPhase; }
        else break;
      }
      break;
    }
  }
  const slice = startIdx >= 0 ? events.slice(startIdx + 1) : events;
  for (const e of slice) {
    if (e.type === "phase" && e.phase !== step) break;
    if (e.type === "checks" || e.type === "phase") continue;
    if (str(e.plain)) add(e.plain);
    else if (e.type === "job" && str(e.label)) add(e.label);
    if (out.length >= 6) break;
  }
  return out;
}

function nextStageBlock(start, step, events) {
  const steps = arr(start?.steps).filter((s) => typeof s === "string" && s);
  if (!steps.length) return null;
  const current = step.startsWith("part ") ? "build" : step;
  const idx = steps.indexOf(current);
  if (idx >= 0 && idx + 1 < steps.length) {
    return { kind: "text", title: "What comes next", text: `Next up: ${phaseWord(steps[idx + 1])}.` };
  }
  if (idx === steps.length - 1) {
    return { kind: "text", title: "What comes next", text: "Wrapping up the run." };
  }
  const reached = new Set(events.filter((e) => e.type === "phase").map((e) => e.phase));
  const pending = steps.find((s) => !reached.has(s));
  return pending ? { kind: "text", title: "What comes next", text: `Next up: ${phaseWord(pending)}.` } : null;
}

/** Pure Report builder from a run's event log. Never throws on missing or odd fields. */
export function reportOf(events, { run = "", file = "report", step = null, label, spend = null, now = Date.now() } = {}) {
  const list = arr(events).filter((e) => e && typeof e === "object");
  const nowMs = typeof now === "number" && Number.isFinite(now) ? now : (Number.isFinite(Date.parse(now)) ? Date.parse(now) : Date.now());
  const at = new Date(nowMs).toISOString();
  const runId = String(run ?? "");
  const final = step == null;
  const stepStr = final ? null : String(step);

  const start = list.find((e) => e.type === "start") ?? null;
  const end = final ? (list.findLast((e) => e.type === "end") ?? null) : null;
  const plan = list.findLast((e) => e.type === "plan") ?? null;
  const draft = list.findLast((e) => e.type === "draft") ?? null;
  const lanes = arr(plan?.lanes).filter((l) => l && typeof l === "object");
  const jobs = lastJobs(list);
  const gates = list.filter((e) => e.type === "gate");
  const buildGates = gates.filter((g) => !String(g.name ?? "").startsWith("claims"));
  const claimsGates = gates.filter((g) => String(g.name ?? "").startsWith("claims"));
  const mode = start?.mode === "plan" || end?.answer ? "plan" : "build";
  const stopped = final && (!end || Boolean(end.outcome));
  const simple = final && !stopped ? (list.findLast((e) => e.type === "simple" && !e.failed) ?? null) : null;
  const hasUnproven = arr(end?.unproven).length > 0;

  const goalFirst = typeof start?.goal === "string" ? (start.goal.split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "") : "";
  const runTitle = fit(str(simple?.name) || goalFirst || (runId ? `Run ${runId}` : "Swarm run"), 80);

  let title = runTitle;
  let stepPlain = "";
  if (!final) {
    if (stepStr.startsWith("part ")) {
      const laneId = stepStr.slice(5);
      const lane = lanes.find((l) => l.id === laneId);
      stepPlain = str(label) || str(lane?.title) || laneId;
    } else {
      stepPlain = phaseWord(stepStr);
    }
    title = `So far: ${stepPlain} is done`;
  }

  let verdict = "Still working";
  let ok = null;
  if (final) {
    if (!end || end.outcome) {
      verdict = "Stopped before it was finished";
      ok = false;
    } else if (mode === "build" && end.idle && end.ok) {
      verdict = "Nothing had to be built";
      ok = true;
    } else if (!end.ok) {
      verdict = mode === "plan" ? "Part of the answer did not hold" : "Not everything works yet";
      ok = false;
    } else if (hasUnproven) {
      verdict = mode === "plan" ? "Answered, but not everything is confirmed" : "Done, but not everything could be checked";
      ok = true;
    } else {
      verdict = mode === "plan" ? "Answered, and it held when tested" : "Done, and it passed every check";
      ok = true;
    }
  }

  const blocks = [];
  const add = (b) => { if (b) blocks.push(b); };
  const endTime = final && end?.at && Number.isFinite(Date.parse(end.at)) ? Date.parse(end.at) : nowMs;

  if (final) {
    // 1. What came out / What happened
    if (stopped) {
      const text = short(str(end?.summary), 400);
      if (text) add({ kind: "text", title: "What happened", text });
    } else {
      const text = str(simple?.answer) || short(str(end?.summary) || str(end?.answer?.decision), 400);
      const items = arr(simple?.why).map(str).filter(Boolean);
      if (text || items.length) {
        const b = { kind: "text", title: "What came out" };
        if (text) b.text = text;
        if (items.length) b.items = items;
        add(b);
      }
    }

    // 2. Picture of the outcome (first visual block)
    if (mode === "plan") {
      add(planOutcomeFlow({ simple, end, hasUnproven }));
    } else {
      const outcome = buildOutcomeFlow({ title: runTitle, simple, lanes, jobs, end, hasUnproven });
      add(outcome ?? failedOutcomeFlow({ title: runTitle, lanes, jobs, final, end }));
    }

    // 3. Checks table (build) or What was chosen (plan)
    if (mode === "plan") {
      if (str(end?.answer?.decision)) {
        const rows = [[short(str(end.answer.decision), 200), "✅ yes", short(str(end.answer.why), 240)]];
        for (const r of arr(end.answer.rejected)) {
          if (r && str(r.option)) rows.push([short(str(r.option), 200), "no", short(str(r.why), 240)]);
        }
        add({ kind: "table", title: "What was chosen", head: ["Option", "Chosen", "Why"], rows });
      }
    } else {
      add(checksTable(buildGates));
    }

    // 4. Tests passed in each round (build) or How well the reasons held (plan)
    if (mode === "plan") {
      const claims = arr(end?.answer?.claims);
      if (claims.length) {
        const total = claims.length;
        const checked = claims.filter((c) => c?.state === "checked").length;
        const wrong = claims.filter((c) => c?.state === "wrong").length;
        const unsure = total - checked - wrong;
        add({
          kind: "bars",
          title: "How well the reasons held",
          unit: "reasons",
          items: [
            { label: "Held when tested", value: checked, of: total, say: `${checked} of ${total}` },
            { label: "Not confirmed", value: unsure, of: total, say: `${unsure} of ${total}` },
            { label: "Turned out false", value: wrong, of: total, say: `${wrong} of ${total}` },
          ],
        });
      }
    } else {
      add(testsBars(buildGates));
    }

    // 5. What is left or uncertain (always present)
    const leftItems = [];
    const aiLeft = arr(simple?.left).map(str).filter(Boolean);
    const unf = arr(end?.unfinished).length;
    const open = arr(end?.openFindings).length;
    const unp = arr(end?.unproven).length;
    if (!unf && !open && !unp && !aiLeft.length) leftItems.push("Nothing that we know of.");
    leftItems.push(...aiLeft);
    if (str(simple?.sure)) leftItems.push(str(simple.sure));
    if (str(simple?.next)) leftItems.push(`Do this first: ${str(simple.next)}`);
    if (unf > 0) leftItems.push(unf === 1 ? "1 thing is not finished" : `${unf} things are not finished`);
    if (open > 0) leftItems.push(open === 1 ? "1 problem is still open" : `${open} problems are still open`);
    if (unp > 0) leftItems.push(unp === 1 ? "1 thing could not be checked" : `${unp} things could not be checked`);
    if (mode === "build" && str(end?.branch)) leftItems.push("The work waits on its own branch and nothing was merged.");
    add({ kind: "text", title: "What is left or uncertain", items: leftItems });

    // 6. How it was done (left out for stopped and idle runs)
    if (!stopped && !(mode === "build" && end?.idle)) {
      add(howDoneText({ mode, simple, lanes, jobs, buildGates, claimsGates, events: list, end }));
    }

    // 7. How the team worked
    add(teamFlow({ mode, runTitle, start, lanes, jobs, buildGates, claimsGates, events: list, end, draft, verdict, final, ok, hasUnproven }));

    // 8. How the parts fit together (build, >= 2 tasks)
    if (mode === "build") add(tasksFlow(lanes, jobs));

    // 9. Where the time went
    add(timeBars(list, endTime));

    // 10. What it cost
    add(costBars(spend));

    // Keep visual blocks >= text blocks before Technical details when optional outcome/check blocks are absent.
    const visuals = blocks.filter((b) => b.kind !== "text").length;
    const texts = blocks.filter((b) => b.kind === "text").length;
    if (visuals < texts) {
      const howIdx = blocks.findIndex((b) => b.kind === "text" && b.title === "How it was done");
      if (howIdx >= 0) blocks.splice(howIdx, 1);
    }

    // 11. Technical details (always last, exactly one)
    add(finalDetails({ runId, mode, start, end, verdict, gates }));
  } else {
    // Interim report
    const mins = stepDuration(list, stepStr, nowMs);
    const minSay = mins < 1 ? "under a minute" : `${mins} min`;
    const highlights = stepHighlights(list, stepStr);
    const just = { kind: "text", title: "What just happened", text: `${stepPlain} finished in ${minSay}.` };
    if (highlights.length) just.items = highlights;
    add(just);

    // Picture of done work so far (unsure for every Now node)
    add(codeOutcomeFlow({ title: runTitle, flowTitle: "What is done so far", lanes, jobs, nowState: "unsure" }));

    // 3 and 4 where there is data
    add(checksTable(buildGates));
    add(testsBars(buildGates));

    // 7, 8, 9, 10 so far
    add(teamFlow({ mode, runTitle, start, lanes, jobs, buildGates, claimsGates, events: list, end: null, draft, verdict, final: false, ok: null, hasUnproven: false }));
    if (mode === "build") add(tasksFlow(lanes, jobs));
    add(timeBars(list, nowMs));
    add(costBars(spend));

    // What comes next
    add(nextStageBlock(start, stepStr, list));

    // Technical details (always last, exactly one)
    add(interimDetails({ runId, step: stepStr, start, jobs, gates }));
  }

  return { run: runId, file: String(file ?? "report"), final, step: stepStr, ok, title, verdict, at, blocks };
}
