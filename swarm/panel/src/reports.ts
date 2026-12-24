// What the screen "Problems with MnM" says about each problem, in which group it is, and what can be done with it. Pure.
import { when } from "./plain";
import type { Contribute, Report, Reports } from "./types";

/** Only a finished one, past the privacy check, can be sent, and only while sending is on. */
export const canSend = (r: Report, mode: Contribute) => !!r.print && !r.stopped && mode !== "off";

/** One AI plans and one builds: only with a click, and only while improving MnM is on. */
export const canFix = (r: Report, mode: Contribute) => !!r.fixable && mode !== "off";
export const FIX_COST = "Fix this: one AI plans it and one builds it, with your AI quota, and MnM's tests run on this computer.";

const OVER = ["sent", "known"];
export type Place = "waits" | "fixing" | "soon" | "sent" | "here";
/** Which group a problem is in. With Auto these wait for the user: a finished fix, what may be private, and what was noted before Auto was chosen. */
export function placeOf(r: Report, mode: Contribute): Place {
  if (OVER.includes(r.state)) return "sent";
  if (r.state === "fixing") return "fixing";
  if (mode === "off" || r.stopped) return "here";
  if (r.state === "ready" && (mode === "ask" || (r.waits ?? (!!r.diff || r.why.length > 0)))) return "waits";
  return mode === "auto" ? "soon" : "here";
}
export const PLACES: ReadonlyArray<{ id: Place; name: string }> = [
  { id: "waits", name: "Waits for you" },
  { id: "fixing", name: "Being fixed" },
  { id: "soon", name: "Will be sent by itself" },
  { id: "sent", name: "Sent" },
  { id: "here", name: "Only on this computer" },
];
/** The groups that have something in them, in the order they are shown. */
export const grouped = (items: ReadonlyArray<Report>, mode: Contribute) =>
  PLACES.map((p) => ({ ...p, items: items.filter((r) => placeOf(r, mode) === p.id) })).filter((p) => p.items.length > 0);
/** How many wait for the user: the number beside the screen's name. */
export const waitingFor = (reports: Reports | null, mode: Contribute) => (reports?.items ?? []).filter((r) => placeOf(r, mode) === "waits").length;

/** The problem as a short headline: its first sentence, without ids, files and commands. The whole text is in the details. */
export function headOf(text: string): string {
  const plain = text
    .replace(/`+/g, "")
    .replace(/\b(?:mnm swarm|kit) ([a-z]+)\b/g, "MnM's $1 command")
    .replace(/\b(?:run |job )?\d{4}-\d\d-\d\dT[\w:.-]+/g, "a job")
    .replace(/(?:[A-Za-z]:)?(?:[\w.~-]*[\\/])+[\w.-]+|\b[\w-]+\.(?:mjs|js|tsx?|py|json|md|css|html|sh)\b/g, "a file")
    .replace(/\s*\((?=[^)]*\d)[0-9a-f]{7,40}\)|\b(?=[a-f]*\d)[0-9a-f]{7,40}\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const first = (/^.*?[.!?](?=\s|$)/.exec(plain)?.[0] ?? plain).replace(/[.;:,]$/, "");
  const cut = first.length <= 90 ? first : `${first.slice(0, 90).replace(/\s+\S*$/, "")}…`;
  return cut.charAt(0).toUpperCase() + cut.slice(1);
}

/** The line under the headline: why it is where it is. */
export function stateOf(r: Report, mode: Contribute): string {
  if (r.state === "sent") return `Sent ${when(r.sentAt)}`.trim();
  if (r.state === "known") return "Somebody had reported it already";
  if (r.state === "fixing") return "An AI works on it. You see it as a job";
  const times = `${r.back ? "Came back after a fix. " : ""}${(r.seen ?? 1) > 1 ? `Seen ${r.seen} times. ` : ""}${r.minutes ? `Cost ${r.minutes} minutes. ` : ""}`;
  if (r.stopped) return `${times}It may have something private in it, so it is never sent`;
  if (mode === "off") return times.trim() || "Noted";
  if (r.state !== "ready") return `${times}Is being checked for private things`;
  if (r.diff) return "The fix is ready. A change to MnM only goes with your yes";
  if (r.why.length) return `${times}Please check it: there may be something private in it`;
  if (mode === "auto" && r.waits) return `${times}It is from before you chose Auto`;
  return times.trim() || (mode === "auto" ? "Is read for private things first" : "Ready to send");
}

/** After "Note": what happens with it now. */
export const NOTED: Record<Contribute, string> = {
  auto: "Thank you. MnM checks it for private things and then sends it by itself.",
  ask: "Thank you. It is on the list below. Nothing is sent before you say so.",
  off: "Noted. It stays on this computer.",
};

/** One line about the fixes of earlier problems, or null when there were none. */
export function heldLine(held: Reports["held"]): string | null {
  if (!held?.length) return null;
  const n = (state: string) => held.filter((h) => h.state === state).length, back = n("came back"), good = n("held");
  return [`${held.length} earlier ${held.length === 1 ? "problem was" : "problems were"} fixed`, good && `${good} stayed away since`, back && `${back} came back`, !good && !back && "too early to say if for good"].filter(Boolean).join(", ");
}
export const HELD: Record<string, string> = { held: "Stayed away since", "came back": "Came back after the fix", "too early": "Too early to say if it stays away" };
