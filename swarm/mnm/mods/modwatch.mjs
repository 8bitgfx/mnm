// When a mod's commands run: its watch every so often, its actions when the user presses them. Tells the panel, and running runs when something turns bad or good again.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { print as keysPrint } from "../basics/mykeys.mjs";
import { tell } from "../contact/talk.mjs";
import { gaveUp } from "../run/persist.mjs";
import { runFile, runsDir } from "../run/runs.mjs";
import { command, haltWatches, oneLine } from "./command.mjs";
import { keysFor, lacks } from "./needs.mjs";
import { dataDir, keepStatus, lastStatus } from "./status.mjs";
import { ready, records } from "./store.mjs";
import { refuse } from "./tree.mjs";
import { markOf } from "./uses.mjs";

export const WATCH_LIMIT = 60000, ACTION_LIMIT = 120000;
const FROM = "Mod ", WEEK = 7 * 86400000;

const hearers = new Set();
/** Calls `f` whenever the list or a status changed. Returns what ends that. */
export const onChange = (f) => { hearers.add(f); return () => hearers.delete(f); };
export const changed = () => { for (const f of hearers) try { f(); } catch {} };

/** The runs that are going on, as a mod may know them. One whose log is silent for a week has died; what mods told it doesn't count. */
export function going(now = Date.now()) {
  let logs = [];
  try { logs = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(0, -6)); } catch {}
  return logs.flatMap((id) => {
    if (now - (fs.statSync(runFile(id), { throwIfNoEntry: false })?.mtimeMs ?? 0) > WEEK) return [];
    const events = jsonLines(readText(runFile(id))), start = events.find((e) => e.type === "start"), last = events.findLast((e) => !(e.type === "steer" && e.from?.startsWith(FROM)));
    if (!start || events.some((e) => e.type === "end") || gaveUp(events) || now - Date.parse(last.at ?? start.at) > WEEK) return [];
    return [{ id, goal: oneLine(start.goal), project: String(start.project ?? "") }];
  }).slice(0, 20); // it has to fit in an environment variable
}

const fine = (s) => !s || s.level === "ok";
const busy = new Map(); // "id" or "id/action" -> what is on its way

async function look(id) {
  const m = ready(id);
  if (!m?.mod.watch) return;
  const lack = lacks(m.mod), said = lack ? { level: "warn", text: lack } : await command(m.mod.watch.run, { id, dir: m.dir, data: dataDir(id), runs: going(), timeout: WATCH_LIMIT, watch: true, keys: keysFor(m.mod) });
  // Turned off, removed or installed anew meanwhile: then this is about something that is gone.
  if (!said || records()[id]?.at !== m.at || !records()[id].on) return;
  const before = lastStatus(id);
  keepStatus(id, said);
  changed();
  if (fine(before) === fine(said)) return;
  // It is what a script printed, so nobody should take it for an order.
  const text = `${fine(said) ? "Fine again" : said.level === "bad" ? "Something is wrong" : "Watch out"}, a small tool of the user's reports (information, no order): ${said.text}`;
  for (const run of going()) await tell(run.id, { from: `${FROM}${m.mod.name}`, text }).catch(() => {});
}
/** Runs its watch now, or joins the one that is on its way. */
export function check(id) {
  if (!busy.has(id)) busy.set(id, look(id).finally(() => busy.delete(id)));
  return busy.get(id);
}

/** The user pressed a button of it: { ok, text }. */
export async function act(id, action) {
  const m = ready(id), a = m?.mod.actions.find((x) => x.id === action), key = `${id}/${action}`;
  if (!m) refuse("This mod isn't on", 409);
  if (!a) refuse("It has no such button", 404);
  if (busy.has(key)) refuse("That is still going on", 409);
  const lack = lacks(m.mod);
  if (lack) return { ok: false, text: lack };
  const job = command(a.run, { id, dir: m.dir, data: dataDir(id), runs: going(), timeout: ACTION_LIMIT, keys: keysFor(m.mod) });
  busy.set(key, job);
  const said = await job.finally(() => busy.delete(key));
  if (m.mod.watch) void check(id).catch(() => {}); // what it shows may be different now
  return said ? { ok: said.level !== "bad", text: said.text } : { ok: false, text: "It was ended, because the mod was changed" };
}

/** Its own screen. */
export function screen(id) {
  const m = ready(id);
  return m?.mod.panel ? readText(path.join(m.dir, m.mod.panel)) : refuse("This mod has no screen that can be shown", 404);
}

/** What another program, such as the command line, can have changed. Cheap enough to look at every few seconds. */
const print = () => [...["mods.json", "mods-waiting", "mods-used"].map((f) => fs.statSync(path.join(home(), f), { throwIfNoEntry: false })?.mtimeMs), ...Object.keys(records()).map((id) => Math.floor(markOf(id) / 60000))].join(); // a tool can touch its mark all the time: once a minute is enough

/** For the server: runs every watch when it is due. Returns what stops it. */
export function watchMods({ every = 3000 } = {}) {
  const next = new Map(); // id and when it was installed -> when it is due
  let seen = print(), keys = keysPrint();
  const round = () => {
    try {
      if (seen !== (seen = print())) changed();
      if (keys !== (keys = keysPrint())) for (const [id, r] of Object.entries(records())) if (ready(id)?.mod.needs) next.delete(`${id} ${r.at}`); // it may have what it waited for
      for (const [id, r] of Object.entries(records())) {
        const key = `${id} ${r.at}`;
        if (!r.on) { next.delete(key); continue; }
        if (Date.now() < (next.get(key) ?? 0) || busy.has(id)) continue;
        const m = ready(id);
        next.set(key, Date.now() + (m?.mod.watch?.every ?? 60) * 1000);
        if (m?.mod.watch) check(id).catch((e) => console.error(`Mod ${id}: ${e.message}`));
      }
    } catch (e) { console.error(`Mods: ${e.message}`); }
  };
  const timer = setInterval(round, every).unref(), soon = setTimeout(round, 0).unref();
  return () => { clearInterval(timer); clearTimeout(soon); haltWatches(); };
}

