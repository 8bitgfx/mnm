// What a run says to the agent that started it, in that agent's own T3 Code thread: a question for the user, that it stands
// still, and the outcome. Nothing else, so the chat stays quiet. No process has to stay alive for hours either.
import fs from "node:fs";
import path from "node:path";
import { home, MNM } from "./config.mjs";
import { look, result } from "./follow.mjs";
import { clip } from "./plan.mjs";
import { t3Async } from "./t3.mjs";
import { OWN_WORDS, YOU_DECIDE } from "./talk.mjs";

const isThread = (thread) => typeof thread === "string" && /^[\w:%.-]{1,600}$/.test(thread);

/** The command as the agent can run it from anywhere. The copy on this computer is quicker than npx. */
function command() {
  const cli = path.join(home(), "app/swarm/cli.mjs").replaceAll("\\", "/");
  return fs.existsSync(cli) ? `node "${cli}"` : MNM;
}

/** `thread` comes from the agent's own environment. Never throws: the run goes on whether or not the message arrives. */
const send = async (thread, text, t3) => { if (isThread(thread)) await t3(["thread", "send", thread, `From MnM, not from the user: ${text}`]).catch(() => {}); };

/** One message for each run, with the outcome in it. */
export async function wake(thread, run, t3 = t3Async) {
  const { end } = look(run);
  await send(thread, `run ${run} ${end?.outcome ? "stopped" : "ended"}.\n\n${clip(result(run), 5000)}`, t3);
}

/** A question goes where the user is talking already. What needs their yes, such as a download, stays a click of their own. */
export async function passOn(thread, run, { title, context, choices, timeout }, t3 = t3Async) {
  const offers = choices.filter((c) => c !== OWN_WORDS && c !== YOU_DECIDE);
  await send(thread, `run ${run} has a question for the user.\n\n${context ? `${context}\n\n` : ""}${title}\n${offers.map((c) => `- ${c}`).join("\n")}\n\n${choices.includes(OWN_WORDS)
    ? `Ask them now, in these words${context ? " with what stands above it" : ""}, and say that their own words or "${YOU_DECIDE}" are fine too. Then pass on what they say, unchanged:\n${command()} answer ${run} "<what they said>"\n\nNever answer for them, also when you think you know.`
    : "This needs their own click, in the MnM panel. Tell them that it waits there."} Without an answer in ${timeout} the team decides.`, t3);
}

/** T3 Code paused it, and MnM could not set it going again. */
export const stuck = (thread, run, plain, t3 = t3Async) => send(thread, `run ${run} stands still. ${plain}\n\nTell the user. "Try now" in the MnM panel sets it going again.`, t3);
