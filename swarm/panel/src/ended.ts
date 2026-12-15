// Why a run ended before it was finished, in words for the user. Pure.
import type { RunState } from "./reducer";

export interface Ended {
  readonly title: string;
  readonly text: string;
}

/** Null while it runs, and when it went through all its steps. */
export function endedEarly(run: RunState): Ended | null {
  if (!run.endedAt || run.finished || run.ok || run.end?.answer) return null;
  const why = typeof run.end?.summary === "string" ? run.end.summary.trim() : "";
  if (why === "Cancelled from the Swarm Inspector") return { title: "Stopped", text: "You stopped this job." };
  if (why === "Stopped from the command line") return { title: "Stopped", text: "This job was stopped from the command line." };
  const own = /^You stopped it:\s*(.+)$/s.exec(why)?.[1];
  if (own) return { title: "Stopped", text: `You stopped this job. The reason was: ${own}` };
  const bare = !why || why === run.end?.outcome || /^(failed|stopped|cancelled)$/i.test(why);
  if (bare && /cancelled/i.test(run.end?.outcome ?? why)) return { title: "Stopped", text: "This job was stopped in T3 Code." };
  return { title: "Why it stopped", text: bare ? "It ended without giving a reason." : why };
}
