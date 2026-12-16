// The event log of each run, ~/.mnm/runs/<run>.jsonl. The panel shows it, and messages between parts travel through it.
import fs from "node:fs";
import path from "node:path";
import { home } from "./config.mjs";
import { jsonLines, readJson, readText } from "./files.mjs";

export const runsDir = () => path.join(home(), "runs");
export const runFile = (run) => path.join(runsDir(), `${run}.jsonl`);

/** The commit of MnM that is installed, so that its runs can be compared with those of later versions. */
export const version = () => readJson(path.join(home(), "app/installed.json"))?.commit ?? null;

/** Adds one event. Every event gets the time. */
export function note(run, event) {
  fs.mkdirSync(runsDir(), { recursive: true });
  fs.appendFileSync(runFile(run), JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n");
}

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
    return s?.project ? [{ project: s.project, goal: s.goal ?? "", at: fs.statSync(f).mtimeMs }] : [];
  }).sort((a, b) => b.at - a.at);
}
