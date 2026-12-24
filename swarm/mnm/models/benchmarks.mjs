// Benchmark evidence: what each public source measures, how to read it, and which measures matter for which job.
// No scores live in this file. Every number comes from a source fetched at run time (see scores.mjs).
//
// Rows look like { name, m: { metric: { level: value } } }, where level is a reasoning level ("max", "high", ...)
// or "" when the source does not list levels. Rows from different sources merge on the model's normalised name.

export const LADDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

export const norm = (s) => String(s ?? "").toLowerCase().replace(/^.*\//, "").replace(/-free$/, "").replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "");

/** dir: 1 when higher is better, -1 when lower is better. log: skewed numbers are compared on a log scale. */
export const METRICS = {
  intel: { label: "intelligence index", dir: 1, fmt: (v) => v.toFixed(0) },
  eng: { label: "engineering index", dir: 1, fmt: (v) => v.toFixed(0) },
  ops: { label: "strategy-and-ops index", dir: 1, fmt: (v) => v.toFixed(0) },
  finance: { label: "finance index", dir: 1, fmt: (v) => v.toFixed(0) },
  legal: { label: "legal index", dir: 1, fmt: (v) => v.toFixed(0) },
  health: { label: "healthcare index", dir: 1, fmt: (v) => v.toFixed(0) },
  econ: { label: "economics index", dir: 1, fmt: (v) => v.toFixed(0) },
  code: { label: "AA coding index", dir: 1, fmt: (v) => v.toFixed(0) },
  agentic: { label: "AA agentic index", dir: 1, fmt: (v) => v.toFixed(0) },
  arenaCode: { label: "coding Elo", dir: 1, fmt: (v) => v.toFixed(0) },
  arenaIF: { label: "instruction-following Elo", dir: 1, fmt: (v) => v.toFixed(0) },
  arenaHard: { label: "hard-prompts Elo", dir: 1, fmt: (v) => v.toFixed(0) },
  arenaWeb: { label: "web-dev Elo", dir: 1, fmt: (v) => v.toFixed(0) },
  agentWin: { label: "agent task score", dir: 1, fmt: (v) => v.toFixed(2) },
  hallu: { label: "summary hallucination", dir: -1, fmt: (v) => `${v.toFixed(1)}%` },
  tau: { label: "tau-bench", dir: 1, fmt: (v) => `${(v * 100).toFixed(0)}%` },
  gpqa: { label: "GPQA", dir: 1, fmt: (v) => `${(v * 100).toFixed(0)}%` },
  tps: { label: "speed", dir: 1, log: true, fmt: (v) => `${v.toFixed(0)} tokens/s` },
  ttft: { label: "time to first token", dir: -1, log: true, fmt: (v) => `${v.toFixed(1)} s` },
  costTask: { label: "cost per task", dir: -1, log: true, fmt: (v) => `$${v.toFixed(2)}/task` },
  agentCost: { label: "agent cost per task", dir: -1, log: true, fmt: (v) => `$${v.toFixed(2)}/task` },
  price: { label: "price", dir: -1, log: true, fmt: (v) => `$${v.toFixed(2)}/M tokens` },
};

/** Which measures say a model is good at a job, and how much each counts. Missing measures are skipped, not zeroed. */
export const NEEDS = {
  // Plan and review: think carefully, do not make things up, know engineering.
  council: { intel: 3, eng: 2, hallu: 2, arenaHard: 1.5, gpqa: 1 },
  // Wildcard: find a clever way that the others passed over.
  wildcard: { arenaHard: 3, intel: 2.5, eng: 2, code: 1.5, gpqa: 1 },
  // Hidden tests: write code that breaks other code, and reason about edge cases.
  tests: { arenaCode: 2.5, code: 2.5, arenaHard: 2, eng: 2, intel: 1.5, gpqa: 1 },
  // Dispatcher: understand a job at a glance.
  quick: { intel: 2, arenaIF: 2, eng: 1 },
  // A Helper looking for what exists: use tools well, and bring nothing that doesn't exist.
  search: { hallu: 2, agentWin: 2, tau: 2, agentic: 2, arenaIF: 1.5, intel: 1.5 },
  // Explainer: say it simply, and nothing that isn't so.
  plain: { arenaIF: 3, hallu: 3, intel: 1.5 },
  // The strong pool, when no job says more: follow the plan exactly, and use tools without inventing calls.
  manager: { arenaIF: 3, agentWin: 2, tau: 2, agentic: 2, eng: 2, ops: 1.5, intel: 1 },
  // Workers: real coding and agent tasks count most as the job gets harder.
  "worker/easy": { arenaCode: 2, code: 2, eng: 1.5, arenaWeb: 1, intel: 1 },
  "worker/medium": { arenaCode: 2, code: 2, eng: 2, agentWin: 1.5, arenaWeb: 1.5, intel: 1 },
  "worker/hard": { agentWin: 3, code: 3, eng: 2.5, arenaWeb: 2, arenaCode: 2, intel: 1.5 },
};
/** What a job can hang on, and the measures that show it. An AI names some of these for a job, and they count on top of its usual ones. */
export const FOCUS = {
  coding: ["arenaCode", "code", "eng", "arenaWeb"],
  agentic: ["agentWin", "tau", "agentic", "ops"],
  reasoning: ["arenaHard", "gpqa", "intel"],
  instructions: ["arenaIF"],
  facts: ["hallu"], // doesn't make things up
  finance: ["finance"], legal: ["legal"], health: ["health"], economics: ["econ"],
};
/** The measures for a kind of work, with what this one job hangs on counted extra: as much as the heaviest measure has by itself. */
export function measuresFor(need, focus = []) {
  const spec = { ...(NEEDS[need] ?? NEEDS.council) };
  for (const name of focus) {
    const own = FOCUS[name] ?? [];
    for (const metric of own) spec[metric] = (spec[metric] ?? 0) + 3 / Math.sqrt(own.length);
  }
  return spec;
}
export const SPEED = ["tps", "ttft"];
const COST = ["costTask", "agentCost"]; // price is the fallback

/** The level in "Model (Low)" or "Model (Low, Default Fallback)": the first word before a comma. What comes after it is about something else. */
const levelOf = (name) => {
  const t = /\(([^)]*)\)\s*$/.exec(name ?? "")?.[1]?.split(",")[0].toLowerCase().replace(/[^a-z]/g, "") ?? "";
  if (LADDER.includes(t)) return t;
  if (t === "extrahigh") return "xhigh";
  if (/^(nonreasoning|instant)$/.test(t)) return "none";
  return /reason|think/.test(t) ? "thinking" : "";
};
const rankOf = (l) => (l === "thinking" ? LADDER.indexOf("high") : LADDER.indexOf(l));

function put(rows, name, metric, value, level = levelOf(name)) {
  const v = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  const key = norm(name);
  if (!key || typeof v !== "number" || !Number.isFinite(v)) return;
  const row = (rows[key] ??= { name: String(name).replace(/\s*\([^)]*\)\s*$/, ""), m: {} });
  const at = (row.m[metric] ??= {});
  at[level] ??= v; // sources list the best entry first
}

// ---- Parsers: one per source. Each takes the source's own response and returns rows. ----

/** Artificial Analysis free tier (https://artificialanalysis.ai/data-api/docs/reference, GET /language/models/free). */
export function parseAA(body, rows = {}) {
  for (const m of body?.data ?? []) {
    const ev = m.evaluations ?? {}, name = m.name ?? m.slug;
    const out = m.pricing?.price_1m_output_tokens, inp = m.pricing?.price_1m_input_tokens;
    const set = (metric, v) => put(rows, name, metric, v);
    set("intel", ev.artificial_analysis_intelligence_index);
    set("eng", ev.artificial_analysis_engineering_index);
    set("ops", ev.artificial_analysis_strategy_and_ops_index);
    set("finance", ev.artificial_analysis_finance_and_accounting_index);
    set("legal", ev.artificial_analysis_legal_index);
    set("health", ev.artificial_analysis_healthcare_and_medical_index);
    set("econ", ev.artificial_analysis_economics_index);
    set("code", ev.artificial_analysis_coding_index); // null on the free tier today; used when present
    set("agentic", ev.artificial_analysis_agentic_index);
    set("tps", m.performance_v3?.mean_output_tokens_per_second);
    set("ttft", m.performance_v3?.mean_time_to_first_token_seconds);
    set("costTask", m.artificial_analysis_intelligence_index_cost?.cost_per_task?.total_cost);
    if (typeof inp === "number" && typeof out === "number" && out > 0) set("price", (3 * inp + out) / 4);
  }
  return rows;
}

const ARENA = {
  "text/coding": "arenaCode", "text/instruction_following": "arenaIF", "text/hard_prompts": "arenaHard",
  "webdev/overall": "arenaWeb", "agent/overall": "agentWin",
};
/** The measures one LMArena board fills. */
export const arenaMetrics = (config, category) => [ARENA[`${config}/${category}`], ...(config === "agent" ? ["agentCost"] : [])];
/** LMArena leaderboard dataset rows (https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset), by config. */
export function parseArena(config, category, list, rows = {}) {
  const metric = ARENA[`${config}/${category}`];
  if (!metric) return rows;
  for (const r of list) {
    if (r.category !== category) continue;
    put(rows, r.model_name, metric, r.rating ?? r.score);
    if (config === "agent") put(rows, r.model_name, "agentCost", r.cost_per_task_p50);
  }
  return rows;
}

/** Vectara hallucination leaderboard: a markdown table of "| model | rate % | ..." lines in the repository README. */
export function parseVectara(md, rows = {}) {
  for (const line of String(md).split("\n")) {
    const c = /^\|\s*([^|]+?)\s*\|\s*([\d.]+)\s*%\s*\|/.exec(line);
    if (c) put(rows, c[1], "hallu", Number(c[2]), "");
  }
  return rows;
}

/** OpenRouter's own evals from GET /api/v1/benchmarks?source=openrouter (needs an OpenRouter key). */
export function parseOpenRouter(body, rows = {}) {
  for (const it of body?.data ?? []) {
    if (it.source !== "openrouter") continue;
    const metric = { tau_bench_verified_airline: "tau", gpqa_diamond: "gpqa" }[it.benchmark_type];
    if (metric) put(rows, it.model_permaslug ?? it.display_name, metric, it.accuracy, "");
  }
  return rows;
}

export function mergeRows(into, from) {
  for (const [k, r] of Object.entries(from ?? {})) {
    const t = (into[k] ??= { name: r.name, m: {} });
    for (const [metric, lv] of Object.entries(r.m)) t.m[metric] = { ...lv, ...t.m[metric] };
  }
  return into;
}

// ---- Reading a row ----

/** The day a dated build came out. "1214" names no year: it is the last time that day went by. */
function dayOf(digits, now = new Date()) {
  if (digits.length !== 4) return digits.padEnd(8, "0");
  const today = now.toISOString().slice(0, 10).replaceAll("-", ""), year = Number(today.slice(0, 4));
  return `${digits <= today.slice(4) ? year : year - 1}${digits}`;
}

/**
 * The numbers of a model. Sources split one model over dated builds: "DeepSeek V4.1 Flash" has only a speed, while
 * "DeepSeek V4.1 Flash 1214" has the scores. So what the plain name lacks comes from its builds, the newest first.
 */
function findRow(rows, model) {
  const named = norm(model), lines = named && !rows[named] && !/\d/.test(named) ? Object.keys(rows).filter((r) => r.startsWith(named) && /^\d+$/.test(r.slice(named.length))).sort() : [];
  const k = lines.at(-1) ?? named; // "claude-haiku" without a version is the newest one
  const builds = Object.keys(rows).filter((r) => r.startsWith(k) && /^\d{3,}$/.test(r.slice(k.length)))
    .sort((a, b) => dayOf(b.slice(k.length)).localeCompare(dayOf(a.slice(k.length))));
  const found = [...(rows[k] ? [k] : []), ...builds];
  if (found.length < 2) return rows[found[0]] ?? null;
  // Whole measures, never the levels of two builds in one.
  return { name: rows[found[0]].name, m: Object.assign({}, ...found.map((r) => rows[r].m).reverse()) };
}

/** The level whose value speaks for the level asked for: that one, else the nearest lower, else the nearest higher, else the best listed. */
function levelFor(levels, want, dir) {
  const have = Object.keys(levels);
  if (!have.length) return null;
  if (want != null && levels[want] != null) return want;
  if (want != null && rankOf(want) >= 0) {
    const ranked = have.filter((l) => rankOf(l) >= 0).sort((a, b) => rankOf(a) - rankOf(b));
    const l = ranked.filter((l) => rankOf(l) <= rankOf(want)).pop() ?? ranked.find((l) => rankOf(l) > rankOf(want));
    if (l != null) return l;
  }
  if (levels[""] != null) return "";
  return have.sort((a, b) => dir * (levels[b] - levels[a]))[0];
}

/** Measures that depend on how long a model thinks, and the measure that shows by how much. A chat Elo hardly does. */
const CURVE = { intel: "intel", eng: "eng", ops: "ops", finance: "intel", legal: "intel", health: "intel", econ: "intel", code: "intel", agentic: "intel", agentWin: "intel", arenaWeb: "intel", costTask: "costTask", agentCost: "costTask", ttft: "ttft" };
const curves = new WeakMap();
/**
 * What is usually left of a measure when a model thinks at level `to` instead of `from`: the middle of all models that are
 * listed at both. 1 when fewer than three are. Without it a model listed only at its best looks just as good, and just as
 * dear, with hardly any thinking.
 */
function keeps(all, metric, from, to) {
  const at = (l) => (l === "thinking" ? "high" : l), a = at(from), b = at(to), by = CURVE[metric];
  if (!by || a === b) return 1;
  if (METRICS[metric].dir > 0 && rankOf(b) > rankOf(a)) return 1; // more thinking than was measured: no credit for a guess
  if (!curves.has(all)) curves.set(all, new Map());
  const known = curves.get(all), key = `${by} ${a} ${b}`;
  if (!known.has(key)) {
    const xs = Object.values(all).filter((r) => r.m[by]?.[a] > 0 && r.m[by][b] > 0).map((r) => r.m[by][b] / r.m[by][a]).sort((x, y) => x - y);
    known.set(key, xs.length < 3 ? 1 : xs[Math.floor(xs.length / 2)]);
  }
  return known.get(key);
}

/** Everything known about one model, at the reasoning level asked for (the strongest listing when none is given). */
export function benchmarksFor(all, model, effort) {
  const row = findRow(all ?? {}, model);
  if (!row) return null;
  let want = effort ?? null;
  if (want == null) { // the level where the intelligence index is highest, so every measure describes one listing
    const lv = row.m.intel ?? row.m.eng ?? {};
    want = Object.keys(lv).sort((a, b) => lv[b] - lv[a])[0] ?? null;
  }
  // A listing without a level is the model as it comes, which is "high" for most. One that thinks for minutes is at its highest.
  const plain = row.m.ttft?.[""] > 120 ? "max" : "high";
  const m = {}, kept = {};
  for (const [metric, levels] of Object.entries(row.m)) {
    const from = levelFor(levels, want, METRICS[metric]?.dir ?? 1);
    if (from == null) continue;
    const k = effort ? keeps(all, metric, from || plain, want) : 1;
    // An Elo or a score around zero can't be multiplied. There it counts for the place on the scale.
    const scaled = CURVE[metric] === metric || metric === "agentCost";
    m[metric] = scaled ? levels[from] * k : levels[from];
    if (k !== 1) kept[metric] = scaled ? 1 : k; // an estimate
  }
  return { name: row.name, level: want || null, m, kept, quality: m.intel ?? null, speed: m.tps ?? null, costPerTask: m.costTask ?? null };
}

/**
 * The least thinking, of the levels in `have`, that keeps `share` of what this model scores at `wanted` and costs no more: { level, kept }.
 * Some models lose next to nothing on low, others a third, so this goes only by levels that were measured on this very model.
 * Null when none does. `bad(level, less)`: our own jobs say no. `less`: it was measured to spend less there, so it is done sooner.
 */
export function enough(all, model, have, wanted, share, bad = () => false) {
  const m = findRow(all ?? {}, model)?.m ?? {}, cost = m.costTask ?? {};
  const by = ["intel", "eng"].filter((k) => m[k]?.[wanted] > 0);
  for (const level of LADDER.slice(0, Math.max(0, LADDER.indexOf(wanted)))) {
    if (!by.length || !have.includes(level) || bad(level, cost[level] < cost[wanted]) || cost[level] > cost[wanted]) continue;
    const kept = Math.min(...by.map((k) => (m[k][level] ?? 0) / m[k][wanted]));
    if (kept >= share) return { level, kept };
  }
  return null;
}

// ---- Turning measures into 0..1 ----

const scaleCache = new WeakMap();
const tx = (metric, v) => (METRICS[metric].log ? Math.log(Math.max(v, 1e-6)) : v) * METRICS[metric].dir;

/** Per measure, the range (10th to 98th percentile of every model the sources list) that maps onto 0..1. */
function scales(all) {
  let s = scaleCache.get(all);
  if (s) return s;
  s = {};
  for (const metric of Object.keys(METRICS)) {
    const xs = [];
    for (const r of Object.values(all)) {
      const lv = r.m[metric];
      if (lv) xs.push(Math.max(...Object.values(lv).map((v) => tx(metric, v))));
    }
    if (!xs.length) continue;
    xs.sort((a, b) => a - b);
    const at = (p) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
    s[metric] = xs.length < 5 ? [xs[0], xs.at(-1)] : [at(0.1), at(0.98)];
  }
  scaleCache.set(all, s);
  return s;
}
/**
 * Money and time have a fixed scale. Most models in the lists cost cents, so next to them $2 and $10 a task were the same.
 * Now the dollars between two models count the same whoever else is listed.
 */
const FIXED = { costTask: [16, 0.25], agentCost: [16, 0.25], price: [16, 0.25], tps: [30, 300], ttft: [60, 1] };
function unit(all, metric, value) {
  const r = FIXED[metric]?.map((v) => tx(metric, v)) ?? scales(all)[metric];
  if (!r || value == null) return null;
  return r[1] <= r[0] ? 0.5 : Math.min(1, Math.max(0, (tx(metric, value) - r[0]) / (r[1] - r[0])));
}

/** The weighted average of whatever measures this job cares about that exist for this model. */
export function evidence(all, b, need, focus) {
  const spec = measuresFor(need, focus);
  const total = Object.values(spec).reduce((a, w) => a + w, 0);
  const items = [];
  for (const [metric, w] of Object.entries(spec)) {
    const v = b?.m?.[metric], at = unit(all, metric, v), kept = b?.kept?.[metric];
    if (at != null) items.push({ metric, w, n: at * (kept ?? 1), v, text: `${METRICS[metric].label} ${kept ? "about " : ""}${METRICS[metric].fmt(v)}` });
  }
  const have = items.reduce((a, i) => a + i.w, 0);
  return { items, q: have ? items.reduce((a, i) => a + i.w * i.n, 0) / have : null, coverage: have / total };
}

/** Mean of the 0..1 values for a group of measures, or null when none exist. */
export function groupUnit(all, b, metrics) {
  const xs = metrics.map((k) => unit(all, k, b?.m?.[k])).filter((x) => x != null);
  return xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null;
}
export const costUnit = (all, b) => groupUnit(all, b, COST) ?? groupUnit(all, b, ["price"]);
/** What a task costs, in dollars, from every source that measured it. Null when none did. */
export function costOf(b) {
  const xs = COST.map((k) => b?.m?.[k]).filter((v) => v > 0);
  return xs.length ? Math.exp(xs.reduce((a, v) => a + Math.log(v), 0) / xs.length) : null;
}
