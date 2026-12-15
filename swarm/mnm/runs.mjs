// The event log of each run, ~/.mnm/runs/<run>.jsonl. The panel shows it, and messages between parts travel through it.
import fs from "node:fs";
import path from "node:path";
import { home } from "./config.mjs";
import { jsonLines, readText } from "./files.mjs";

export const runsDir = () => path.join(home(), "runs");
export const runFile = (run) => path.join(runsDir(), `${run}.jsonl`);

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
