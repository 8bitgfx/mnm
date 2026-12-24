// Messages from the user, or from the agent they work with, to the team while a run is going on.
// Each one goes into the run's log. Every agent reads what concerns it at the start of its next step, so nothing is
// interrupted. Somebody who is not busy also answers right away, in their own T3 thread.
import { loadConfig } from "../basics/config.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { remember, USER } from "../memory/rules.mjs";
import { note, runFile } from "../run/runs.mjs";
import { t3Async } from "../basics/t3.mjs";

/** The choice that comes with the user's own text. */
export const OWN_WORDS = "In my own words";
export const YOU_DECIDE = "You decide";

const eventsOf = (run) => jsonLines(readText(runFile(run)));
const forAll = ["all", "Lead"]; // what the Lead is told counts for everybody: the plan is theirs

/** What was said to somebody so far. Those who judge the work get everything, so that nothing is quietly skipped. */
export function told(run, who, everything = false) {
  return eventsOf(run).filter((e) => e.type === "steer" && (everything || e.to === who || forAll.includes(e.to))).map((e) => `${e.from} to ${e.to}: ${e.text}`);
}

/** What another person said about the work. Kept apart from what the user says, because it decides nothing: no brief shows it as a wish of theirs. */
export const passOn = (run, { from, about = "", text }) => note(run, { type: "outside", from, about, text, plain: `${from} says about "${about}": ${text}` });
export const outside = (run) => eventsOf(run).filter((e) => e.type === "outside").map(({ from, about, text }) => ({ from, about, text }));

/** The question that the user has not answered yet, if there is one. */
export function waitingFor(events) {
  const last = new Map(events.filter((e) => e.type === "question" && /^question \d+$/.test(e.wait ?? "")).map((e) => [e.wait, e]));
  return events.some((e) => e.type === "end") ? null : [...last.values()].find((e) => e.state === "open") ?? null;
}

/** Gives the run what the user said to their own agent. One of the choices counts as that choice, anything else as their own words. */
export async function answer(run, said, t3 = t3Async) {
  const events = eventsOf(run), words = said.trim(), runId = events.find((e) => e.type === "start")?.runId, asked = waitingFor(events);
  if (events.some((e) => e.type === "end")) throw new Error("This run is over, so nobody reads the answer any more");
  if (!asked || !runId) throw new Error(`No question is open that can be answered here. If they said something new, pass it on with: tell ${run} "<message>"`);
  if (!words || words.length > 2000) throw new Error("An answer has 1 to 2000 characters");
  const choice = asked.choices.find((c) => c !== OWN_WORDS && c.toLowerCase() === words.toLowerCase());
  await t3(["workflow", "signal", JSON.stringify(choice ? { choice } : { choice: OWN_WORDS, reason: words }), "--run", runId, "--wait", asked.wait]);
  return asked.title;
}

/** Who can be talked to: name, model, thread when they have one, and whether they are at work. */
export function people(run) {
  const by = new Map();
  for (const e of eventsOf(run)) {
    const who = e.type === "job" ? e.label : ["said", "thinking"].includes(e.type) ? e.who : null;
    if (!who) continue;
    const old = by.get(who), busy = e.type === "thinking" || e.state === "working" || e.state === "retrying";
    by.set(who, { who, model: e.model ?? old?.model, thread: e.thread ?? old?.thread, busy, ...(busy && { since: e.at, about: e.about }) });
  }
  return [...by.values()];
}

const ASK = (from, text, who, over) => `${from} says, ${over ? "after the run ended" : "while the work goes on"}:

${text}

${loadConfig().simple ? "Answer so that anybody gets it: at most 3 short sentences, everyday words, no jargon, no names of files or measures unless they ask for them." : "Answer them in a few plain sentences."} ${from === USER && who !== "Questioner" ? "They saw none of the team's work: start with where things stand, and explain anything of it you mention. " : ""}${who === "Questioner" ? "You stay the Questioner: no advice and no opinion. Your Socratic questioning is for the team, not the user: do not ask the user a question. Only say in one plain sentence, in their words, what you heard. " : ""}Don't change any file for this, and stay in your role. ${over ? "Only you are being asked. The run stays closed." : "Everyone it concerns gets this message too."}`;

/** Keeps what the user said for later runs of the same project, when it is a rule. Never from anybody else. `asked`: the question they answered with it. */
export function keep(run, from, text, always, asked) {
  if (from !== USER) {
    if (always) throw Object.assign(new Error("Only the user makes rules. They can add one in the MnM panel, or in a terminal of their own"), { status: 403 });
    return;
  }
  const root = eventsOf(run).find((e) => e.type === "start")?.project;
  if (!root && always) throw Object.assign(new Error("This run has no project yet. Try again in a moment"), { status: 409 });
  if (!root) return;
  for (const r of remember(root, text, always, asked)) note(run, { type: "rule", id: r.id, text: r.text, plain: `Remembered for every run here: ${r.text}` });
}

/**
 * Passes a message on. Returns the answer, or null when they are busy and read it at their next step. No answer is no error:
 * the message is in the log, so the team hears it, and sending it again would only say it twice.
 * `to` is a name from `people`, or "all". `always`: it is a rule for later runs too.
 */
export async function tell(run, { from = USER, to = "all", text, always }, t3 = t3Async) {
  const team = people(run), one = team.find((p) => p.who.toLowerCase() === to.toLowerCase());
  if (to !== "all" && !one) {
    throw Object.assign(new Error(`Nobody is called "${to}". There is: ${["all", ...team.map((p) => p.who)].join(", ")}`), { status: 404 });
  }
  const over = eventsOf(run).some((e) => e.type === "end"), answers = !!one?.thread && (!one.busy || over);
  if (over && !answers) {
    const help = always ? 'To keep it as a rule, add it in the MnM panel or with rules --add "<rule>".'
      : "Only one AI of the run that has its own chat can still answer, for itself. A new review needs the user's go-ahead.";
    throw Object.assign(new Error(`This run is over, so nothing was sent. ${help}`), { status: 409 });
  }
  keep(run, from, text, always);
  note(run, { type: "steer", from, to: one?.who ?? "all", text, reply: answers, plain: `${from} told ${one ? `the ${one.who}` : "everyone"}: ${text}` });
  if (!answers) return null;
  // As JSON on one line it would lose the line breaks on Windows, so the message goes in as an argument without a shell.
  const reply = await t3(["thread", "send", "--wait", one.thread, ASK(from, text, one.who, over)], { timeout: 600000 }).then((out) =>
    over ? `${one.who} alone replied. The run stays closed.\n${out.trim()}` : out.trim(), () =>
    over ? "No answer came back. Try again later." : "No answer came back. The team still reads your message at its next step.");
  note(run, { type: "reply", who: one.who, model: one.model, text: reply, plain: reply });
  return reply;
}
