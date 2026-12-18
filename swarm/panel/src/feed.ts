// The live view's words: who is at work now and what the team did lately, in plain words, out of the run's events. Pure.
import type { Orb } from "./cast";
import { plainLine, stateLabel } from "./plain";
import type { SwarmEvent } from "./types";

/** One thing somebody said or did. `i` is its place in the run, so each line keeps its key while new ones come in. */
export interface Heard {
  readonly i: number;
  readonly at: string;
  readonly who: string;
  /** The job or AI it belongs to, to match it with a seat. */
  readonly key: string;
  readonly model: string | null;
  readonly text: string;
  readonly look: "working" | "done" | "failed" | "said" | "info";
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** What one event says, or null when there is nothing worth a line. */
export function heardOf(e: SwarmEvent, i: number): Heard | null {
  const plain = str(e.plain);
  const line = (who: string, key: string, model: unknown, text: string, look: Heard["look"]): Heard | null =>
    text ? { i, at: e.at, who, key, model: str(model) || null, text, look } : null;
  switch (e.type) {
    case "said":
      return e.quiet ? null : line(e.who, e.who, e.model, plain || "Replied.", "said");
    case "thinking":
      return line(e.who, e.who, e.model, plain || (e.about ? `Looking into ${e.about}` : "Started thinking."), "working");
    case "job": {
      const state = String(e.state), who = e.label ?? e.job;
      const look = state === "done" ? "done" : state === "failed" ? "failed" : state === "working" || state === "retrying" ? "working" : "info";
      return line(who, e.job, e.model, plain || stateLabel(state), look);
    }
    case "gate":
      return line("Checks", "checks", null, plainLine(e), e.ok ? "done" : "failed");
    case "question":
      return e.state === "open" ? line("Question for you", "question", null, str(e.title) || "A question", "info") : null;
    case "phase":
    case "plan":
    case "end":
      return line("MnM", "mnm", null, plainLine(e), "info");
    default:
      return null;
  }
}

/** The last few lines, newest first. */
export function latest(events: ReadonlyArray<SwarmEvent>, n = 4): Heard[] {
  const out: Heard[] = [];
  for (let i = events.length - 1; i >= 0 && out.length < n; i--) {
    const h = heardOf(events[i]!, i);
    if (h) out.push(h);
  }
  return out;
}

/** Everybody at work now, with their latest line and since when they are at it. */
export function atWork(orbs: ReadonlyArray<Orb>, events: ReadonlyArray<SwarmEvent>) {
  const busy = orbs.filter((o) => o.name && (o.state === "working" || o.state === "retrying"));
  const all = events.map(heardOf);
  return busy.map((orb) => {
    const mine = all.filter((h): h is Heard => !!h && (h.key === orb.key || h.who === orb.name));
    const last = mine.at(-1) ?? null;
    // Since the first line of this stretch of work: the last one before it was done or failed.
    let since = last?.at ?? null;
    for (let k = mine.length - 1; k >= 0 && mine[k]!.look !== "done" && mine[k]!.look !== "failed"; k--) since = mine[k]!.at;
    return { orb, last, since };
  });
}

/** "12 s ago", "4 min ago", "3 h ago". */
export function ago(at: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(at)) / 1000));
  if (Number.isNaN(s)) return "";
  if (s < 5) return "just now";
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

/** How long, as a clock: "0:42", "12:05", "1:02:03". */
export function clock(since: string, now: number): string {
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  if (Number.isNaN(s)) return "";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
