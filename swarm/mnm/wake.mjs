// What a run says to the agent that started it, in that agent's own T3 Code thread: the outcome, once, and that it stands still,
// once per stall. Nothing else, so the chat stays quiet: questions and progress are in the panel. Each message is short: what came
// out, then where the whole result is. No process has to stay alive for hours either.
import fs from "node:fs";
import path from "node:path";
import { home, MNM } from "./config.mjs";
import { look } from "./follow.mjs";
import { clip } from "./plan.mjs";
import { t3Async } from "./t3.mjs";

const isThread = (thread) => typeof thread === "string" && /^[\w:%.-]{1,600}$/.test(thread);

/** True the first time only, also across processes and when T3 Code runs the end of a run again: a file that only one can make. */
function first(run, what) {
  try {
    const dir = path.join(home(), "told");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${run}.${what}`), "", { flag: "wx" });
    return true;
  } catch { return false; }
}

/** `thread` comes from the agent's own environment. Never throws: the run goes on whether or not the message arrives. */
const send = async (thread, run, what, text, t3) => {
  if (isThread(thread) && first(run, what)) await t3(["thread", "send", thread, `From MnM, not from the user: ${text}`]).catch(() => {});
};

/** The command as the agent can run it from anywhere. The copy on this computer is quicker than npx. */
function command() {
  const cli = path.join(home(), "app/swarm/cli.mjs").replaceAll("\\", "/");
  return fs.existsSync(cli) ? `node "${cli}"` : MNM;
}

/** What came out, in a sentence or two. The whole of it is `result`. */
export function outcome(run) {
  const { end, events } = look(run);
  if (!end) return "";
  const plain = events.findLast((e) => e.type === "simple" && !e.failed)?.answer;
  const said = end.answer ? plain ?? end.answer.decision : plain ?? end.summary ?? end.plain ?? "";
  return `${end.ok === false && end.answer ? "Part of it did not hold. " : ""}${clip(String(said).replace(/\s+/g, " ").trim(), 400)}${end.branch ? ` The work is on the branch ${end.branch}; nothing was merged.` : ""}`;
}

/** One message for each run: the outcome, and where the whole result is. */
export async function wake(thread, run, t3 = t3Async) {
  const { end } = look(run);
  await send(thread, run, "end", `run ${run} ${end?.outcome ? "stopped" : "ended"}. ${outcome(run)}\n\nRead the whole result before you tell the user: ${command()} result ${run}`, t3);
}

/** T3 Code paused it, and MnM could not set it going again. Once for each time it stands still (`stall`). */
export const stuck = (thread, run, plain, t3 = t3Async, stall = 0) =>
  send(thread, run, `stuck-${stall}`, `run ${run} stands still. ${plain}\n\nTell the user. "Try now" in the MnM panel sets it going again.`, t3);
