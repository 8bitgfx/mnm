// Which models are usable right now and how much quota is left. Read from T3 Code's status cache: no AI, no network.
import fs from "node:fs";
import path from "node:path";
import { home, t3Home } from "./config.mjs";
import { readJson } from "./files.mjs";
import { localProviders } from "./local.mjs";

const EFFORT_IDS = ["effort", "reasoningEffort", "thought_level", "variant"];
const cacheDir = () => process.env.MNM_T3_CACHES || path.join(t3Home(), "caches");

/** What T3 Code last saw of each provider, with its instanceId. Throws when T3 has no cache. */
export const statuses = (dir = cacheDir()) => fs.readdirSync(dir).filter((f) => f.endsWith(".json")).flatMap((f) => {
  const p = readJson(path.join(dir, f));
  return p ? [{ ...p, instanceId: p.instanceId ?? f.slice(0, -5) }] : [];
});

const FAMILIES = [
  [/claude|fable|opus|sonnet|haiku/i, "anthropic"],
  [/gemini/i, "google"],
  [/gpt|codex|astra|(^|[/-])sol\b/i, "openai"],
  [/grok/i, "xai"],
];
export const familyOf = (model) =>
  FAMILIES.find(([re]) => re.test(model))?.[1] ?? model.split("/").pop().split("-")[0];

const token = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_");

/** The tightest quota window that applies to this model, or null when the provider reports none. */
export function quotaFor(limits, model, now = Date.now()) {
  let worst = null;
  for (const w of limits?.windows ?? []) {
    if (w.modelIds && !w.modelIds.includes(model)) continue;
    // Claude's per-model weekly windows are named seven_day_<model>.
    if (w.id.startsWith("seven_day_") && !token(model).includes(w.id.slice(10))) continue;
    // Antigravity has one allowance for Gemini and one for the other companies' models.
    if (w.id.startsWith("gemini-") && familyOf(model) !== "google") continue;
    if (w.id.startsWith("3p-") && familyOf(model) === "google") continue;
    // OpenCode budgets can cover only some of its providers.
    if (w.providerIds && !w.providerIds.includes(model.split("/")[0])) continue;
    const resetsAt = w.resetsAt ? Date.parse(w.resetsAt) : null;
    const left = resetsAt && resetsAt <= now ? 100 : 100 - w.usedPercent;
    // Percent of the window still to come, so "10% left, resets in an hour" isn't treated as a crisis.
    const ahead = resetsAt && w.windowDurationMins
      ? Math.min(100, Math.max(0, ((resetsAt - now) / (w.windowDurationMins * 60000)) * 100)) : null;
    if (!worst || left < worst.left) worst = { left, ahead, label: w.label, ...(resetsAt > now && { resetsAt }) };
  }
  return worst;
}

const LIMIT = [
  /usage[ _-]?limit|rate[ _-]?limit|too many requests|\b429\b/i,
  /quota (exceeded|reached|exhausted)|exceeded your .*quota|insufficient (credits|balance|quota)|out of credits/i,
];
export const isLimit = (reason) => LIMIT.some((re) => re.test(String(reason ?? "")));

const pauseFile = () => path.join(home(), "paused.json");
/** Providers that said "limit reached" lately, as { instanceId: until (ms) }. */
export const paused = (now = Date.now()) =>
  Object.fromEntries(Object.entries(readJson(pauseFile()) ?? {}).filter(([, until]) => until > now));
/** When a limit ends, when the message says so in numbers: a Unix time or a full date. In ms, or null. */
export function resetIn(text, now = Date.now()) {
  const unix = /\b(1[5-9]\d{8}|2\d{9})\b/.exec(text), date = /\b20\d\d-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:?\d\d)/.exec(text);
  const at = unix ? Number(unix[1]) * 1000 : date ? Date.parse(date[0]) : NaN;
  return at > now && at < now + 35 * 86400000 ? at : null;
}
/** The end of the window that is used up, as T3 Code last saw it. */
const resetOf = (modelId) => {
  try {
    const q = readModels({ used: true }).find((m) => m.id === modelId)?.quota;
    return q && q.left <= 3 ? q.resetsAt ?? null : null;
  } catch { return null; }
};
/**
 * Skip a provider after it hits a limit: until the limit ends when that is known, otherwise for an hour, or a quarter of
 * one when it was only too many requests at once. Works for providers that never report how much is left.
 */
export function pause(modelId, { now = Date.now(), until = null, reason = "" } = {}) {
  const guess = now + (isLimit(reason) && /rate[ _-]?limit|too many requests|\b429\b/i.test(reason) ? 900000 : 3600000);
  fs.mkdirSync(home(), { recursive: true });
  fs.writeFileSync(pauseFile(), JSON.stringify({ ...paused(now), [modelId.split(":")[0]]: until ?? resetOf(modelId) ?? guess }));
}

/** Why a provider shows no number, in plain words. */
export function usageNote(p, now = Date.now()) {
  const u = p.usageLimits, id = p.instanceId;
  if (paused(now)[id]) return "Hit its limit. Others take over, or the run waits";
  if (u?.windows?.length) return null;
  if (u?.needsUsageAccess) return "Allow Usage access in T3's settings to see what's left";
  if (u?.unavailable?.reason === "probeFailed") return "T3 couldn't check what's left";
  if (u?.unavailable) return "This plan doesn't report a limit";
  return u ? "No limit reported" : "Your T3 version can't read this one yet";
}

/** Every model that can be used now. `local`: it runs on this computer, at that address. `used` adds those of providers at their limit, with when that ends as `until`. */
export function readModels({ dir = cacheDir(), now = Date.now(), used = false } = {}) {
  if (!fs.existsSync(dir)) throw new Error(`T3 Code's provider cache is missing: ${dir}`);
  const out = [], off = paused(now), mine = localProviders();
  for (const p of statuses(dir)) {
    const { instanceId } = p;
    if (!p.enabled || p.status === "disabled" || p.status === "error" || p.auth?.status === "unauthenticated") continue;
    if (off[instanceId] && !used) continue;
    for (const m of p.models ?? []) {
      const local = /opencode/i.test(p.driver ?? instanceId) ? mine[m.slug.split("/")[0]] : undefined;
      const opt = (m.capabilities?.optionDescriptors ?? []).find((o) => EFFORT_IDS.includes(o.id) && o.type === "select");
      out.push({
        id: `${instanceId}:${m.slug}`, instanceId, provider: p.displayName ?? p.name ?? instanceId, model: m.slug, name: m.name ?? m.slug, family: familyOf(m.slug),
        effortId: opt?.id ?? null, efforts: (opt?.options ?? []).map((o) => o.id),
        quota: quotaFor(p.usageLimits, m.slug, now), free: !!local || /-free$/.test(m.slug), ...(local && { local }), ...(off[instanceId] && { until: off[instanceId] }),
      });
    }
  }
  return out;
}
