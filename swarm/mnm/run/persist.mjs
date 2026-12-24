// Keeps a run going: why an agent stopped, when a limit ends, and what to do about a run that T3 Code has paused.
// All of it is plain code that decides. mnm-swarm.ts acts on it inside a run, watch.mjs from outside.
import { jsonLines, readText } from "../basics/files.mjs";
import { isLimit, readModels, resetIn } from "../models/providers.mjs";
import { kindOf, rank } from "../models/router.mjs";
import { note, runFile } from "./runs.mjs";

const MIN = 60000;
/** So long a first try waits for a manager's model at its limit before a worker's gets the job: a weaker one that fails costs more than a short wait. */
export const SOON = { medium: 15 * MIN, hard: 60 * MIN };
/** Waits when nobody says when a limit ends, and how long to leave a paused run alone before each try. */
export const BLIND = [15, 30, 60, 120, 240, 240].map((m) => m * MIN), AGAIN = [10, 60, 180].map((m) => m * MIN);

/** "14:00", or with the day when it isn't today. */
export function clock(until, now = Date.now()) {
  const d = new Date(until), time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date(now).toDateString() ? time : `${time} on ${d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}`;
}

/**
 * Why an agent came back without an answer. limit: its provider's limit. cut: T3 Code restarted or the computer slept.
 * "" is everything that going on would not help, and above all somebody whom the user stopped.
 * `error` is what T3 shows on the thread, `left` the percent left of the provider's limit, `took` and `allowed` are in ms.
 */
export function cause({ reason = "", error = "", left = null, took = 0, allowed = Infinity }) {
  if (/was stopped: interrupted/.test(reason) || /result did not fit/.test(reason)) return "";
  if (isLimit(reason) || isLimit(error)) return "limit";
  if (/was (stopped|cut short): cancelled/.test(reason)) return "cut";
  // Some AIs sit out a limit in the middle of their turn, until their time is up.
  if (/was not done after/.test(reason)) return left !== null && left <= 1 ? "limit" : took > allowed * 1.5 ? "cut" : "";
  return "";
}

/**
 * When an AI that may do this job is free again: { until, provider }, the first one that will be. `until` is null when
 * no provider says. Null when waiting won't help, because no AI is allowed to do it at all.
 */
export function freeAgain({ role, difficulty, config, exclude = [], models }, now = Date.now()) {
  // Whoever could do it if nothing were used up. The ranking lists a model once, so look up all providers that have it.
  const fit = rank({ role, difficulty, config, exclude, models: models.map((m) => ({ ...m, quota: null })) }).map((m) => m.model);
  const able = models.filter((m) => fit.includes(m.model) && config.providers[m.instanceId] !== false && !exclude.includes(m.id));
  const when = able.map((m) => {
    const short = m.quota && m.quota.left < config.quotaFloor[kindOf(role)];
    const until = Math.max(m.until ?? 0, short ? m.quota.resetsAt ?? Infinity : 0);
    return { provider: m.provider, until: Number.isFinite(until) && until > now ? until : null };
  }).sort((a, b) => (a.until ?? Infinity) - (b.until ?? Infinity));
  return when[0] ?? null;
}

/** Says once that the run waits, in a line for the panel. `until` in ms. */
export function sayWaiting(run, { until, why, plain, who }) {
  const last = jsonLines(readText(runFile(run))).findLast((e) => e.type === "wait");
  if (last?.state === "waiting" && last.plain === plain) return;
  note(run, { type: "wait", state: "waiting", until: new Date(until).toISOString(), why, ...(who && { who }), plain });
}
export function sayOver(run, plain = "Going on.") {
  const last = jsonLines(readText(runFile(run))).findLast((e) => e.type === "wait");
  if (last?.state === "waiting") note(run, { type: "wait", state: "over", plain });
}

/** When `step` began, in ms. The pulse names the step it speaks to, which begins nothing. */
const began = (run, step) => Date.parse(jsonLines(readText(runFile(run))).findLast((e) => e.type !== "pulse" && (e.step ?? e.job) === step)?.at ?? "");

/** `cause` for a real turn. Asks T3 for the thread's error, because the workflow is only told that it failed. */
export async function whyStopped({ run, step, turn, model, allowed }, t3) {
  let error = "";
  if (turn.thread?.threadId) {
    try { error = JSON.parse(await t3(["thread", "show", turn.thread.threadId, "--json"], { timeout: 30000 })).error ?? ""; } catch {}
  }
  error = typeof error === "string" ? error : JSON.stringify(error);
  const m = readModels({ used: true }).find((x) => x.id === model);
  const took = Date.now() - began(run, step);
  const why = cause({ reason: turn.reason, error, left: m?.quota?.left ?? null, took: took || 0, allowed });
  return { why, ...(why === "limit" && { until: resetIn(`${turn.reason} ${error}`) }), provider: m?.provider ?? model.split(":")[0], ...(why === "limit" && { reason: `${turn.reason} ${error}`.slice(0, 400) }) };
}

/** The first moment at which a provider that is used up, or at its limit, comes back. Null when none says. */
export function resetAfter(now = Date.now()) {
  let models = [];
  try { models = readModels({ used: true, now }); } catch {}
  const ends = models.flatMap((m) => [m.until, m.quota?.left <= 5 ? m.quota.resetsAt : null]).filter((t) => t > now);
  return ends.length ? Math.min(...ends) : null;
}

const PROGRESS = new Set(["said", "job", "gate", "plan", "phase", "end", "question"]);
/** How often a paused run was set going again without getting anywhere since. */
const triesOf = (events) => {
  let n = 0;
  for (const e of events) if (e.type === "resumed") n++; else if (PROGRESS.has(e.type)) n = 0;
  return n;
};

/** MnM gave up on it and nothing happened since: it stands still until the user does something. */
export const gaveUp = (events) => events.findLastIndex((e) => e.state === "gave up") > events.findLastIndex((e) => e.type === "resumed" || PROGRESS.has(e.type));
/** Until when a run said it waits, in ms, or 0. */
export const waitsUntil = (events) => {
  const last = events.findLast((e) => e.type === "wait");
  return last?.state === "waiting" ? Date.parse(last.until) : 0;
};

/**
 * What to do about a run that stands still: { act: "leave" | "wait" | "resume" | "give up", until?, plain? }.
 * `row` is how T3 lists it, `events` its log, `reset` when the limit that may hold it up ends (ms), if known.
 * Only a run that T3 itself paused is ever touched. One the user stopped is "cancelled", and stays that way.
 */
export function decideRun({ row, events, reset = null }, now = Date.now()) {
  if (row?.status !== "paused" || events.some((e) => e.type === "end")) return { act: "leave" };
  if (row.retired) return { act: "give up", plain: "This run was started by an older MnM and can't go on. Start it again." };
  const limit = isLimit(row.detail) || /No \w+ model is available/.test(row.detail ?? ""), tries = triesOf(events);
  const why = limit ? "Waiting for a limit to end" : "Something went wrong";
  // T3 tries a few times by itself.
  if (row.resumesAt) return { act: "wait", until: Date.parse(row.resumesAt), plain: `${why}, continues at ${clock(row.resumesAt, now)}.` };
  if (tries >= AGAIN.length) {
    return { act: "give up", plain: `MnM tried to go on ${tries} times and it didn't help, so this run stands still. The reason: ${String(row.detail ?? "unknown").slice(0, 300)}` };
  }
  const until = limit && reset > now ? reset + MIN : (Date.parse(row.updatedAt) || now) + AGAIN[tries];
  return until > now ? { act: "wait", until, plain: `${why}, continues at ${clock(until, now)}.` } : { act: "resume" };
}
