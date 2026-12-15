// Messages from the user, or from the agent they work with, to the team while a run is going on.
// Each one goes into the run's log. Every agent reads what concerns it at the start of its next step, so nothing is
// interrupted. Somebody who is not busy also answers right away, in their own T3 thread.
import { jsonLines, readText } from "./files.mjs";
import { note, runFile } from "./runs.mjs";
import { t3Async } from "./t3.mjs";

const eventsOf = (run) => jsonLines(readText(runFile(run)));
const forAll = ["all", "Lead"]; // what the Lead is told counts for everybody: the plan is theirs

/** What was said to somebody so far. Those who judge the work get everything, so that nothing is quietly skipped. */
export function told(run, who, everything = false) {
  return eventsOf(run).filter((e) => e.type === "steer" && (everything || e.to === who || forAll.includes(e.to))).map((e) => `${e.from} to ${e.to}: ${e.text}`);
}

/** Who can be talked to: name, model, thread when they have one, and whether they are at work. */
export function people(run) {
  const by = new Map();
  for (const e of eventsOf(run)) {
    const who = e.type === "job" ? e.label : ["said", "thinking"].includes(e.type) ? e.who : null;
    if (!who) continue;
    const old = by.get(who), busy = e.type === "thinking" || e.state === "working" || e.state === "retrying";
    by.set(who, { who, model: e.model ?? old?.model, thread: e.thread ?? old?.thread, busy });
  }
  return [...by.values()];
}

const ASK = (from, text) => `${from} says, while the work goes on:

${text}

Answer them in a few plain sentences. Don't change any file for this, and stay in your role. Everyone it concerns gets this message too.`;

/**
 * Passes a message on. Returns the answer, or null when they are busy and read it at their next step.
 * `to` is a name from `people`, or "all".
 */
export async function tell(run, { from = "The user", to = "all", text }, t3 = t3Async) {
  const team = people(run), one = team.find((p) => p.who.toLowerCase() === to.toLowerCase());
  if (to !== "all" && !one) {
    throw Object.assign(new Error(`Nobody is called "${to}". There is: ${["all", ...team.map((p) => p.who)].join(", ")}`), { status: 404 });
  }
  note(run, { type: "steer", from, to: one?.who ?? "all", text, plain: `${from} told ${one ? `the ${one.who}` : "everyone"}: ${text}` });
  if (!one?.thread || (one.busy && !eventsOf(run).some((e) => e.type === "end"))) return null;
  // As JSON on one line it would lose the line breaks on Windows, so the message goes in as an argument without a shell.
  const reply = (await t3(["thread", "send", "--wait", one.thread, ASK(from, text)], { timeout: 600000 })).trim();
  note(run, { type: "reply", who: one.who, model: one.model, text: reply, plain: reply });
  return reply;
}
