// What a run says to the agent that started it, in that agent's own T3 Code thread: the outcome, once, and that it stands still,
// once per stall. Nothing else, so the chat stays quiet: questions and progress are in the panel. Each message is short: what came
// out, then where the whole result is. The outcome reaches a busy agent between two tool calls, and not at all when that agent
// already read it with `wait` or `result`. No process has to stay alive for hours either.
import fs from "node:fs";
import path from "node:path";
import { home, MNM } from "../basics/config.mjs";
import { look } from "./follow.mjs";
import { needsLeadHeadline, splitFirst, withLead } from "../reports/outcome.mjs";
import { clip } from "../run/plan.mjs";
import { readReport } from "../reports/showtell.mjs";
import { sendNow } from "./steer.mjs";
import { t3Async } from "../basics/t3.mjs";

const isThread = (thread) => typeof thread === "string" && /^[\w:%.-]{1,600}$/.test(thread);

const mark = (run, what) => path.join(home(), "told", `${run}.${what}`);
/** True the first time only, also across processes and when T3 Code runs the end of a run again: a file that only one can make. */
function first(run, what) {
  try {
    fs.mkdirSync(path.dirname(mark(run, what)), { recursive: true });
    fs.writeFileSync(mark(run, what), "", { flag: "wx" });
    return true;
  } catch { return false; }
}

/** `thread` comes from the agent's own environment. Never throws: the run goes on whether or not the message arrives.
 * With `now`, a busy agent reads it between two tool calls; where T3 Code can't do that, it waits in the queue for the next turn. */
const send = async (thread, run, what, text, t3, now) => {
  if (!isThread(thread) || !first(run, what)) return;
  const said = `From MnM, not from the user: ${text}`;
  if (now) try { return void await now(thread, said, { t3 }); } catch (e) { if (e.maybeSent) return; }
  // Not taken at all: then it isn't said yet, and whoever comes by next says it. After a time that was up nobody knows, and once too few is better than once a minute.
  await t3(["thread", "send", thread, said]).catch((e) => { if (!e.maybeSent) fs.rmSync(mark(run, what), { force: true }); });
};

/** The agent of `thread` read the ending itself (`wait`, `result`), so the end message would only say it again. */
export function seen(run, thread = process.env.T3CODE_THREAD_ID) {
  const { start, end } = look(run);
  if (end && isThread(thread) && start?.wake === thread) first(run, "end");
}

/** The command as the agent can run it from anywhere. The copy on this computer is quicker than npx. */
function command() {
  const cli = path.join(home(), "app/swarm/cli.mjs").replaceAll("\\", "/");
  return fs.existsSync(cli) ? `node "${cli}"` : MNM;
}

/** What came out, in a sentence or two. The whole of it is `result`. */
export function outcome(run) {
  const { end, events } = look(run);
  if (!end) return "";
  const simple = events.findLast((e) => e.type === "simple" && !e.failed && e.only !== "report");
  const plain = simple?.answer;
  const said = end.answer ? plain ?? withLead(end.answer.decision, end.answer.askedStatus, end.answer.bestLead) : plain ?? end.summary ?? end.plain ?? "";
  const clean = String(said).replace(/\s+/g, " ").trim();
  const hasLead = needsLeadHeadline(end.answer?.askedStatus ?? simple?.askedStatus, end.answer?.bestLead ?? simple?.bestLead);
  const first = hasLead ? splitFirst(clean).first : "";
  // Keep the full two-part first sentence (failure + lead + strength + next check) when it exceeds 400 chars.
  const body = first.length > 400 ? first : clip(clean, 400);
  const partial = end.ok === false && end.answer;
  const leadFirst = partial && needsLeadHeadline(end.answer.askedStatus, end.answer.bestLead);
  return `${partial && !leadFirst ? "Part of it did not hold. " : ""}${body}${leadFirst ? " Part of it did not hold." : ""}${end.branch ? ` The work is on the branch ${end.branch}; nothing was merged.` : ""}`;
}

/** One message for each run: the outcome, and where the whole result is. */
export async function wake(thread, run, t3 = t3Async, now = sendNow) {
  const { end } = look(run), report = readReport(run, "report");
  const show = report ? `\n\nSHOW & TELL (a report with pictures; give the user this link): ${report.path}` : "";
  await send(thread, run, "end", `run ${run} ${end?.outcome ? "stopped" : "ended"}. ${outcome(run)}${show}\n\nRead the whole result before you tell the user: ${command()} result ${run}`, t3, now);
}

/** T3 Code paused it, and MnM could not set it going again. Once for each time it stands still (`stall`). */
export const stuck = (thread, run, plain, t3 = t3Async, stall = 0) =>
  send(thread, run, `stuck-${stall}`, `run ${run} stands still. ${plain}\n\nTell the user. "Try now" in the MnM panel sets it going again.`, t3);
