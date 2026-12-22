// One short line for each step of a run, for when it is tapped: what that step did, in plain words. Pure.
import { modelName } from "./brands";
import type { Milestone } from "./milestones";
import { roughly } from "./plain";
import { proofOf } from "./proofs";
import type { RunState } from "./reducer";
import { listed } from "./testnames";
import type { SwarmEvent } from "./types";

/** The first sentence of what somebody wrote, without markdown. */
export function firstSentence(text: unknown, most = 160): string {
  if (typeof text !== "string") return "";
  const plain = text
    .replace(/^#+ .*$/gm, "")
    .replace(/[`*_]+/g, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  const one = /^.+?[.!?](?=\s|$)/.exec(plain)?.[0] ?? plain;
  return one.length > most ? `${one.slice(0, most - 1).trimEnd()}…` : one;
}

const SAYS: Record<string, string> = {
  "Goal questioned": "An AI asked what you really want, before anything was built.",
  "Question examined": "An AI questioned the question, to find what it really asks.",
  "Existing work looked up": "An AI looked for what is already known or built about this.",
  "Answer written": "The Lead wrote the answer and the reasons it stands on.",
  "Tested by another AI": "Another AI tried to prove the answer wrong.",
  "Answer settled": "The answer was settled after the test.",
  "Parts joined": "All the parts were put together into one piece of work.",
  "Reviewed by someone else": "An AI that didn't build it read the work, looking for mistakes.",
};
/** Who did a step of plan mode, so their own words can follow. */
const WHO: Record<string, string | RegExp> = {
  "Goal questioned": "Questioner", "Question examined": "Questioner", "Existing work looked up": /^(Helper|Scout)$/, "Answer written": "Lead", "Tested by another AI": /^(Checker|Referee)$/, "Reviewed by someone else": /^(Checker|Reviewer)$/,
};

export function stepNote(m: Milestone, run: RunState, events: ReadonlyArray<SwarmEvent>): string {
  if (m.state === "todo") return run.endedAt ? "This step didn't happen." : "Not started yet.";
  if (m.label === "Plan made") {
    const lanes = run.lanes.map((l) => l.title ?? l.id);
    return lanes.length ? `The Lead split the work into ${lanes.length === 1 ? "one part" : `${lanes.length} parts`}: ${listed(lanes)}.` : "The Lead made a plan.";
  }
  if (m.label === "All checks run on the whole") return proofOf(events).summary;
  if (m.part === "build") {
    // As milestones.ts matches them: by the task's title, or by its id when the job got another name.
    const ids = run.lanes.flatMap((l) => (l.tasks ?? []).filter((t) => t.title === m.label && t.id).map((t) => t.id));
    const job = run.jobs.findLast((j) => j.label === m.label) ?? run.jobs.findLast((j) => ids.includes(j.id));
    if (!job) return "Not started yet.";
    const tries = new Set(events.flatMap((e) => (e.type === "job" && e.job === job.id && e.step ? [e.step] : []))).size;
    const who = `${modelName(job.model)} ${job.status === "done" ? "built it" : job.status === "failed" ? "tried it" : "is on it"}${job.seconds && job.status !== "working" ? ` in ${roughly(job.seconds)}` : ""}${tries > 1 ? `, on try ${tries}` : ""}.`;
    const said = firstSentence(job.text) || firstSentence(job.plain);
    return said ? `${who} ${job.status === "failed" ? "Why it failed: " : ""}${said}` : who;
  }
  const who = WHO[m.label];
  const own = who ? firstSentence(run.said.findLast((s) => (typeof who === "string" ? s.who === who : who.test(s.who)) && s.ok !== false)?.plain) : "";
  return [SAYS[m.label] ?? "", own ? `“${own}”` : ""].filter(Boolean).join(" ");
}
