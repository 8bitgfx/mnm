// Reads what the server sends, whatever its version: an event or a count that lacks something is mended or left out, never a crash. Pure.
import type { AgentSpend, Answer, AskedStatus, BestLead, LeadStrength, ModelSpend, Spend, SwarmEvent } from "./types";

export type Bag = Record<string, unknown>;
/** An object, or null for anything else. The one helper of its kind in the panel: import it from here. */
export const bag = (v: unknown): Bag | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Bag) : null);
/** A string, or "" for anything else. */
export const str = (v: unknown) => (typeof v === "string" ? v : "");
/** A string without the space around it, or "". */
export const trimmed = (v: unknown) => str(v).trim();
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
export const bags = (v: unknown) => (Array.isArray(v) ? v.map(bag).filter((x) => x !== null) : []);
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);

/** The fields without which an event means nothing. A type that isn't here is newer than this panel, and is left out. */
const NEEDS: { readonly [T in SwarmEvent["type"]]: ReadonlyArray<string> } = {
  start: [], phase: ["phase"], said: ["who"], cards: [], thinking: ["who"], debate: ["from", "to"], question: ["id"], plan: [], job: ["job"], gate: ["name"],
  checks: [], thread: ["step", "thread"], saved: [], recall: ["who"], steer: ["from", "to", "text"], reply: ["who", "text"], rule: ["text"],
  wait: ["state"], resumed: [], simple: [], report: ["file"], end: [],
};

const results = (v: unknown) => bags(v).map((r) => ({ ...r, name: str(r.name) || "A check", ok: r.ok === true, ...(r.failing !== undefined && { failing: texts(r.failing) }) }));

const statusOf = (v: unknown): AskedStatus | undefined => (v === "supported" || v === "mixed" || v === "failed" ? v : undefined);
const strengthOf = (v: unknown): LeadStrength | undefined => (v === "established" || v === "suggestive" || v === "thin" ? v : undefined);
const leadOf = (v: unknown): BestLead | undefined => {
  const l = bag(v);
  const strength = l && strengthOf(l.strength);
  if (!l || !strength) return undefined;
  return { finding: str(l.finding), scope: str(l.scope), effect: str(l.effect), strength, verifyNext: str(l.verifyNext), ...(str(l.failure) && { failure: str(l.failure) }) };
};

function answerOf(v: unknown): Answer | undefined {
  const a = bag(v);
  if (!a || !str(a.decision)) return undefined;
  const askedStatus = statusOf(a.askedStatus), bestLead = leadOf(a.bestLead);
  return {
    decision: str(a.decision),
    why: str(a.why),
    claims: bags(a.claims).map((c) => ({ text: str(c.text), how: str(c.how), state: c.state === "checked" || c.state === "wrong" ? c.state : "unsure", ...(str(c.mark) && { mark: str(c.mark) }) })),
    rejected: bags(a.rejected).map((r) => ({ option: str(r.option), why: str(r.why) })),
    unsure: texts(a.unsure),
    next: texts(a.next),
    ...(askedStatus && { askedStatus }),
    ...(bestLead && { bestLead }),
  };
}

/** The event with everything in it that the panel counts on, or null when there is nothing to show. */
export function tidy(v: unknown): SwarmEvent | null {
  const e = bag(v);
  if (!e || typeof e.type !== "string" || !Object.hasOwn(NEEDS, e.type)) return null;
  if (NEEDS[e.type as SwarmEvent["type"]].some((k) => !str(e[k]))) return null;
  const out: Bag = { ...e, at: str(e.at) };
  if (e.type === "start" && e.steps !== undefined) out.steps = texts(e.steps);
  if (e.type === "question") Object.assign(out, { who: str(e.who) || undefined, context: str(e.context) || undefined });
  if (e.type === "plan") out.lanes = bags(e.lanes).map((l, i) => ({ ...l, id: str(l.id) || `part ${i + 1}`, tasks: bags(l.tasks) }));
  if (e.type === "gate") out.results = results(e.results);
  if (e.type === "job" && e.checks !== undefined) out.checks = results(e.checks);
  if (e.type === "checks") out.checks = bags(e.checks).filter((c) => str(c.name));
  if (e.type === "saved") Object.assign(out, { from: num(e.from), to: num(e.to) });
  if (e.type === "simple") {
    const askedStatus = statusOf(e.askedStatus), bestLead = leadOf(e.bestLead);
    Object.assign(out, { why: texts(e.why), sure: str(e.sure), askedStatus, bestLead });
  }
  if (e.type === "end") {
    out.answer = answerOf(e.answer);
    out.askedStatus = statusOf(e.askedStatus);
    out.bestLead = leadOf(e.bestLead);
  }
  return out as unknown as SwarmEvent;
}

/** What a run used. Servers from before the list for each model only count each AI, so that is added up here. */
export function tidySpend(v: unknown): Spend | null {
  const s = bag(v);
  if (!s) return null;
  const usd = (x: Bag) => (typeof x.usd === "number" ? x.usd : null), model = (x: Bag) => str(x.model) || null;
  const agents = bags(s.agents).map((a): AgentSpend => {
    const c = bag(a.context);
    return { who: str(a.who) || "Helper", model: model(a), tokens: num(a.tokens), cached: num(a.cached), usd: usd(a), missing: num(a.missing), context: c ? { used: num(c.used), max: num(c.max) || null } : null };
  });
  const sum = new Map<string | null, ModelSpend>();
  for (const a of agents) {
    const m = sum.get(a.model) ?? { model: a.model, used: 0, cached: 0, tokens: 0, usd: 0, missing: 0 };
    sum.set(a.model, { ...m, used: m.used + 1, cached: m.cached + a.cached, tokens: m.tokens + a.tokens, usd: a.usd === null || m.usd === null ? null : m.usd + a.usd, missing: m.missing + a.missing });
  }
  const models = Array.isArray(s.models)
    ? bags(s.models).map((m): ModelSpend => ({ model: model(m), used: num(m.used), cached: num(m.cached), tokens: num(m.tokens), usd: usd(m), missing: num(m.missing) }))
    : [...sum.values()].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || b.tokens - a.tokens);
  const total = bag(s.total) ?? {};
  return { agents, models, total: { tokens: num(total.tokens), usd: num(total.usd), priced: total.priced !== false }, missing: num(s.missing) };
}

export interface Share {
  readonly who: string;
  readonly tokens: number;
  readonly usd: number | null;
}
/** Who made up a model's number, dearest first. Past the first few they are one line together. */
export function whoUsed(spend: Spend, model: string | null, first = 6): Share[] {
  const all = spend.agents.filter((a) => a.model === model && (a.tokens || a.usd)).toSorted((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || b.tokens - a.tokens);
  if (all.length <= first + 1) return all.map(({ who, tokens, usd }) => ({ who, tokens, usd }));
  const rest = all.slice(first);
  return [
    ...all.slice(0, first).map(({ who, tokens, usd }) => ({ who, tokens, usd })),
    { who: `${rest.length} others`, tokens: rest.reduce((n, a) => n + a.tokens, 0), usd: rest.some((a) => a.usd === null) ? null : rest.reduce((n, a) => n + (a.usd ?? 0), 0) },
  ];
}
