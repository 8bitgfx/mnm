// Which endings are celebrated, and what the notification says. Pure: the sound, the notification and the confetti are in celebrate.ts and Party.tsx.
import { headline } from "./cast";
import { endedEarly } from "./ended";
import type { RunState } from "./reducer";

/**
 * A job really ended now, in front of the user: the panel saw it going on, and has not celebrated it before.
 * A reload, switching chats or jobs, and old jobs never get here.
 */
export const isNewEnd = (id: string, type: string | undefined, going: ReadonlySet<string>, celebrated: ReadonlyArray<string>) =>
  type === "end" && going.has(id) && !celebrated.includes(id);

/** How it ended, in the panel's own words. Only a job that went well gets confetti and the chime. */
export function outcomeOf(run: RunState): { title: string; text: string; happy: boolean } {
  const { title, sub } = headline(run, false);
  const goal = (run.goal ?? "").replace(/\s+/g, " ").trim();
  const short = goal.length > 90 ? `${goal.slice(0, 89).trimEnd()}…` : goal;
  return { title: `MnM: ${title}`, text: short ? `${short}\n${sub}` : sub, happy: run.ok === true && !endedEarly(run) };
}

/** Somebody who looks at the job on screen sees it end, and needs no notification. */
export const shouldNotify = (on: boolean, allowed: boolean, seen: boolean) => on && allowed && !seen;
