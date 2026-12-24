// Fits a run to whoever started it, the user or their agent, and to its project: what earlier runs like it showed to be a waste is left out.
// Worked out anew for each run from the last logs, so nothing is set for good: once a step was left out for long enough, there is no proof
// against it any more and it is tried again. The user's own settings always win, and checks, hidden tests, review and the Questioner stay.
import fs from "node:fs";
import path from "node:path";
import { configFile } from "../basics/config.mjs";
import { jsonLines, readJson, readText } from "../basics/files.mjs";
import { runsDir } from "./runs.mjs";
import { tuned } from "./tune.mjs";

const LAST = 30; // runs that count
/** How often something must have been seen before it says anything, and from which share on it does. */
const RULES = { asked: 3, answered: 0.2, steps: 5, used: 0.15, jobs: 6, weak: 0.5 };

const events = (f) => jsonLines(readText(f));
export const callerOf = (start) => start?.from ?? (start?.thread ? "agent" : "user");
/** The last runs before this one, newest first: [{ start, events }]. */
function before(run, since = "") {
  let files = [];
  try { files = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl") && f !== `${run}.jsonl`).map((f) => ({ f: path.join(runsDir(), f), at: fs.statSync(path.join(runsDir(), f)).mtimeMs })); } catch {}
  return files.sort((a, b) => b.at - a.at).slice(0, LAST).map(({ f }) => { const all = events(f); return { start: all.find((e) => e.type === "start"), events: all }; }).filter((r) => r.start && r.start.at > since);
}

const TIME_UP = 2680; // seconds. Before a job said `late` itself, this was the limit
const ranOut = (e) => e.late || (e.state !== "done" && e.seconds >= TIME_UP);
/** [first tries, those that needed a stronger model or failed] at jobs of this difficulty. One that went wrong after running out of time says nothing about how hard it was: router.mjs sees to who gets such jobs. */
function weak(runs, level) {
  const jobs = runs.flatMap((r) => [...Map.groupBy(r.events.filter((e) => e.type === "job" && e.difficulty), (e) => e.job).values()]);
  const bad = (j) => j.at(-1).state === "failed" || j.at(-1).model !== j[0].model;
  const ended = jobs.filter((j) => j[0].difficulty === level && ["done", "failed"].includes(j.at(-1).state) && !(bad(j) && j.some(ranOut)));
  return [ended.length, ended.filter(bad).length];
}
const answers = (runs) => {
  const asked = runs.flatMap((r) => r.events.filter((e) => e.type === "question" && e.state === "answered" && r.events.some((o) => o.state === "open" && o.id === e.id)));
  return [asked.length, asked.filter((e) => !e.unanswered).length];
};
const pushes = (runs) => { const x = runs.flatMap((r) => r.events.filter((e) => e.type === "debate" && e.from === "Lead" && e.push)); return [x.length, x.filter((e) => e.stance !== "dispute").length]; };
const ideas = (runs) => {
  const x = runs.map((r) => ({ had: r.events.some((e) => e.type === "said" && e.who === "Wildcard"), taken: r.events.some((e) => e.type === "debate" && e.from === "Lead" && e.to === "Wildcard" && e.stance !== "dispute") })).filter((r) => r.had);
  return [x.length, x.filter((r) => r.taken).length];
};

/** Counts in the runs that are most alike and enough: this project and caller, then this caller. */
const enough = (sets, count, least) => sets.map(count).find(([n]) => n >= least) ?? [0, 0];

/**
 * { config, levels, changes }. `levels` says at which difficulty a job starts instead ({ easy: "medium" }), `changes` is for the log.
 * `options` are what this run was started with. MNM_FIT=off leaves everything as it is set, for tests and to compare.
 */
export function fit(config, { root, run = "", from = "user", options = {} }) {
  if (process.env.MNM_FIT === "off") return { config, levels: {}, changes: [] };
  const own = { ...readJson(configFile()), ...options }, theirs = (k) => Object.hasOwn(own, k), all = before(run, tuned(root).since);
  const mine = all.filter((r) => callerOf(r.start) === from), here = (r) => r.start.project === root;
  const alike = [mine.filter(here), mine], work = [all.filter(here), all], out = { ...config }, levels = {}, changes = [];
  const say = (knob, to, plain) => changes.push({ knob, to, plain });

  const [asked, heard] = enough(alike, answers, RULES.asked);
  if (!theirs("away") && !theirs("askTimeout") && config.ask && !config.away && asked && heard / asked <= RULES.answered) {
    out.away = true;
    say("away", true, `Questions are written down but not waited for, because ${heard} of the last ${asked} were answered when ${from === "agent" ? "an agent" : "you"} started the run.`);
  }
  const [pushed, moved] = enough(alike, pushes, RULES.steps);
  if (!theirs("pushes") && config.pushes?.length && pushed && moved / pushed <= RULES.used) { out.pushes = []; say("pushes", false, `The "can it be better, faster, cheaper" questions are left out, because ${moved} of the last ${pushed} answers changed a plan.`); }
  const [dreamt, taken] = enough(alike, ideas, RULES.steps);
  if (!theirs("wildcard") && config.wildcard && dreamt && taken / dreamt <= RULES.used) { out.wildcard = false; say("wildcard", false, `The Wildcard is left out, because ${taken} of its last ${dreamt} ideas were used.`); }
  for (const [level, up] of [["easy", "medium"], ["medium", "hard"]]) {
    const [n, bad] = enough(work, (runs) => weak(runs, level), RULES.jobs);
    if (n && bad / n >= RULES.weak) { levels[level] = up; say(`${level} jobs`, up, `${level === "easy" ? "Easy" : "Medium"} jobs start with a stronger model, because ${bad} of the last ${n} needed one or failed. Doing it twice costs more.`); }
  }
  return { config: out, levels, changes };
}
