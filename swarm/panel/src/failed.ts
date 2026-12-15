// What to say when a job doesn't start: the server's own advice as it is, anything else as the reason.
import { ApiError } from "./api";

export function whyNotStarted(e: unknown, what = "start"): string {
  if (e instanceof ApiError && e.advice) return e.message;
  const reason = e instanceof ApiError ? e.message.replace(/^Server error: /, "").trim() : "MnM doesn't answer";
  return `Couldn't ${what}: ${reason}${/[.!?]$/.test(reason) ? "" : "."}`;
}
