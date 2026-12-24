// What Settings says about a report on MnM, and what can be done with it. Pure.
import type { Contribute, Report } from "./types";

/** Only a finished one, past the privacy check, can be sent, and only while sending is on. */
export const canSend = (r: Report, mode: Contribute) => !!r.print && !r.stopped && mode !== "off";

/** One AI plans and one builds: only with a click, and only while improving MnM is on. */
export const canFix = (r: Report, mode: Contribute) => !!r.fixable && mode !== "off";
export const FIX_COST = "Fix this: one AI plans it and one builds it, with your AI quota, and MnM's tests run on this computer.";

export function stateOf(r: Report, mode: Contribute): string {
  const times = `${(r.seen ?? 1) > 1 ? `Seen ${r.seen} times. ` : ""}${r.minutes ? `Cost ${r.minutes} minutes. ` : ""}`;
  if (r.state === "sent") return "Sent";
  if (r.state === "known") return "On GitHub already";
  if (r.state === "fixing") return "Being fixed";
  if (r.stopped) return `${times}Stays here: it may have something private in it`;
  if (mode === "off") return `${times}Only on this computer`;
  if (r.state !== "ready") return `${times}Noted`;
  return r.diff ? "Fixed. Read the change, then send it" : `${times}Waits for you`;
}

export const NOTED: Record<Contribute, string> = {
  off: "Noted. It stays on this computer.",
  ask: "Noted. Nothing is fixed or sent before you say so.",
};

/** After "Send it": somebody else may have reported the same. */
export const sentText = (items: ReadonlyArray<Report>, id: string) =>
  items.find((r) => r.id === id)?.state === "known" ? "It was on GitHub already, so nothing was sent." : "Sent.";
