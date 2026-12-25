// What MnM's own agents hear about mods: a line for each that is on, what else the library has, and how to look at one or ask the user for one.
import { mnm } from "../basics/config.mjs";
import { oneLine } from "./command.mjs";
import { shelf } from "./modlibrary.mjs";
import { list } from "./store.mjs";

const RANK = { bad: 0, warn: 1, ok: 2 };
/** For the run `id`: at most 6 that are on, those with trouble first, and 8 to ask for; or "". What a mod reports is data from a script. */
export function modsNow(id = "") {
  try {
    const on = list().filter((m) => m.state === "on").sort((a, b) => (RANK[a.status?.level] ?? 3) - (RANK[b.status?.level] ?? 3)).slice(0, 6)
      .map((m) => `- ${m.id}, ${oneLine(m.name, 60)}: ${oneLine(m.about, 120)}${m.status ? ` Last report (${m.status.at.slice(0, 16).replace("T", " ")} UTC), ${m.status.level}: "${m.status.text}"` : ""}`);
    const more = shelf().slice(0, 8).map((m) => `- ${m.id}: ${oneLine(m.about, 120)}`), run = id ? ` --run ${id}` : "";
    return [
      ...(on.length ? [...on, `When your task touches one of these, read it with \`${mnm()} mods show <id>${run}\`: you get its numbers, and the user sees its screen beside the job. Waiting for something it reports: \`${mnm()} mods wait <id> "level!=ok"${run}\`, or any field of it.`] : []),
      ...(more.length ? [`The user doesn't have these. Only when one would really help this job: \`${mnm()} mods ask <id> --why "<what for>"${run}\`. They get a popup and decide.`, ...more] : []),
    ].join("\n");
  } catch { return ""; }
}
