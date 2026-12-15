// What Settings says about a report on MnM. What happens to it depends on the choice "Let agents improve MnM". Pure.
import type { Contribute, Report } from "./types";

/** Only a finished one, past the privacy check, can be sent, and only while sending is on. */
export const canSend = (r: Report, mode: Contribute) => !!r.print && !r.stopped && mode !== "off";

export function stateOf(r: Report, mode: Contribute): string {
  if (r.state === "sent") return "Sent";
  if (r.state === "known") return "On GitHub already";
  if (r.stopped) return "Stays here: it may have something private in it";
  if (mode === "off") return "Only on this computer";
  if (r.state === "fixing") return "Agents are fixing it";
  if (r.state !== "ready") return "Noted. MnM looks at it when no job is running";
  return mode === "auto" && !r.why.length ? "Will be sent by itself" : "Waits for your yes";
}

export const NOTED: Record<Contribute, string> = {
  off: "Noted. It stays on this computer.",
  ask: "Noted. You see it here before anything is sent.",
  auto: "Noted. It is sent by itself, unless something in it may be private.",
};

/** After "Send it": somebody else may have reported the same. */
export const sentText = (items: ReadonlyArray<Report>, id: string) =>
  items.find((r) => r.id === id)?.state === "known" ? "It was on GitHub already, so nothing was sent." : "Sent.";
