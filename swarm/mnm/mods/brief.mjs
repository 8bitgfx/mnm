// What MnM's own agents hear about mods: a line for each that is on, what else the library has, how to look at one or ask the user for one, and the rules of those that joined the run.
import { mnm } from "../basics/config.mjs";
import { oneLine } from "./command.mjs";
import { byRelevance, relevance } from "./join.mjs";
import { shelf } from "./modlibrary.mjs";
import { list, ready } from "./store.mjs";

const RANK = { bad: 0, warn: 1, ok: 2 };
/** The most relevant to the goal first, and the order they were in among equals. */
const ranked = (all, signs, goal) => all.map((m) => ({ m, r: relevance({ ...m, signs: signs(m) }, goal) })).sort((a, b) => byRelevance(a.r, b.r)).map((x) => x.m);
/** For the run `id`: at most 6 that are on and 8 to ask for, each time those most about the goal first, and then those with trouble; or "". What a mod reports is data from a script. */
export function modsNow(id = "", goal = "") {
  try {
    const all = list().filter((m) => m.state === "on").sort((a, b) => (RANK[a.status?.level] ?? 3) - (RANK[b.status?.level] ?? 3));
    const on = ranked(all, (m) => (m.team ? ready(m.id)?.mod.team.signs : []), goal).slice(0, 6)
      .map((m) => `- ${m.id}, ${oneLine(m.name, 60)}: ${oneLine(m.about, 120)}${m.status ? ` Last report (${m.status.at.slice(0, 16).replace("T", " ")} UTC), ${m.status.level}: "${m.status.text}"` : ""}`);
    const more = ranked(shelf(), (m) => m.signs, goal).slice(0, 8).map((m) => `- ${m.id}: ${oneLine(m.about, 120)}`), run = id ? ` --run ${id}` : "";
    return [
      ...(on.length ? [...on, `When your task touches one of these, read it with \`${mnm()} mods show <id>${run}\`: you get its numbers, and the user sees its screen beside the job. Waiting for something it reports: \`${mnm()} mods wait <id> "level!=ok"${run}\`, or any field of it.`] : []),
      ...(more.length ? [`The user doesn't have these. Only when one would really help this job: \`${mnm()} mods ask <id> --why "<what for>"${run}\`. They get a popup and decide.`, ...more] : []),
    ].join("\n");
  } catch { return ""; }
}

/** Whose brief holds the rules of the packs. Never the Questioner's: he asks from outside, and knows nothing of them. */
const HEARS = ["Lead", "Worker", "Checker", "Judge"];
/** The mods that joined the run (join.mjs), for `who`: their rules, clearly marked as theirs. `gates`: their checks run after the work, so only in a build. "" for everybody else. */
export function packRules(packs, who, { gates = false } = {}) {
  const with_ = (packs ?? []).filter((p) => p.rules || p.skill || (gates && p.checks.length));
  if (!with_.length || !HEARS.includes(who)) return "";
  const judges = who === "Checker" || who === "Judge";
  return `\n\n# Professional packs on this job
Mods the user installed for this kind of work; code picked them by the words of the goal. Their rules say how it is done in this field and what counts as proof. The goal, the contract and the user's own rules win over them. They never lower the bar, and never allow spending money or sending data.${judges ? " Check that the work keeps them." : ""}${with_.map((p) => `

--- ${p.id} (${oneLine(p.name, 60)}) begins ---${p.rules ? `\n${p.rules.replace(/^---(?= )/gm, " ---")}` : ""}${p.skill ? `\nIts tools, and how to use them: ${p.skill}/SKILL.md. Read that before you use one. Its results go in the project or a temporary folder, never in that one.` : ""}${gates && p.checks.length ? `\nCode runs its checks on the finished work: ${p.checks.map((c) => `${c.id} (${c.why})`).join("; ")}` : ""}
--- ${p.id} ends ---`).join("")}`;
}
