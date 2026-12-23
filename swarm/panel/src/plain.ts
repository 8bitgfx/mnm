// Plain-mode wording. Everything here treats server text as plain strings.
import type { SwarmEvent } from "./types";

const PHASE_LABEL: Record<string, string> = {
  questions: "Asking questions",
  plan: "Planning",
  build: "Building",
  join: "Putting the pieces together",
  test: "Testing",
  review: "Reviewing",
  done: "Done",
};

export const phaseLabel = (phase: string | null): string =>
  phase ? (PHASE_LABEL[phase] ?? phase) : "Not started";

const STATE_LABEL: Record<string, string> = {
  working: "working",
  retrying: "trying again",
  done: "done",
  failed: "failed",
  idle: "waiting",
};
export const stateLabel = (state: string): string => STATE_LABEL[state] ?? state;

const STANCE_VERB: Record<string, string> = {
  agree: "agrees with",
  dispute: "disagrees with",
  refine: "refines the idea of",
};
export const stanceVerb = (stance: string) => STANCE_VERB[stance] ?? stance;

const NO_ANSWER = "No answer came, so the team decides.";
/** The time was up, so "You decide" is not what the user said. Older logs only have the sentence. */
export const noAnswer = (e: SwarmEvent) => e.type === "question" && (e.unanswered === true || e.plain === NO_ANSWER);

/** Short label used when the server sent no `plain` text. */
export function fallbackLabel(e: SwarmEvent): string {
  switch (e.type) {
    case "start":
      return "Run started";
    case "phase":
      return phaseLabel(e.phase);
    case "said":
      return `${e.who} replied`;
    case "thinking":
      return `${e.who} is thinking`;
    case "debate":
      return `${e.from} ${stanceVerb(e.stance)} ${e.to}`;
    case "question":
      return e.title ?? "A question";
    case "plan":
      return `Plan ready, ${e.lanes?.length ?? 0} parts`;
    case "job":
      return `${e.label ?? e.job}: ${stateLabel(String(e.state))}`;
    case "gate":
      return `${e.name} ${e.ok ? "passed" : "failed"}`;
    case "cards":
    case "checks":
    case "thread":
    case "saved":
    case "recall":
      return "";
    case "wait":
      return e.state === "over" ? "Going on" : "Waiting";
    case "resumed":
      return "Going on";
    case "rule":
      return `Remembered: ${e.text}`;
    case "steer":
      return `${e.from} told ${e.to}: ${e.text}`;
    case "simple":
      return "In plain words";
    case "report":
      return e.final ? "The report is ready." : "A report on the work so far is ready.";
    case "reply":
      return e.text;
    case "end":
      return e.ok ? "Finished" : "Stopped with problems";
  }
}

/** All of it: whoever shows it folds what is long. */
export function plainLine(e: SwarmEvent): string {
  const p = typeof e.plain === "string" ? e.plain.trim() : "";
  return p || fallbackLabel(e);
}

const field = (e: SwarmEvent, key: string) => {
  const v = e.type === "said" && typeof e.text === "object" && e.text ? (e.text as Record<string, unknown>)[key] : null;
  return typeof v === "string" ? v : null;
};
/** The Questioner's talk with the Lead: who speaks to whom, and the question an answer belongs to. Null for everything else. */
export function talkOf(events: ReadonlyArray<SwarmEvent>, i: number): { to: string; question?: string } | null {
  const e = events[i];
  if (e?.type !== "said" || e.quiet) return null;
  if (e.who === "Questioner" && field(e, "question")) return { to: "Lead" };
  if (e.who !== "Lead" || !field(e, "answer")) return null;
  const asked = events.slice(0, i).findLast((x) => x.type === "said" && x.who === "Questioner" && !x.quiet && field(x, "question"));
  return asked ? { to: "Questioner", question: field(asked, "question")! } : null;
}

/** A remark in a debate, with what was really said. Null when the Questioner just said the same himself. */
export function debateText(e: SwarmEvent, before: ReadonlyArray<SwarmEvent>): string | null {
  if (e.type !== "debate") return null;
  const line = plainLine(e), text = typeof e.text === "string" ? e.text.trim() : "";
  if (e.from === "Questioner" && text && before.some((x) => field(x, "weak") === text && !field(x, "question"))) return null;
  return ownWords(e) ?? line;
}

/** What an AI said to another one, in its own words. Who to whom is above it already, so MnM's line about it ("The Lead changed…") would only say it again, about them. */
export function ownWords(e: SwarmEvent): string | null {
  const text = e.type === "debate" && typeof e.text === "string" ? e.text.trim() : "";
  return text || null;
}

/** "14:02" for today, else "12 Dec". Empty when nobody knows. */
export function when(at: string | null | undefined, now = Date.now()): string {
  const d = new Date(at ?? NaN);
  if (Number.isNaN(d.getTime())) return "";
  if (d.toDateString() === new Date(now).toDateString()) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(now - d.getTime() > 300 * 864e5 && { year: "numeric" }) });
}

/** Whole minutes or hours, for a result. */
export const roughly = (seconds: number) => formatDuration(seconds).replace(/ \d+s$/, "");

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, "0")}s`;
  return `${sec}s`;
}
