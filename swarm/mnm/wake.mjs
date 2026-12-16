// Tells the agent that started a run that it ended, in its own T3 Code thread. So no process has to stay alive for hours.
import { look } from "./follow.mjs";
import { clip } from "./plan.mjs";
import { t3Async } from "./t3.mjs";

/** `thread` comes from the agent's own environment. Never throws: the run is over, and a message that can't be sent changes nothing about it. */
export async function wake(thread, run, t3 = t3Async) {
  if (typeof thread !== "string" || !/^[\w:%.-]{1,600}$/.test(thread)) return;
  const { end } = look(run);
  const text = `From MnM, not from the user: run ${run} ${end?.outcome ? "stopped" : "ended"}. ${clip(end?.plain, 400)}\n\nThis is only the first line. Read the outcome with \`result ${run}\` (see the mnm-swarm skill) before you use it; \`--full\` adds each claim and how it was tested.`;
  await t3(["thread", "send", thread, text]).catch(() => {});
}
