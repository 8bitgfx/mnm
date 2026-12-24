// What a run's own log shows to be wrong with MnM itself, noted by plain code when the run ends. Agents only report what they think of, and
// nobody reports the hour they never knew was lost. Nothing of the project goes in: which step, how long, and what should have happened.
import path from "node:path";
import { home } from "../basics/config.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { roleOf } from "../agents/roles.mjs";
import { runFile, tookOf } from "../run/runs.mjs";
import { collect } from "./cases.mjs";
import { hadFixes, reopen } from "./held.mjs";
import { all, note } from "./improve.mjs";

/** Minutes under which a loss is normal life and no problem of MnM. */
const WORTH = 20;
const mins = (ms) => Math.round(ms / 60000);

/** What a job was for, without the user's words: its label can hold them, its name in the run doesn't have to. */
const kindOf = (job) => (/^fix review/.test(job) ? "a repair of what the review found" : /^repair /.test(job) ? "a repair of failed checks" : /^untangle /.test(job) ? "joining a part" : "a job of the plan");

/** A try at a job that ended. Attempts at a score are a contest, so losing is no loss there. */
const tried = (e) => e.type === "job" && ["done", "failed"].includes(e.state) && !/^try /.test(e.job ?? "");
const isGate = (e) => e.type === "gate" && !String(e.name ?? "").startsWith("claims ");

/** Could this run have shown the problem `key`? A run without a repair says nothing about repairs. */
export function could(key, events) {
  const any = (f) => events.some(f), [, how, what] = /^(lost|silent|strayed) (.+)$/.exec(key) ?? [];
  if (how === "lost") return any((e) => tried(e) && kindOf(e.job) === what);
  if (how) return any((e) => e.type === "said" && e.who && roleOf(e.who) === what);
  if (key === "tests without a promise") return any((e) => e.type === "thinking" && e.who === "Checker" && e.step === "breaker") && any((e) => e.type === "said" && e.who === "Checker" && e.ok);
  if (key === "repairs in circles") return any(isGate);
  if (key === "review longer than building") return ["build", "review"].every((p) => any((e) => e.type === "phase" && e.phase === p));
  return key === "run broke off" && any((e) => e.type === "end" && !["cancelled", "stopped"].includes(e.outcome));
}

/** Is this project a copy in which MnM repairs itself? */
export const ofMnm = (project) => !!project && path.resolve(project).startsWith(path.join(home(), "improve") + path.sep);

/** [{ key, text, did, expected, minutes }] out of the events of one run. `key` names the problem, so that the next run that has it counts on top. */
export function noticed(events) {
  const start = events.find((e) => e.type === "start"), end = events.findLast((e) => e.type === "end"), out = [];
  if (!start || !end) return out;
  const at = (e) => Date.parse(e.at), add = (key, minutes, text, did, expected) => out.push({ key, minutes: Math.round(minutes), text, did, expected });

  // Work that took long and of which nothing was kept.
  const jobs = new Map();
  for (const e of events) {
    if (!tried(e)) continue;
    const j = jobs.get(e.job) ?? { seconds: 0, tries: 0 };
    jobs.set(e.job, { seconds: j.seconds + (e.seconds ?? 0), tries: j.tries + 1, ok: e.state === "done" });
  }
  const lost = new Map();
  for (const [job, j] of jobs) if (!j.ok) { const k = kindOf(job), l = lost.get(k) ?? { minutes: 0, tries: 0 }; lost.set(k, { minutes: l.minutes + j.seconds / 60, tries: l.tries + j.tries }); }
  for (const [k, l] of lost) if (l.minutes >= WORTH) add(`lost ${k}`, l.minutes, `All work on ${k} was thrown away after every try failed`, `${l.tries} tries took ${Math.round(l.minutes)} minutes`, "What a try got right is kept, and only what is missing stays open");

  // The hidden tests came back for their form, not for what they test.
  const tests = events.filter((e) => e.type === "said" && e.who === "Checker"), back = tests.findIndex((e) => typeof e.text === "string" && /^These files quote no words of the goal/.test(e.text));
  if (back >= 0) add("tests without a promise", tests[back + 1] ? (at(tests[back + 1]) - at(tests[back])) / 60000 : 0, "The hidden tests were sent back because they quote no promise", "The Checker wrote them and handed them in", "The Checker sees which files quote no promise before it hands them in");

  // Repair after repair on the joined work.
  const gates = events.filter(isGate), bad = gates.filter((g) => !g.ok);
  const spent = gates.reduce((n, g, i) => n + (!g.ok && gates[i + 1] ? at(gates[i + 1]) - at(g) : 0), 0);
  if (bad.length >= 3 && mins(spent) >= WORTH) add("repairs in circles", spent / 60000, "Repairs of the joined work went in circles", `The checks failed ${bad.length} times, and the repairs between them took ${mins(spent)} minutes`, "The cause is found before the second repair");

  // The review took longer than building it did.
  const { build = 0, review = 0 } = tookOf(events, at(end));
  if (build && review > build && review >= 60) add("review longer than building", review - build, "The review at the end took longer than the building", `Building took ${Math.round(build)} minutes, the review with its repairs ${Math.round(review)}`, "The review takes a part of what the building took");

  // Somebody never answered, or did somebody else's work. A limit of the provider isn't MnM's fault.
  const silent = new Set(), strayed = new Set();
  for (const e of events) {
    if (e.type !== "said" || !e.who) continue;
    if (e.ok === false && /not done after|timed? out|crash/i.test(String(e.text ?? ""))) silent.add(roleOf(e.who));
    if (e.strayed) strayed.add(roleOf(e.who));
  }
  for (const who of silent) add(`silent ${who}`, 0, `The ${who} ended without an answer`, "It was asked once in its part of the run", "It answers, or what it had by then is used");
  for (const who of strayed) add(`strayed ${who}`, 0, `The ${who} wrote code, which is the part of a worker`, "It did its own part of the run", "Everybody does their own part, and nothing is made twice");

  if (end.outcome && !["completed", "cancelled", "stopped"].includes(end.outcome)) add("run broke off", (at(end) - at(start)) / 60000, "A run broke off because of an error in MnM", `It ended as: ${end.outcome}`, "The run goes on, or says what the user can do");
  return out;
}

/** Notes all that for a run that ended, and which fixes it had: what one of those was to prevent is open again. Once for each run, also when a replay asks again. Never in the way: what fails here fails quietly. */
export async function tell(run) {
  try { await collect([run]); } catch {}
  try {
    const events = jsonLines(readText(runFile(run))), project = events.find((e) => e.type === "start")?.project ?? null;
    if (ofMnm(project)) return;
    const found = noticed(events);
    hadFixes(run);
    for (const n of found) if (!all().some((i) => i.key === n.key && i.run === run)) await note({ ...n, kind: "problem", by: "code", run, project });
    reopen(run, found.map((n) => n.key));
  } catch {}
}
