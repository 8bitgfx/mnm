// What to say when a job doesn't start: the server's own advice as it is, anything else as the reason.
import { ApiError } from "./api";

const sentence = (text: string) => `${text}${/[.!?]$/.test(text) ? "" : "."}`;

/** A refusal says why, so the user can change something. Anything else is worth another try. */
export function whyNot(e: unknown): string {
  return e instanceof ApiError && e.status < 500 ? sentence(e.message) : "That didn't go through. Try again.";
}

export function whyNotStarted(e: unknown, what = "start"): string {
  if (e instanceof ApiError && e.advice) return e.message;
  const reason = e instanceof ApiError ? e.message.replace(/^Server error: /, "").trim() : "MnM doesn't answer";
  return sentence(`Couldn't ${what}: ${reason}`);
}
