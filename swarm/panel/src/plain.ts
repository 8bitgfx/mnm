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

export function textOf(value: unknown, max = 4000): string {
  let out = "";
  if (typeof value === "string") out = value;
  else if (value == null) out = "";
  else if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    const pick = o.text ?? o.summary ?? o.message ?? o.result;
    out = typeof pick === "string" ? pick : safeJson(value);
  } else out = String(value);
  return out.length > max ? `${out.slice(0, max)}...` : out;
}

export function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? "";
  } catch {
    return "";
  }
}

const STANCE_VERB: Record<string, string> = {
  agree: "agrees with",
  dispute: "disagrees with",
  refine: "refines the idea of",
};
export const stanceVerb = (stance: string) => STANCE_VERB[stance] ?? stance;

const oneLine = (v: string, max = 140) => {
  const t = v.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}...` : t;
};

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
    case "end":
      return e.ok ? "Finished" : "Stopped with problems";
  }
}

export function plainLine(e: SwarmEvent): string {
  const p = typeof e.plain === "string" ? e.plain.trim() : "";
  return oneLine(p || fallbackLabel(e));
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, "0")}s`;
  return `${sec}s`;
}
