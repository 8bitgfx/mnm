// Following a run from outside, for another agent or a person in a terminal: what is going on, and what came out.
import fs from "node:fs";
import path from "node:path";
import { jsonLines, readText } from "../basics/files.mjs";
import { missingEnd } from "../computer/halt.mjs";
import { projectOf } from "../memory/library.mjs";
import { flat } from "../memory/notes.mjs";
import { formatLead, withLead } from "../reports/outcome.mjs";
import { afterEnd } from "../run/late.mjs";
import { short } from "../run/plan.mjs";
import { runFile, runsDir } from "../run/runs.mjs";
import { scrub } from "../basics/scrub.mjs";
import { readReport } from "../reports/showtell.mjs";
import { trafficLine } from "../computer/slots.mjs";
import { people } from "./talk.mjs";

const list = (title, xs) => (xs?.length ? `\n${title}\n${xs.map((x) => `- ${x}`).join("\n")}\n` : "");
/** For a run from before claims had a `mark`. */
const STATE = { checked: "held when tested", wrong: "FALSE", unsure: "not shown" };

/** Every run there is, newest first. */
const runs = () => {
  let files = [];
  try { files = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")); } catch {}
  return files.map((f) => ({ id: f.slice(0, -6), at: fs.statSync(runFile(f.slice(0, -6))).mtimeMs })).sort((a, b) => b.at - a.at);
};

/** The newest run of a project, or "". */
export const latest = (root) => runs().slice(0, 50).find(({ id }) => { const p = projectOf(id); return p && path.resolve(p) === path.resolve(root); })?.id ?? "";
/** The full id from its beginning or the whole. Without one: the newest run. */
export function findRun(id) {
  const hit = id ? runs().filter((r) => r.id.startsWith(id)) : runs().slice(0, 1);
  if (hit.length !== 1) throw new Error(id ? `${hit.length ? "More than one run starts" : "No run starts"} with ${id}` : "No runs yet");
  return hit[0].id;
}

export function look(run) {
  const events = jsonLines(readText(runFile(run))), last = new Map();
  const extra = missingEnd(events);
  if (extra) events.push(extra);
  for (const e of events) if (e.type === "question") last.set(e.id, e);
  return {
    start: events.find((e) => e.type === "start"), end: events.findLast((e) => e.type === "end"), phase: events.findLast((e) => e.type === "phase")?.phase,
    open: [...last.values()].filter((q) => q.state === "open"), events,
  };
}

const clock = (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Without an id: the newest runs, one line each. */
export function overview() {
  const rows = runs().slice(0, 8).map(({ id, at }) => {
    const { start, end, phase, open } = look(id);
    const how = end ? (end.ok ? "ended" : "ended, not everything held") : `going on (${phase ?? "starting"})${open.length ? ", a question waits for the user" : ""}`;
    return `${id}  ${how}, last news ${new Date(at).toLocaleDateString("sv-SE")} ${clock(at)}: ${short(start?.goal, 80).split("\n")[0]}`;
  });
  return rows.length ? `${list("MNM RUNS", rows).trim()}\n\nMore about one: status <run>. What came out: result <run>.` : "No runs yet.";
}

export function status(run) {
  const { start, end, phase, open, events } = look(run);
  if (end) return result(run);
  const busy = people(run).filter((p) => p.busy).map((p) => `${p.who} (${p.model})${Date.now() - Date.parse(p.since) >= 60000 ? `, ${Math.floor((Date.now() - Date.parse(p.since)) / 60000)} min` : ""}${p.about ? `: ${short(p.about, 120)}` : ""}`);
  const last = events.at(-1), checks = last?.type === "checks" ? last.checks.filter((c) => c.state === "now") : [];
  const rep = readReport(run), line = trafficLine();
  return `RUN ${run}: ${phase ?? "starting"}. ${short(start?.goal, 120)}\n${rep ? `Report so far: ${rep.path}\n` : ""}${list("At work", busy)}${
    list("Running now, by code and not by an AI (this can take many minutes; it isn't stuck)", checks.map((c) => `${c.name}${c.percent ? `, ${c.percent}%` : ""}`))}${
    list("Heavy commands of all jobs", line ? [line] : [])}${
    list(`Waiting for the user. Ask them, then pass on what they say, unchanged: answer ${run} "<what they said>"`, open.map((q) => `${q.title} [${q.choices.join(" / ")}]`)) || "\nNo question is waiting for the user.\n"}${
    list("Latest, oldest first", events.filter((e) => e.plain && e.type !== "checks").slice(-6).map((e) => `${clock(e.at)} ${e.plain}`))}
These are single AIs at work, not MnM's answer. Until the run ends the question is open, so don't tell the user yes or no.\n`;
}

const mark = (c) => c.mark ?? STATE[c.state];
/** "3 held when tested, 1 only argued, not tested" */
const tally = (claims) => [...Map.groupBy(claims, mark)].map(([m, cs]) => `${cs.length} ${m}`).join("; ");

/** What came out. For an answer that is the short version, unless `full`: what to do, how sure it is and what could change it. */
export function result(run, full = false) {
  const { start, end, events } = look(run);
  if (!end) {
    const rep = readReport(run), d = events.findLast((e) => e.type === "draft");
    return `RUN ${run} is still going on.${rep ? `\nReport so far: ${rep.path}` : ""}${d ? `\n\nDRAFT, still being tested. It can change, so don't report it as the answer:\n\n${d.decision}\n\n${d.why}` : ""}`;
  }
  const alone = list("Decided without the user, who gave no answer", events.filter((e) => e.type === "question" && e.unanswered).map((e) => e.title));
  const a = end.answer, s = events.findLast((e) => e.type === "simple" && !e.failed && e.only !== "report");
  const plain = s ? `\nIN PLAIN WORDS (give the user this first)\n${s.answer}\n${s.why.map((w) => `- ${w}`).join("\n")}\nHow sure: ${s.sure}\n${s.next ? `First step: ${s.next}\n` : ""}` : "";
  const late = list("Came in after the end, so nobody has judged it: a test that took longer than the run", afterEnd(run, end.at).map((x) => `${x.text}${x.done ? "" : "\n(not finished yet)"}\n(${x.file})`));
  const rep = readReport(run, "report"), show = rep ? `SHOW & TELL (a report with pictures; give the user this link): ${rep.path}\n` : "";
  if (a) {
    const question = start?.goal ? `Original question: ${flat(scrub(start.goal), 240)}\n` : "";
    const decision = s ? a.decision : withLead(a.decision, a.askedStatus, a.bestLead);
    const lead = a.bestLead ? `\nPromising lead (${a.bestLead.strength}): ${formatLead(a.bestLead)}\n` : "";
    const top = `MNM ANSWER ${end.ok ? "" : "(PART OF IT DID NOT HOLD) "}${run}
${question}The run is over. Give the user this answer now, yes or no included, for the question reviewed.
Before closing the user's wider goal, account separately for later instructions and parallel findings. This message grants no permission to start another run.
${show}${plain}\n${decision}\n\n${a.why}\n${lead}${late}`;
    // An older run lists the same claims once more.
    const careful = list("Careful", end.unproven?.filter((u) => !a.claims.some((c) => u === `Not shown: ${c.text}`)));
    if (!full) {
      return `${top}${a.claims.length ? `\nThe claims it stands on: ${tally(a.claims)}.\n` : ""}${
        list("This turned out false", a.claims.filter((c) => c.state === "wrong").map((c) => `${c.text} (${short(c.how, 200)})`))}${
        list("What could change it", a.unsure.slice(0, 2).map((t) => short(t, 240)))}${list("Next", a.next.map((t) => short(t, 240)))}${careful}${list("Notes", end.notes)}${alone}
Each claim and how it was tested, what was not chosen and why: \`result ${run} --full\`\n`;
    }
    return `${top}${
      list("What it stands on", a.claims.map((c) => `[${mark(c)}] ${c.text} (${c.how})`))}${
      list("Not chosen", a.rejected.map((r) => `${r.option}: ${r.why}`))}${list("Nobody could show", a.unsure)}${list("Next", a.next)}${
      careful}${list("Notes", end.notes)}${alone}${a.proof ? `\nThe tests behind it: ${a.proof}\n` : ""}`;
  }
  const learned = end.ok ? [] : events.filter((e) => e.type === "said" && e.ok && Array.isArray(e.text?.found)).flatMap((e) => e.text.found).filter((f) => f?.what).map((f) => `${f.what} (${f.where}) ${f.effect ?? ""}`.trim());
  return `MNM ${end.ok ? "DONE" : "NOT FINISHED"} ${run}\n${show}${plain}\n${end.summary}\n${late}${end.branch ? `\nThe work is on the branch ${end.branch} in ${start?.project}. Nothing was merged.\n` : ""}${
    list("Checks", end.checks)}${list("Unfinished", end.unfinished)}${list("Open problems", end.openFindings)}${list("Not proven", end.unproven)}${alone}${list("Notes", end.notes)}${list("Found before it stopped, not tested", learned)}`;
}

/** Waits for the end, and mentions a question to the user once. Null when it is still going on after `most` ms. */
export async function wait(run, say = console.log, pause = 2000, most = Infinity) {
  const seen = new Set(), until = Date.now() + most;
  for (;;) {
    const { end, open } = look(run);
    if (end) return end.ok;
    if (Date.now() >= until) return null;
    for (const q of open) if (!seen.has(q.id)) { seen.add(q.id); say(`A question for the user: ${q.title} [${q.choices.join(" / ")}] Ask them, and pass on what they say, unchanged: answer ${run} "<what they said>"`); }
    await new Promise((r) => setTimeout(r, pause));
  }
}
