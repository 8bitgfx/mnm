// What a run says to the agent that started it, in that agent's own T3 Code thread: that it stands still, and the outcome.
// Nothing else, so the chat stays quiet: questions are asked in the panel. No process has to stay alive for hours either.
import { look, result } from "./follow.mjs";
import { clip } from "./plan.mjs";
import { t3Async } from "./t3.mjs";

const isThread = (thread) => typeof thread === "string" && /^[\w:%.-]{1,600}$/.test(thread);

/** `thread` comes from the agent's own environment. Never throws: the run goes on whether or not the message arrives. */
const send = async (thread, text, t3) => { if (isThread(thread)) await t3(["thread", "send", thread, `From MnM, not from the user: ${text}`]).catch(() => {}); };

/** One message for each run, with the outcome in it. */
export async function wake(thread, run, t3 = t3Async) {
  const { end } = look(run);
  const text = result(run), more = text.length > 5000 ? `\n… Read the rest before reporting: result ${run} --full` : "";
  await send(thread, `run ${run} ${end?.outcome ? "stopped" : "ended"}.\n\n${clip(text, 5000 - more.length)}${more}`, t3);
}

/** T3 Code paused it, and MnM could not set it going again. */
export const stuck = (thread, run, plain, t3 = t3Async) => send(thread, `run ${run} stands still. ${plain}\n\nTell the user. "Try now" in the MnM panel sets it going again.`, t3);
