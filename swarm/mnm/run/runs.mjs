// The event log of each run, ~/.mnm/runs/<run>.jsonl. The panel shows it, and messages between parts travel through it.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { jsonLines, readJson, readText } from "../basics/files.mjs";
import { during } from "../computer/halt.mjs";

export const runsDir = () => path.join(home(), "runs");
export const runFile = (run) => path.join(runsDir(), `${run}.jsonl`);

/** The commit of MnM that is installed, so that its runs can be compared with those of later versions. */
export const version = () => readJson(path.join(home(), "app/installed.json"))?.commit ?? null;

/** Adds one event. Every event gets the time. */
export function note(run, event) {
  fs.mkdirSync(runsDir(), { recursive: true });
  fs.appendFileSync(runFile(run), JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n");
}

/**
 * One step of a run, done once in this program. Each time an agent somewhere in the run is ready, T3 cuts off the steps
 * that are still going and starts them again. The first one can't be cut off: a second next to it would check and merge the
 * same copy twice, and find nothing left to merge. So whoever asks again gets the first one's result.
 */
const steps = (globalThis[Symbol.for("mnm.steps")] ??= new Map());
export function once(run, name, f) {
  const of = steps.get(run) ?? steps.set(run, new Map()).get(run);
  if (!of.has(name)) {
    const p = Promise.resolve().then(() => during(run, f));
    of.set(name, p);
    p.catch(() => of.delete(name)); // a run that is resumed tries it again
  }
  return of.get(name);
}
export const forget = (run) => steps.delete(run);

/** A quiet time this long before an AI goes on where it was cut off means that the computer slept or T3 Code was closed. */
const NAP = 20 * 60000;
/** When nobody worked because the computer was off or T3 Code closed: [[from, to]] in milliseconds. One such night counted as 41 hours of review. */
export function asleep(events) {
  const at = (Array.isArray(events) ? events : []).filter((e) => e?.at);
  return at.flatMap((e, i) => {
    const from = Date.parse(at[i - 1]?.at), to = Date.parse(e.at);
    return /Goes on where it was cut off\.$/.test(e.plain ?? "") && to - from >= NAP ? [[from, to]] : [];
  });
}

/**
 * Where a run's time went: minutes from each phase to the next, such as { plan: 4.2, build: 31, test: 9.5 }. A phase that
 * comes back (two test rounds) is added up. So that one build can be compared with the next.
 */
export function tookOf(events, end = Date.now()) {
  const off = asleep(events), rest = (from, to) => off.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);
  const phases = (Array.isArray(events) ? events : []).filter((e) => e?.type === "phase" && e.at);
  const endMs = typeof end === "number" ? end : Date.parse(end), out = {};
  phases.forEach((p, i) => {
    const next = i + 1 < phases.length ? Date.parse(phases[i + 1].at) : endMs, minutes = (next - Date.parse(p.at) - rest(Date.parse(p.at), next)) / 60000;
    if (p.phase && p.phase !== "done" && Number.isFinite(minutes)) out[p.phase] = Math.round(((out[p.phase] ?? 0) + Math.max(0, minutes)) * 10) / 10;
  });
  return out;
}
export const took = (run, end = Date.now()) => tookOf(jsonLines(readText(runFile(run))), end);

/** Messages between parts, oldest first: for one lane, or all of them. */
export function board(run, lane) {
  const sent = jsonLines(readText(runFile(run))).filter((e) => e.type === "debate" && e.lanes && (!lane || e.lanes.includes(lane)));
  return [...new Set(sent.map((e) => `${e.from}: ${e.text}`))];
}

/** The folders of every project MnM has worked on, the newest first. */
export function projects() {
  let logs = [];
  try { logs = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")).map((f) => path.join(runsDir(), f)); } catch {}
  return logs.flatMap((f) => {
    const s = jsonLines(readText(f).split("\n", 5).join("\n")).find((e) => e.type === "start");
    return s?.project ? [{ run: path.basename(f, ".jsonl"), project: s.project, goal: s.goal ?? "", at: fs.statSync(f).mtimeMs }] : [];
  }).sort((a, b) => b.at - a.at);
}
