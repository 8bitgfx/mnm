// Runs one command of a mod in its folder, with a time limit, and reads the line of JSON it ends with.
import fs from "node:fs";
import { sh } from "../basics/shell.mjs";
import { masked } from "../basics/mykeys.mjs";
import { parseJson } from "../basics/files.mjs";
import { endTree } from "../checks/underway.mjs";

const LEVELS = ["ok", "warn", "bad"], TEXT = 200, DATA = 50000;
/** Text of a script on one line, capped. */
export const oneLine = (text, most = TEXT) => { const s = String(text ?? "").replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069\s]+/gu, " ").trim(); return s.length > most ? `${s.slice(0, most - 1)}…` : s; };

/** { level, text, data? } when it is one, or null. */
export function statusOf(said) {
  if (!LEVELS.includes(said?.level) || typeof said.text !== "string" || !oneLine(said.text)) return null;
  const big = said.data !== undefined && JSON.stringify(said.data).length > DATA;
  return big ? { level: "bad", text: `Its data is over ${DATA / 1000} KB` } : { level: said.level, text: oneLine(said.text), ...(said.data != null && { data: said.data }) };
}

const going = new Map(); // mod -> Set of { pid, watch, over }
/** Ends what a mod is running and waits for it, or its folder can't be removed on Windows. */
export async function halt(id) {
  const all = [...(going.get(id) ?? [])];
  for (const g of all) { g.halted = true; if (g.pid) endTree(g); }
  await Promise.all(all.map((g) => g.over));
}
/** Ends every watch, for when the server stops. An action that the user clicked goes on. */
export const haltWatches = () => { for (const all of going.values()) for (const g of all) if (g.watch && g.pid) { g.halted = true; endTree(g); } };

/** Always a status. Null when `halt` ended it, because then nobody asked for that any more. `keys`: { NAME: value } for its environment; none of them comes back in what it says.
 * `project`: the folder a check is about, as MNM_PROJECT. `strict`: a command that crashed, hung or talked nonsense gives { broken: true, text }, because for a check that is no verdict. One that ends its
 * "bad" with exit code 1 did judge, and its data doesn't matter. */
export async function command(run, { id, dir, data, runs = [], timeout, watch = false, keys = {}, project, strict = false }) {
  fs.mkdirSync(data, { recursive: true });
  // No .pyc files: the mod's own folder has to stay as the user approved it.
  const env = { ...keys, MNM_MOD_DATA: data, MNM_RUNS: JSON.stringify(runs), PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8", ...(project && { MNM_PROJECT: project }) };
  const wrong = (text) => (strict ? { broken: true, text } : { level: "bad", text });
  const g = { watch, pid: null }, job = sh(run, dir, { timeout, env, apart: true, began: (pid) => { g.pid = pid; } });
  g.over = job.then(() => {}, () => {});
  const all = going.get(id) ?? going.set(id, new Set()).get(id);
  all.add(g);
  const r = await job.catch((e) => ({ ok: false, code: null, out: e.message, printed: "" }));
  all.delete(g);
  for (const k of ["printed", "out"]) r[k] = masked(r[k], Object.values(keys));
  if (g.halted) return null;
  if (r.late) return wrong(`It took longer than ${timeout / 1000} s, so it was ended`);
  const lines = (text) => text.split(/\r?\n/).filter((l) => l.trim()), last = lines(r.printed).at(-1), json = parseJson(last ?? ""), said = statusOf(strict && json ? { ...json, data: undefined } : json);
  if (strict && said?.level === "bad" && r.code === 1) return said;
  if (!r.ok) return wrong(oneLine(`It failed (exit code ${r.code}): ${said?.text ?? lines(r.out).at(-1) ?? "it said nothing"}`));
  return said ?? wrong(oneLine(last ? `Its last line isn't {"level","text"}: ${last}` : "It printed nothing"));
}
