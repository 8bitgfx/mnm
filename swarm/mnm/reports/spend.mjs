// What a run used: tokens, what they are worth, and how full each AI's memory is. Per AI and in total.
// T3 Code counts the tokens of every turn in its own database, and keeps a list of API prices. Both are only read here.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { t3Home } from "../basics/config.mjs";
import { jsonLines, parseJson, readJson, readText } from "../basics/files.mjs";
import { localProviders } from "../models/local.mjs";
import { runFile } from "../run/runs.mjs";

const data = (file) => path.join(t3Home(), "userdata", file);
const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const NONE = { input: 0, cached: 0, written: 0, output: 0 };

// ---- Prices ----

const MAKERS = ["anthropic", "openai", "gemini", "deepseek", "mistral", "xai", "meta"];
let table = { at: 0, by: new Map() };
/** Dollars per token by a model's bare name. The maker's own price wins over a reseller's. */
function prices() {
  const file = data("usage-model-rates.json"), at = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  if (at === table.at) return table.by;
  const by = new Map(), rank = new Map();
  for (const [key, p] of Object.entries(readJson(file)?.document ?? {})) {
    if (!(p?.input_cost_per_token >= 0) || !(p.output_cost_per_token >= 0)) continue;
    const name = key.slice(key.lastIndexOf("/") + 1).toLowerCase(), slash = key.indexOf("/");
    const good = slash < 0 ? 2 : MAKERS.includes(key.slice(0, slash)) ? 1 : 0;
    if (good > (rank.get(name) ?? -1)) { rank.set(name, good); by.set(name, p); }
  }
  table = { at, by };
  return by;
}

/** "opencode/deepseek-v4-flash-free" and "gemini-4-neon-xhigh" are priced as the model they are. Null when nobody lists it. */
export function priceOf(model, by = prices()) {
  if (Object.hasOwn(localProviders(), String(model ?? "").replace(/^[^/]*:/, "").split("/")[0])) return { input_cost_per_token: 0, output_cost_per_token: 0 }; // on their own computer
  const name = String(model ?? "").toLowerCase().replace(/^.*[/:]/, "").replace(/\[.*$/, "");
  if (name.endsWith("-free")) return { input_cost_per_token: 0, output_cost_per_token: 0 };
  return by.get(name) ?? by.get(name.replace(/-(minimal|low|medium|high|xhigh|max)$/, "")) ?? null;
}

/** What these tokens cost through the API. `hour`: what was written to the cache stays an hour, which costs more. */
export function worth(u, p, hour = false) {
  const full = p.input_cost_per_token, write = p.cache_creation_input_token_cost ?? full;
  return u.input * full + u.cached * (p.cache_read_input_token_cost ?? full)
    + u.written * (hour ? p.cache_creation_input_token_cost_above_1hr ?? write : write) + u.output * p.output_cost_per_token;
}

// ---- Tokens ----

/** A turn that was cut off has no count in T3 Code, but Claude wrote one down with every message. Null when there is none. */
function fromClaude(session, from, to) {
  if (!/^[\w-]+$/.test(session ?? "")) return null;
  const root = path.join(claudeHome(), "projects");
  let dirs = [];
  try { dirs = fs.readdirSync(root); } catch {}
  const file = dirs.map((d) => path.join(root, d, `${session}.jsonl`)).find((f) => fs.existsSync(f));
  if (!file) return null;
  const by = new Map(), end = to ?? "9"; // a message is written several times, the last one counts
  for (const l of jsonLines(readText(file))) if (l.type === "assistant" && l.message?.usage && l.timestamp >= from && l.timestamp <= end) by.set(l.message.id, l.message.usage);
  const sum = { ...NONE };
  for (const u of by.values()) {
    sum.input += u.input_tokens ?? 0; sum.cached += u.cache_read_input_tokens ?? 0;
    sum.written += u.cache_creation_input_tokens ?? 0; sum.output += u.output_tokens ?? 0;
  }
  return by.size ? sum : null;
}

/** The tokens of one turn, or null when nobody counted them. */
function ofTurn(turn, session) {
  const t = turn.turnTokenUsage;
  if (t?.inputTokens !== undefined && t.usageStatus === "complete") {
    const cached = t.cachedInputTokens ?? 0, written = t.cacheCreationTokens ?? 0, more = t.otherUsage ?? { inputTokens: 0, outputTokens: 0 };
    // Helpers and summaries read nearly everything from the cache; T3 Code doesn't say how much.
    return { input: Math.max(0, t.inputTokens - cached - written), cached: cached + more.inputTokens, written, output: (t.outputTokens ?? 0) + more.outputTokens };
  }
  return turn.nativeTurnRef?.driver === "claudeAgent" ? fromClaude(session, turn.startedAt, turn.completedAt) : null;
}

/** Who worked in which thread, in the words of the run's log. `steps`: the thread of each step, from T3 Code. */
export function owners(events, steps) {
  const by = new Map();
  for (const e of events) {
    const who = e.type === "job" ? e.label : ["said", "thinking", "simple", "cards"].includes(e.type) ? e.who : null, thread = e.thread ?? steps.get(e.step);
    if (who && thread) by.set(thread, { who, model: e.model ?? by.get(thread)?.model ?? null });
  }
  return by;
}

/** The same numbers for each model: { model, used: how many AIs ran on it, tokens, cached, usd, missing }, dearest first. */
export function byModel(agents) {
  const by = new Map();
  for (const a of agents) {
    const m = by.get(a.model) ?? { model: a.model, used: 0, tokens: 0, cached: 0, usd: 0, missing: 0 };
    m.used++; m.tokens += a.tokens; m.cached += a.cached; m.missing += a.missing;
    m.usd = a.usd === null || m.usd === null ? null : m.usd + a.usd;
    by.set(a.model, m);
  }
  return [...by.values()].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || b.tokens - a.tokens);
}

/**
 * { agents, models, total, missing }, dearest first. `models` is what people get to see. An agent: { who, model, input, cached, written, output, tokens, usd, context, missing }.
 * `usd` is null when its model has no known price. `missing` counts turns without any numbers, so the real total is higher.
 * Null when T3 Code's database can't be read.
 */
export async function spend(run) {
  const events = jsonLines(readText(runFile(run))), t3 = events.find((e) => e.type === "start")?.runId;
  if (!t3) return null;
  let db;
  try {
    const { DatabaseSync } = await import("node:sqlite"); // not in every Node 22
    db = new DatabaseSync(data("statev2.sqlite"), { readOnly: true });
    const rows = db.prepare("SELECT name, thread_id FROM workflow_steps WHERE run_id = ? AND thread_id IS NOT NULL").all(t3);
    const who = owners(events, new Map(rows.map((r) => [r.name, r.thread_id])));
    const turns = db.prepare("SELECT payload_json FROM orchestration_v2_projection_provider_turns WHERE thread_id = ? ORDER BY started_at");
    const natives = db.prepare("SELECT payload_json FROM orchestration_v2_projection_provider_threads WHERE thread_id = ?");
    const agents = new Map(), total = { tokens: 0, usd: 0, priced: true };
    let missing = 0;
    for (const thread of new Set([...rows.map((r) => r.thread_id), ...who.keys()])) {
      const mine = natives.all(thread).map((r) => parseJson(r.payload_json)), { who: name = "Helper", model = null } = who.get(thread) ?? {};
      const key = `${name} ${model}`, a = agents.get(key) ?? { who: name, model, ...NONE, tokens: 0, usd: 0, context: null, missing: 0 };
      let last = null; // how full its memory was in its latest turn
      for (const { payload_json } of turns.all(thread)) {
        const turn = parseJson(payload_json);
        last = turn?.tokenUsage ?? last;
        const u = turn && ofTurn(turn, mine.find((n) => n?.id === turn.providerThreadId)?.nativeThreadRef?.nativeId);
        if (!u) { if (turn?.completedAt) { missing++; a.missing++; } continue; }
        const price = priceOf(turn.model ?? model);
        for (const k of Object.keys(NONE)) a[k] += u[k];
        // Claude's agents keep their cache for an hour.
        a.usd = price && a.usd !== null ? a.usd + worth(u, price, turn.nativeTurnRef?.driver === "claudeAgent") : null;
      }
      const c = last ?? mine.findLast((n) => n?.contextUsage)?.contextUsage;
      if (c?.usedTokens) a.context = { used: c.usedTokens, max: c.maxTokens ?? null };
      a.tokens = a.input + a.cached + a.written + a.output;
      agents.set(key, a);
    }
    const list = [...agents.values()].filter((a) => a.tokens || a.context).sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || b.tokens - a.tokens);
    for (const a of list) { total.tokens += a.tokens; total.usd += a.usd ?? 0; if (a.usd === null) total.priced = false; }
    return { agents: list, models: byModel(list), total, missing };
  } catch { return null; } finally { db?.close(); }
}

const short = (n) => (n < 1000 ? String(n) : n < 999500 ? `${(n / 1000).toFixed(0)}k` : `${(n / 1e6).toFixed(1)}M`);
const money = (a) => (a.usd === null ? "price unknown" : `$${a.usd.toFixed(2)}`);
export const line = (m) => `${m.model ?? "?"}, ${m.used} ${m.used === 1 ? "AI" : "AIs"}: ${m.missing && !m.tokens ? "tokens not counted" : `${m.missing ? "at least " : ""}${short(m.tokens)} tokens, ${money(m)}`}`;
export function inWords({ agents, total, missing }) {
  const again = Math.round((100 * agents.reduce((n, a) => n + a.cached, 0)) / (total.tokens || 1));
  return `${missing ? "at least " : ""}${short(total.tokens)} tokens (${again}% read again from the cache), worth ${missing || !total.priced ? "at least" : "about"} $${total.usd.toFixed(2)} at API prices. With a subscription that is no extra bill.`;
}
