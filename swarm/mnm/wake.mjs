// Tells the agent that started a run that it ended, in its own T3 Code thread. So no process has to stay alive for hours.
import { look } from "./follow.mjs";
import { short } from "./plan.mjs";
import { t3Async } from "./t3.mjs";

const isThread = (thread) => typeof thread === "string" && /^[\w:%.-]{1,600}$/.test(thread);

/** The first answer, while others still test it, so that nobody waits an hour for what could start now. */
export async function wakeEarly(thread, run, { decision }, t3 = t3Async) {
  if (!isThread(thread)) return;
  const text = `From MnM, not from the user: run ${run} has a first answer, and others are testing it now.\n\n${short(decision, 600)}\n\nIt can still change, so don't report it as the answer, and don't tell the user yes or no on this question yourself before the run ends. If you already did, take it back now. Start only what is free and easy to undo. Another message comes when the run ends.`;
  await t3(["thread", "send", thread, text]).catch(() => {});
}

/** `thread` comes from the agent's own environment. Never throws: the run is over, and a message that can't be sent changes nothing about it. */
export async function wake(thread, run, t3 = t3Async) {
  if (!isThread(thread)) return;
  const { end } = look(run);
  const text = `From MnM, not from the user: run ${run} ${end?.outcome ? "stopped" : "ended"}. ${short(end?.plain, 600)}\n\nThis is only the beginning. Read the outcome with \`result ${run}\` (see the mnm-swarm skill) before you use it; \`--full\` adds each claim and how it was tested.`;
  await t3(["thread", "send", thread, text]).catch(() => {});
}
