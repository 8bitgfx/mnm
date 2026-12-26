// Which mods the work uses right now, so that their screens show on MnM's main screen, and what an agent reads of one: the numbers the user sees.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { ID } from "./manifest.mjs";

const dir = () => path.join(home(), "mods-used"), CHAT = "chat", RUNS = 20, RUN = /^[\w-]{1,80}$/;
const file = (id) => path.join(dir(), `${id}.json`);

/** Writes down that a run, or an agent in a chat when there is none, uses this mod. */
export function use(id, run) {
  if (!ID.test(id)) return;
  const now = { ...usedIn(id), [RUN.test(run ?? "") ? run : CHAT]: new Date().toISOString() };
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = `${file(id)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(Object.entries(now).sort((a, b) => b[1].localeCompare(a[1])).slice(0, RUNS))));
  fs.renameSync(tmp, file(id));
}
/** Its own tools touch the file `.used` in its data folder. So a thread that never asks MnM anything, but works with the mod's skill, counts too. */
export const markOf = (id) => fs.statSync(path.join(home(), "mods-data", id, ".used"), { throwIfNoEntry: false })?.mtimeMs ?? 0;
/** { "<run>" or "chat": when it was last used there }. */
export function usedIn(id) {
  const all = readJson(file(id)), mark = ID.test(id) ? markOf(id) : 0;
  const said = Object.fromEntries(Object.entries(all && typeof all === "object" && !Array.isArray(all) ? all : {}).filter(([k, at]) => RUN.test(k) && typeof at === "string" && !Number.isNaN(Date.parse(at))));
  return mark > (Date.parse(said[CHAT] ?? "") || 0) ? { ...said, [CHAT]: new Date(mark).toISOString() } : said;
}
export const forgetUses = (id) => fs.rmSync(file(id), { force: true });
