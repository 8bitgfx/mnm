// Shuts down the program of an agent of a run once it has nothing to do. T3 Code would keep it for half an hour, with every MCP server the user has set up:
// about 400 MB each. A message wakes it up again where it was. Only threads that MnM started come here, never the user's own.
import { command } from "../contact/steer.mjs";
import { t3Async } from "../basics/t3.mjs";

const PAUSE = 20000; // who gets an answer to its work gets it by then, mostly, and needn't start anew
const waiting = new Map();

/** It has work again. */
export function busy(thread) { clearTimeout(waiting.get(thread)); waiting.delete(thread); }

/** It is done for now. Not waited for, and nothing is lost when it fails: T3 Code tidies up later by itself. */
export function rest(thread, { pause = PAUSE, ...options } = {}) {
  if (!thread) return;
  busy(thread);
  waiting.set(thread, setTimeout(() => { waiting.delete(thread); settle(thread, options).catch(() => {}); }, pause).unref());
}

/** Settles a thread that is idle. T3 Code itself refuses when somebody wrote to it since we looked. */
export async function settle(thread, options = {}) {
  const { activeRunId, latestRunId, settled } = JSON.parse(await (options.t3 ?? t3Async)(["thread", "show", thread, "--json"], { timeout: 30000 })).thread;
  if (activeRunId || !latestRunId || settled) return false;
  await command({ type: "thread.settle", threadId: thread, expectedLatestRunId: latestRunId }, options);
  return true;
}
