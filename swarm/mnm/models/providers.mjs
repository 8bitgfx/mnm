// Which models are usable right now and how much quota is left. Read from T3 Code's status cache: no AI, no network.
import fs from "node:fs";
import path from "node:path";
import { home, SPEEDS, t3Home } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { localProviders } from "./local.mjs";

const EFFORT_IDS = ["effort", "reasoningEffort", "thought_level", "variant"];
const FASTER = [[/ultra/i, "ultrafast"], [/super|turbo/i, "superfast"], [/fast|priority/i, "fast"]];
/**
 * The faster modes T3 Code offers for a model, slowest first: [{ speed, option }]. Claude and Cursor have a switch, Codex and Pi a
 * list of service tiers. `normal` is the option that says "not faster" out loud, where a list could have another default.
 */
export function speedsOf(descriptors = []) {
  const found = [];
  let normal = null;
  for (const d of descriptors) {
    if (d.id === "fastMode" && d.type === "boolean") found.push({ speed: "fast", option: { id: d.id, value: true } });
    if (d.id !== "serviceTier" || d.type !== "select") continue;
    for (const o of d.options ?? []) {
      const speed = FASTER.find(([re]) => re.test(`${o.id} ${o.label ?? ""}`))?.[1];
      if (speed) found.push({ speed, option: { id: d.id, value: o.id } });
      else if (o.id === "default") normal = { id: d.id, value: o.id };
    }
  }
  return { speeds: found.sort((a, b) => SPEEDS.indexOf(a.speed) - SPEEDS.indexOf(b.speed)), normal };
}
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

/** Percent left in one window. T3 Code's last look may be older than the window itself: once it has started over, it is full. */
export const leftIn = (w, now = Date.now()) => (Date.parse(w.resetsAt) <= now ? 100 : 100 - w.usedPercent);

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
    const left = leftIn(w, now);
    // Percent of the window still to come, so "10% left, resets in an hour" isn't treated as a crisis.
    const ahead = resetsAt && w.windowDurationMins
      ? Math.min(100, Math.max(0, ((resetsAt - now) / (w.windowDurationMins * 60000)) * 100)) : null;
    if (!worst || left < worst.left) worst = { left, ahead, label: w.label, ...(resetsAt > now && { resetsAt }) };
  }
  return worst;
}

const LIMIT = [
  /\b(hit|reached) your (?:(?!context|output|input|tokens?\b|turns?\b|retry|window)[\w-]+ ){0,3}limit\b/i, // not one of a single answer, such as its context. Claude: "You've hit your weekly limit", "... your 5-hour limit", "... your Fable limit"
  /usage[ _-]?limit|rate[ _-]?limit|too many requests|(?<!\.\w{1,5}:|\bline )\b429\b(?!:\d)/i, // 429 as an answer of a server, not as a place in a file (app.js:429:3)
  /quota (exceeded|reached|exhausted)|exceeded your .*quota|insufficient (credits|balance|quota)|out of credits/i,
];
export const isLimit = (reason) => LIMIT.some((re) => re.test(String(reason ?? "")));

const pauseFile = () => path.join(home(), "paused.json");
/** Providers that said "limit reached" lately, as { instanceId: until (ms) }. A limit of one kind of model is under "instanceId:kind", such as "claude:fable". */
export const paused = (now = Date.now()) =>
  Object.fromEntries(Object.entries(readJson(pauseFile()) ?? {}).filter(([, until]) => until > now));
/** Until when this model is skipped, by its provider's limit or its own. Undefined when it isn't. */
const pausedFor = (off, instanceId, slug) => {
  const ends = [off[instanceId], ...token(slug).split("_").map((word) => off[`${instanceId}:${word}`])].filter(Boolean);
  return ends.length ? Math.max(...ends) : undefined;
};

/** What the clock in `zone` shows at `t`, written as if it were UTC. Without a zone: this computer's clock. */
function wallAt(t, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
    .formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const RESETS = /\bresets (?:([a-z]{3})[a-z]* (\d{1,2}),? (?:at )?)?(\d{1,2})(?::(\d\d))? ?([ap])m\b(?: \(([\w+/-]+)\))?/i;
/** Claude's own words: "resets 6am (Europe/Paris)", or with the day when that isn't within 24 hours: "resets Nov 16, 6am (Europe/Paris)". */
function resetsAt(text, now) {
  const m = RESETS.exec(text), month = m?.[1] ? MONTHS.indexOf(m[1].toLowerCase()) : null;
  if (!m || month === -1) return null;
  try {
    const here = new Date(wallAt(now, m[6])), hour = (Number(m[3]) % 12) + (m[5].toLowerCase() === "p" ? 12 : 0), year = here.getUTCFullYear();
    const on = (y, mo, d) => {
      const wall = Date.UTC(y, mo, d, hour, Number(m[4] ?? 0));
      const near = wall - (wallAt(wall, m[6]) - wall); // the zone's distance to UTC, taken twice: the clocks may change in between
      return wall - (wallAt(near, m[6]) - near);
    };
    if (month !== null) { const at = on(year, month, Number(m[2])); return at < now - 180 * 86400000 ? on(year + 1, month, Number(m[2])) : at; }
    const today = on(year, here.getUTCMonth(), here.getUTCDate()), at = today > now ? today : on(year, here.getUTCMonth(), here.getUTCDate() + 1);
    // A 5-hour limit, or "session limit", never ends later than that, so this one is over already.
    return /\b(5-hour|session) limit\b/i.test(text) && at > now + 5 * 3600000 + 60000 ? null : at;
  } catch { return null; } // a zone this computer doesn't know
}
/** When a limit ends, when the message says so: a Unix time, a full date, or a time on the clock. In ms, or null. */
export function resetIn(text, now = Date.now()) {
  const unix = /\b(1[5-9]\d{8}|2\d{9})\b/.exec(text), date = /\b20\d\d-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:?\d\d)/.exec(text);
  const at = unix ? Number(unix[1]) * 1000 : date ? Date.parse(date[0]) : resetsAt(text, now);
  return at && at > now && at < now + 35 * 86400000 ? at : null;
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
 * "You've hit your Fable limit" is about that model alone: the provider's others go on.
 */
export function pause(modelId, { now = Date.now(), until = null, reason = "" } = {}) {
  const guess = now + (isLimit(reason) && /rate[ _-]?limit|too many requests|\b429\b/i.test(reason) ? 900000 : 3600000);
  const at = modelId.indexOf(":"), kind = /\b(?:hit|reached) your (\w+) limit\b/i.exec(reason)?.[1].toLowerCase();
  const who = modelId.slice(0, at) + (kind && token(modelId.slice(at + 1)).split("_").includes(kind) ? `:${kind}` : "");
  fs.mkdirSync(home(), { recursive: true });
  const off = paused(now), known = until ?? resetOf(modelId);
  // Jobs side by side report one limit after another: a guess never shortens a pause already set.
  fs.writeFileSync(pauseFile(), JSON.stringify({ ...off, [who]: known ?? Math.max(guess, off[who] ?? 0) }));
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
  if (!fs.existsSync(dir)) throw new Error(`T3 Code isn't on this computer, or it was never opened: open it and sign in to an AI there. (Looked in ${dir})`);
  const out = [], off = paused(now), mine = localProviders();
  for (const p of statuses(dir)) {
    const { instanceId } = p;
    if (!p.enabled || p.status === "disabled" || p.status === "error" || p.auth?.status === "unauthenticated") continue;
    if (off[instanceId] && !used) continue;
    for (const m of p.models ?? []) {
      const until = pausedFor(off, instanceId, m.slug);
      if (until && !used) continue;
      const local = /opencode/i.test(p.driver ?? instanceId) ? mine[m.slug.split("/")[0]] : undefined;
      const opt = (m.capabilities?.optionDescriptors ?? []).find((o) => EFFORT_IDS.includes(o.id) && o.type === "select");
      const { speeds, normal } = speedsOf(m.capabilities?.optionDescriptors);
      out.push({
        id: `${instanceId}:${m.slug}`, instanceId, provider: p.displayName ?? p.name ?? instanceId, model: m.slug, name: m.name ?? m.slug, family: familyOf(m.slug),
        effortId: opt?.id ?? null, efforts: (opt?.options ?? []).map((o) => o.id),
        quota: quotaFor(p.usageLimits, m.slug, now), free: !local && /-free$/.test(m.slug), ...(local && { local }), ...(until && { until }), ...(speeds.length && { speeds }), ...(normal && { normal }),
      });
    }
  }
  return out;
}
