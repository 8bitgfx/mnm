// Tells the agent that started a run that it ended, in its own T3 Code thread. So no process has to stay alive for hours.
import { look, result } from "./follow.mjs";
import { clip } from "./plan.mjs";
import { t3Async } from "./t3.mjs";

const isThread = (thread) => typeof thread === "string" && /^[\w:%.-]{1,600}$/.test(thread);

/**
 * One message for each run, with the outcome in it. `thread` comes from the agent's own environment. Never throws: the run
 * is over, and a message that can't be sent changes nothing about it.
 */
export async function wake(thread, run, t3 = t3Async) {
  if (!isThread(thread)) return;
  const { end } = look(run);
  const text = `From MnM, not from the user: run ${run} ${end?.outcome ? "stopped" : "ended"}.\n\n${clip(result(run), 5000)}`;
  await t3(["thread", "send", thread, text]).catch(() => {});
}
