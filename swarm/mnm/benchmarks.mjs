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
  // Harsh test writer: write code that breaks other code, and reason about edge cases.
  tests: { arenaCode: 2.5, code: 2.5, arenaHard: 2, eng: 2, intel: 1.5, gpqa: 1 },
  // Dispatcher: understand a job at a glance.
  quick: { intel: 2, arenaIF: 2, eng: 1 },
  // Scout: use tools well, and bring nothing that doesn't exist.
  search: { hallu: 2, agentWin: 2, tau: 2, agentic: 2, arenaIF: 1.5, intel: 1.5 },
  // Manager: follow the plan exactly, use tools without inventing calls, split engineering work sensibly.
  manager: { arenaIF: 3, agentWin: 2, tau: 2, agentic: 2, eng: 2, ops: 1.5, intel: 1 },
  // Workers: real coding and agent tasks count most as the job gets harder.
  "worker/easy": { arenaCode: 2, code: 2, eng: 1.5, arenaWeb: 1, intel: 1 },
  "worker/medium": { arenaCode: 2, code: 2, eng: 2, agentWin: 1.5, arenaWeb: 1.5, intel: 1 },
  "worker/hard": { agentWin: 3, code: 3, eng: 2.5, arenaWeb: 2, arenaCode: 2, intel: 1.5 },
};
export const SPEED = ["tps", "ttft"];
const COST = ["costTask", "agentCost"]; // price is the fallback

const levelOf = (name) => {
  const t = /\(([^)]*)\)\s*$/.exec(name ?? "")?.[1]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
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

function findRow(rows, model) {
  const k = norm(model);
  if (rows[k]) return rows[k];
  // Dated builds: "deepseek-v4.1-flash" against "DeepSeek V4.1 Flash 1214".
  const hit = Object.keys(rows).filter((r) => r.startsWith(k) && /^\d{3,}$/.test(r.slice(k.length))).sort().pop();
  return hit ? rows[hit] : null;
}

/** The value listed for the level asked for, else the nearest lower level, else the nearest higher, else the best listed. */
function atLevel(levels, want, dir) {
  const have = Object.keys(levels);
  if (!have.length) return null;
  if (want != null && levels[want] != null) return levels[want];
  if (want != null && rankOf(want) >= 0) {
    const ranked = have.filter((l) => rankOf(l) >= 0).sort((a, b) => rankOf(a) - rankOf(b));
    const below = ranked.filter((l) => rankOf(l) <= rankOf(want)).pop(), above = ranked.find((l) => rankOf(l) > rankOf(want));
    const l = below ?? above;
    if (l != null) return levels[l];
  }
  if (levels[""] != null) return levels[""];
  const vals = Object.values(levels);
  return dir < 0 ? Math.min(...vals) : Math.max(...vals);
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
  const m = {};
  for (const [metric, levels] of Object.entries(row.m)) m[metric] = atLevel(levels, want, METRICS[metric]?.dir ?? 1);
  return { name: row.name, level: want || null, m, quality: m.intel ?? null, speed: m.tps ?? null, costPerTask: m.costTask ?? null };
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
function unit(all, metric, value) {
  const r = scales(all)[metric];
  if (!r || value == null) return null;
  return r[1] <= r[0] ? 0.5 : Math.min(1, Math.max(0, (tx(metric, value) - r[0]) / (r[1] - r[0])));
}

/** The weighted average of whatever measures this job cares about that exist for this model. */
export function evidence(all, b, need) {
  const spec = NEEDS[need] ?? NEEDS.council;
  const total = Object.values(spec).reduce((a, w) => a + w, 0);
  const items = [];
  for (const [metric, w] of Object.entries(spec)) {
    const v = b?.m?.[metric], n = unit(all, metric, v);
    if (n != null) items.push({ metric, w, n, v, text: `${METRICS[metric].label} ${METRICS[metric].fmt(v)}` });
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
