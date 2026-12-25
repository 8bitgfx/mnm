// Which mods there are: offered ones wait, and only what the user said yes to is installed. ~/.mnm/mods.json holds that yes, with a hash of the files it was for.
import fs from "node:fs";
import path from "node:path";
import { home, LIBRARY } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { halt, oneLine } from "./command.mjs";
import { iconOf, ID, readMod, runsOf } from "./manifest.mjs";
import { askKeys, needsOf } from "./needs.mjs";
import { dropSkills, putSkill } from "./skills.mjs";
import { withSource } from "./source.mjs";
import { dataDir, forgetStatus, lastStatus } from "./status.mjs";
import { copy, gone, hashOf, refuse, same } from "./tree.mjs";
import { forgetUses, use, usedIn } from "./uses.mjs";

export const modDir = (id) => path.join(home(), "mods", id);
const waitDir = (id) => path.join(home(), "mods-waiting", id), waitNote = (id) => `${waitDir(id)}.json`;
const listFile = () => path.join(home(), "mods.json");

export const records = () => { const all = readJson(listFile()); return Object.fromEntries(Object.entries(all && typeof all === "object" ? all : {}).filter(([id, r]) => ID.test(id) && r && typeof r === "object")); };
function record(id, now) {
  const all = records();
  if (now) all[id] = now; else delete all[id];
  fs.mkdirSync(home(), { recursive: true });
  const tmp = `${listFile()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(all, null, 2)}\n`);
  fs.renameSync(tmp, listFile());
}
const known = (id) => (typeof id === "string" && ID.test(id) ? id : refuse("id must be that of a mod"));
const waiting = () => { try { return fs.readdirSync(path.join(home(), "mods-waiting"), { withFileTypes: true }).filter((f) => f.isDirectory() && ID.test(f.name)).map((f) => f.name); } catch { return []; } };

/** A mod in the folder that bears its name, with its hash, or { why } it can't be used. */
function look(id, dir) {
  try {
    const { mod, files } = readMod(dir);
    if (mod.id !== id) refuse(`mod.json: its id is ${mod.id} now`);
    return { mod, files, dir, hash: hashOf(dir, files) };
  } catch (e) { return { why: e.message }; }
}

/** The installed mod when it may run now: it is on, and its files are those the user said yes to. Else null. */
export function ready(id) {
  const r = records()[id];
  if (!r?.on) return null;
  const m = look(id, modDir(id));
  return m.mod && m.hash === r.hash ? { ...m, at: r.at } : null;
}

/** Everything, for the panel. */
export function list() {
  const all = records(), offered = new Set(waiting());
  return [...new Set([...Object.keys(all), ...offered])].sort().map((id) => {
    const r = all[id], offer = offered.has(id) ? look(id, waitDir(id)) : null, now = r ? look(id, modDir(id)) : offer, changed = !!r && (!now.mod || now.hash !== r.hash);
    const note = offer ? readJson(waitNote(id)) : null, from = (r ?? note)?.from, used = usedIn(id), state = !r || changed ? "waiting" : r.on ? "on" : "off", status = state === "on" ? lastStatus(id) : null;
    return {
      id, name: now.mod?.name ?? id, about: now.mod?.about ?? `This can't be used: ${now.why}`, version: now.mod?.version ?? "", state, ...(changed && { changed }), ...(state === "waiting" && now.hash && { hash: now.hash }), ...(from && { from }),
      runs: now.mod ? runsOf(now.mod) : [], panel: !!now.mod?.panel, ...(now.mod?.app && { app: true }), ...iconOf(now.mod, now.dir), skill: !!now.mod?.skill, ...(now.mod?.team && { team: true }), actions: (now.mod?.actions ?? []).map(({ run, ...a }) => a), ...(now.mod?.needs && { needs: needsOf(now.mod) }),
      ...(status && { status }), ...(r && offer?.mod && { update: { hash: offer.hash, version: offer.mod.version, runs: runsOf(offer.mod), from: note?.from, ...(offer.mod.needs && { needs: needsOf(offer.mod) }) } }),
      ...(note?.why && { ask: { why: oneLine(note.why, 300), by: note.run ? "MnM's team" : "Your agent", at: note.at } }), official: same(offer ? note?.from : from, LIBRARY), ...(Object.keys(used).length && { used }),
    };
  });
}

/** Puts the mod in `dir` where it waits for the user. Runs nothing. Returns its id, and `same` when exactly that is installed already; `again`: also then. */
export function offerFrom(dir, { from: where, commit }, { again = false, why, run } = {}) {
  const { mod, files } = readMod(dir, { git: true }), r = records()[mod.id];
  if (!again && r && hashOf(dir, files) === r.hash && look(mod.id, modDir(mod.id)).hash === r.hash) return { id: mod.id, same: true };
  copy(dir, waitDir(mod.id), files);
  fs.writeFileSync(waitNote(mod.id), JSON.stringify({ from: where, ...(commit && { commit }), ...(why && { why, ...(run && { run }) }), at: new Date().toISOString() }));
  return { id: mod.id, same: false };
}
/** `o`: { why, run } when an agent asks the user for it, who then sees a popup. */
export const offer = (from, id, o) => withSource(from, id, (dir, source) => offerFrom(dir, source, o));
/** The user's no to what waits. What is installed stays as it is. */
export function decline(id) {
  if (!waiting().includes(known(id))) refuse(`There is no mod ${id} waiting`, 404);
  dropOffer(id);
}
/** What became of a mod that an agent asked for: "in", "no", or "waits". */
export const standsAt = (id) => (waiting().includes(id) ? "waits" : ready(id) ? "in" : "no");

const dropOffer = (id) => { gone(waitDir(id)); fs.rmSync(waitNote(id), { force: true }); };

/** The user's yes: what waits goes in, or the changed files of an installed one count from now on. `seen`: the hash of what they were shown, so that files changed since then don't go in on that click. */
export async function install(id, seen) {
  const offered = waiting().includes(known(id)), old = records()[id];
  if (!offered && !old) refuse(`There is no mod ${id} waiting`, 404);
  const next = look(id, offered ? waitDir(id) : modDir(id));
  if (!next.mod) refuse(next.why);
  if (seen !== undefined && seen !== next.hash) refuse("Its files changed since you looked. Look at it again", 409);
  const { from, commit, why, run } = (offered ? readJson(waitNote(id)) : old) ?? {};
  await halt(id);
  if (offered) {
    try { copy(next.dir, modDir(id), next.files); } catch (e) { refuse(`Its folder is in use (${e.code ?? e.message}). Try again in a minute`, 409); }
    if (hashOf(modDir(id)) !== next.hash) refuse("Its files changed just now. Look at it again", 409);
  }
  forgetStatus(id);
  record(id, { on: true, hash: next.hash, from, ...(commit && { commit }), at: new Date().toISOString() });
  if (offered) dropOffer(id);
  putSkill({ ...next, dir: modDir(id) });
  askKeys(next.mod);
  if (why) use(id, run); // asked for in the middle of a task, so it is part of it
}

export async function turn(id, on) {
  const r = records()[known(id)];
  if (!r) refuse(`There is no mod ${id} installed`, 404);
  if (typeof on !== "boolean") refuse("on must be true or false");
  const m = look(id, modDir(id));
  if (on && m.hash !== r.hash) refuse("Its files changed since you said yes. Install it again", 409);
  if (r.on === on) return;
  record(id, { ...r, on });
  forgetStatus(id); // an old one says nothing about now
  if (on) return putSkill(m);
  dropSkills(id);
  await halt(id);
}

/** With its data and its skill. Also throws away one that only waits. */
export async function remove(id) {
  if (!records()[known(id)] && !waiting().includes(id)) refuse(`There is no mod ${id}`, 404);
  record(id, null); // first, so that nothing of it starts any more
  dropSkills(id);
  forgetUses(id);
  await halt(id);
  try { dropOffer(id); gone(modDir(id)); gone(dataDir(id)); } catch (e) { refuse(`${id} is off for good, but some of its files are still in use (${e.code ?? e.message})`, 409); }
}

/** Asks the user once more for the keys that an installed one waits for. */
export function needKeys(id) {
  const m = ready(known(id));
  if (!m) refuse("This mod isn't on", 409);
  askKeys(m.mod);
}

/** After MnM was installed again, or an agent was added: the skills of what is on. */
export function putSkills(user) {
  for (const id of Object.keys(records())) { const m = ready(id); if (m) putSkill(m, user); }
}
