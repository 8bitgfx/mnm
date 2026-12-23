// Going on with a finished run: what it hands to the run that continues it, so the user can say "wait, but..." without starting from nothing.
import { look } from "./follow.mjs";
import * as N from "../memory/notes.mjs";
import { formatLead } from "../reports/outcome.mjs";

const list = (title, xs) => (xs?.length ? `\n## ${title}\n${xs.map((x) => `- ${x}`).join("\n")}\n` : "");
/** What the notebook has from that run, apart from its goal and the user's rules: those come anyway. */
const SKIP = new Set(["goal", "rule"]);

/** Everything the earlier run knew at its end, as notes for the next one. */
export function carried(run, { start, end }) {
  const a = end.answer, root = start.project;
  let book = [];
  try { book = root ? N.own(root).filter((n) => !SKIP.has(n.kind) && (n.runs ?? [n.run]).includes(run)) : []; } catch {}
  const came = a
    ? `${a.decision}\n\n${a.why}${a.bestLead ? `\n\nPromising lead (${a.bestLead.strength}): ${formatLead(a.bestLead)}` : ""}\n${list("The claims it stood on", a.claims?.map((c) => `[${c.mark ?? c.state}] ${c.text} (${c.how})`))}${list("Not chosen", a.rejected?.map((r) => `${r.option}: ${r.why}`))}`
    : `${end.summary ?? ""}\n${end.branch ? `\nIts work is on the branch ${end.branch}. Nothing was merged.\n` : ""}${list("Checks", end.checks)}`;
  return `# This goes on from an earlier MnM run (${run}, ${String(end.at ?? start.at ?? "").slice(0, 10)})
The user saw how it ended and wants to go on from there with what is new. Build on it; don't start again from nothing, and don't take it as proven where it says it wasn't.

## What it was asked
${start.goal ?? ""}

## What came out${end.ok ? "" : " (not everything held or was finished)"}
${came}${list("Left open", [...(a?.unsure ?? []), ...(end.unfinished ?? []), ...(end.openFindings ?? []), ...(end.unproven ?? [])])}${list("Next steps it named", a?.next)}${list("Notes", end.notes)}${
  list("What it wrote in the project's notebook", book.map((n) => `[${N.KINDS[n.kind]}${n.end ? `, ${N.ENDS[n.end]}` : ""}, ${n.id}] ${n.text}${n.why ? ` Why: ${n.why}` : ""}`))}`;
}

/**
 * The input of the run that goes on from `run` (launch.mjs takes it, after `options` were checked): the same project, mode and chat, the new words as its goal, and the earlier run in its notes.
 * `what`: what is new, in the user's or their agent's words. `notes`: more the agent knows. Throws when the run can't be continued.
 */
export function goOn(run, { what, notes = "" }) {
  const was = look(run);
  if (!was.start?.project) throw Object.assign(new Error("This run has no project, so there is nothing to go on from"), { status: 409 });
  if (!was.end) throw Object.assign(new Error(`This run is still going. Pass what is new on with: tell ${run} "<message>"`), { status: 409 });
  const words = String(what ?? "").trim();
  if (!words) throw Object.assign(new Error("Say what is new: what the team should go on with"), { status: 400 });
  const first = String(was.start.goal ?? "").split("\n")[0];
  return {
    project: was.start.project,
    goal: `${words}\n\n(This goes on from the earlier run ${run}, which was asked: ${N.flat(first, 300)})`,
    options: { mode: was.start.mode === "plan" ? "plan" : "build", ...(was.start.straight && { straight: true }) },
    notes: [carried(run, was), notes.trim()].filter(Boolean).join("\n\n# What the user's agent adds\n"),
    parent: run, ...(was.start.thread && { thread: was.start.thread }),
  };
}
