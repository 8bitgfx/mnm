// Following a run from outside, for another agent or a person in a terminal: what is going on, and what came out.
import fs from "node:fs";
import { jsonLines, readText } from "./files.mjs";
import { clip } from "./plan.mjs";
import { runFile, runsDir } from "./runs.mjs";
import { people } from "./talk.mjs";

const list = (title, xs) => (xs?.length ? `\n${title}\n${xs.map((x) => `- ${x}`).join("\n")}\n` : "");
const STATE = { checked: "held when tested", wrong: "FALSE", unsure: "not shown" };

/** The full id from its beginning or the whole. Without one: the newest run. */
export function findRun(id) {
  let files = [];
  try { files = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")); } catch {}
  const runs = files.map((f) => ({ id: f.slice(0, -6), at: fs.statSync(runFile(f.slice(0, -6))).mtimeMs })).sort((a, b) => b.at - a.at);
  const hit = id ? runs.filter((r) => r.id.startsWith(id)) : runs.slice(0, 1);
  if (hit.length !== 1) throw new Error(id ? `${hit.length ? "More than one run starts" : "No run starts"} with ${id}` : "No runs yet");
  return hit[0].id;
}

export function look(run) {
  const events = jsonLines(readText(runFile(run))), last = new Map();
  for (const e of events) if (e.type === "question") last.set(e.id, e);
  return {
    start: events.find((e) => e.type === "start"), end: events.findLast((e) => e.type === "end"), phase: events.findLast((e) => e.type === "phase")?.phase,
    open: [...last.values()].filter((q) => q.state === "open"), events,
  };
}

export function status(run) {
  const { start, end, phase, open, events } = look(run);
  if (end) return result(run);
  const busy = people(run).filter((p) => p.busy).map((p) => `${p.who} (${p.model})`);
  return `RUN ${run}: ${phase ?? "starting"}. ${clip(start?.goal, 120)}\n${list("At work", busy)}${
    list("Waiting for the user, in the MnM panel", open.map((q) => `${q.title} [${q.choices.join(" / ")}]`))}${
    list("Latest", events.filter((e) => e.plain).slice(-6).map((e) => e.plain))}`;
}

export function result(run) {
  const { start, end, events } = look(run);
  if (!end) {
    const d = events.findLast((e) => e.type === "draft");
    return `RUN ${run} is still going on.${d ? `\n\nDRAFT, still being tested. It can change, so don't report it as the answer:\n\n${d.decision}\n\n${d.why}` : ""}`;
  }
  const alone = list("Decided without the user, who gave no answer", events.filter((e) => e.type === "question" && e.unanswered).map((e) => e.title));
  const a = end.answer;
  if (a) {
    return `MNM ANSWER ${end.ok ? "" : "(PART OF IT DID NOT HOLD) "}${run}\n\n${a.decision}\n\n${a.why}\n${
      list("What it stands on", a.claims.map((c) => `[${STATE[c.state]}] ${c.text} (${c.how})`))}${
      list("Not chosen", a.rejected.map((r) => `${r.option}: ${r.why}`))}${list("Nobody could show", a.unsure)}${list("Next", a.next)}${
      list("Careful", end.unproven)}${alone}${a.proof ? `\nThe tests behind it: ${a.proof}\n` : ""}`;
  }
  return `MNM ${end.ok ? "DONE" : "NOT FINISHED"} ${run}\n\n${end.summary}\n${end.branch ? `\nThe work is on the branch ${end.branch} in ${start?.project}. Nothing was merged.\n` : ""}${
    list("Checks", end.checks)}${list("Unfinished", end.unfinished)}${list("Open problems", end.openFindings)}${list("Not proven", end.unproven)}${alone}${list("Notes", end.notes)}`;
}

/** Waits for the end, and mentions a question to the user once. Null when it is still going on after `most` ms. */
export async function wait(run, say = console.log, pause = 2000, most = Infinity) {
  const seen = new Set(), until = Date.now() + most;
  for (;;) {
    const { end, open } = look(run);
    if (end) return end.ok;
    if (Date.now() >= until) return null;
    for (const q of open) if (!seen.has(q.id)) { seen.add(q.id); say(`The user has a question in the MnM panel: ${q.title}`); }
    await new Promise((r) => setTimeout(r, pause));
  }
}
