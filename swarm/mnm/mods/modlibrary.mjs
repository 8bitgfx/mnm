// The library: a git repo of mods whose main branch the user trusts. Keeps a copy of it, says what is new, and gets one mod out of it.
import fs from "node:fs";
import path from "node:path";
import { home, LIBRARY, libraryRepo } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { iconOf, ID, readMod, runsOf } from "./manifest.mjs";
import { needsOf } from "./needs.mjs";
import { cloned, modsIn } from "./source.mjs";
import { install, list, offer, offerFrom, ready, records } from "./store.mjs";
import { copy, gone, hashOf, refuse, same } from "./tree.mjs";

const HOUR = 3600000, AGAIN = 60000; // after a try that failed
const place = (...p) => path.join(home(), "mods-library", ...p);

/** What the copy holds: { repo, commit, at, mods: { id: hash } }, or null. The copy of another repo is none of this one's. */
function copyNow() {
  const now = readJson(place("now.json"));
  return now?.repo === libraryRepo() && /^[0-9a-f]{40,64}$/.test(now.commit) && now.mods && typeof now.mods === "object" ? now : null;
}

const fetchIt = (repo) => cloned(repo, (top, commit) => {
  const mods = {};
  for (const dir of modsIn(top)) try {
    const { mod, files } = readMod(dir, { git: true }), hash = hashOf(dir, files), to = place(commit, mod.id);
    if (Object.hasOwn(mods, mod.id)) continue;
    let there = null;
    try { there = hashOf(to); } catch {}
    if (there !== hash) copy(dir, to, files);
    mods[mod.id] = hash;
  } catch {} // one broken mod must not hide the others
  // The list goes in last and in one move, so whoever reads meanwhile sees all of the old copy or all of the new one.
  fs.mkdirSync(place(), { recursive: true });
  const tmp = place(`now.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ repo, commit, at: new Date().toISOString(), mods }));
  fs.renameSync(tmp, place("now.json"));
  for (const f of fs.readdirSync(place(), { withFileTypes: true })) if (f.isDirectory() && f.name !== commit) try { gone(place(f.name)); } catch {}
}, { branch: "main", timeout: 60000 });

let going = null, failed = null; // { repo, ... } one at a time in this program, and the last that failed
/** Brings the copy up to date when it is older than an hour, or `fresh`. Returns why that didn't work, or null. */
async function renew(fresh) {
  const repo = libraryRepo(), now = copyNow();
  if (!fresh && now && Math.abs(Date.now() - Date.parse(now.at)) < HOUR) return null;
  if (!fresh && failed?.repo === repo && Date.now() - failed.at < AGAIN) return failed.why;
  if (going?.repo !== repo) {
    const mine = { repo, job: fetchIt(repo).then(() => { failed = null; return null; }, (e) => { failed = { repo, at: Date.now(), why: e.message }; return e.message; }) };
    going = mine;
    void mine.job.then(() => { if (going === mine) going = null; });
  }
  return going.job;
}

function have(id, hash, all) {
  const r = all[id];
  return !r ? "no" : r.hash === hash ? "yes" : same(r.from, libraryRepo()) ? "older" : "other";
}

/** A mod in the copy, checked against the hash from when it was fetched. Throws when it isn't there or isn't that any more. */
function open(id, now) {
  if (typeof id !== "string" || !Object.hasOwn(now?.mods ?? {}, id)) refuse(`There is no mod "${id}" in the library`, 404);
  const dir = place(now.commit, id), { mod, files } = readMod(dir);
  if (mod.id !== id || hashOf(dir, files) !== now.mods[id]) refuse("The copy of the library was changed on this computer. Look for new ones, then try again", 409);
  return { mod, dir, hash: now.mods[id] };
}

/** { mods, at, why? }. Without a connection it is the copy, and `why` says so. */
export async function library({ fresh = false } = {}) {
  const wrong = await renew(fresh), now = copyNow(), all = records();
  const mods = Object.keys(now?.mods ?? {}).sort().flatMap((id) => {
    try {
      const { mod, dir, hash } = open(id, now);
      return [{ id, name: mod.name, about: mod.about, version: mod.version, runs: runsOf(mod), hash, panel: !!mod.panel, ...iconOf(mod, dir), skill: !!mod.skill, ...(mod.team && { team: true }), ...(mod.needs && { needs: needsOf(mod) }), have: have(id, hash, all) }];
    } catch { return []; }
  });
  return { mods, at: now?.at ?? null, ...(wrong && { why: now ? "The library can't be reached right now, so this is the copy from last time." : `The library can't be reached. ${wrong}` }) };
}

/**
 * Gets one. What is on main there has the user's yes already, so it goes in at once. It waits for a click instead when that would replace a mod
 * from somewhere else. And, unless the user asked themselves (`mine`): when they turned it off, when its files were changed, or when
 * MNM_MODS_REPO names another repo than theirs, because an agent can set that too.
 * `seen`: the hash of what they were shown. Returns "in", "waits" or "same".
 */
export async function get(id, { seen, mine = false } = {}) {
  const wrong = seen === undefined || !copyNow() ? await renew(false) : null, now = copyNow();
  if (!now) refuse(`The library can't be reached. ${wrong}`, 502);
  let m;
  try { m = open(id, now); } catch (e) {
    if (e.status !== 409) throw e;
    // Somebody wrote in the copy. Fetching it again mends that.
    if (await renew(true)) throw e;
    m = open(id, copyNow());
  }
  if (seen !== undefined && seen !== m.hash) refuse("The library has another version of it now. Look at it again", 409);
  const r = records()[id], state = r && list().find((x) => x.id === id).state, has = have(id, m.hash, records());
  if (has === "yes" && state === "on") return "same";
  const waits = has === "other" || (!mine && ((r && state !== "on") || !same(libraryRepo(), LIBRARY)));
  offerFrom(m.dir, { from: libraryRepo(), commit: copyNow().commit }, { again: true });
  if (waits) return "waits";
  await install(id, m.hash);
  return "in";
}

/** An agent asks the user for one: `what` is an id in the library, or a folder or git link with the id of one in it. It waits, and the panel shows a popup. Returns { id, same }. */
export async function askFor(what, id, { why, run } = {}) {
  if (!ID.test(what)) return offer(what, id, { why, run });
  const wrong = await renew(false), now = copyNow();
  if (!now) refuse(`The library can't be reached. ${wrong}`, 502);
  const m = open(what, now), r = records()[what];
  if (r?.on && r.hash === m.hash && ready(what)) return { id: what, same: true };
  return offerFrom(m.dir, { from: libraryRepo(), commit: now.commit }, { again: true, why, run });
}

/** What the copy has that the user doesn't, without asking the network: [{ id, name, about, signs }]. */
export function shelf() {
  const now = copyNow(), all = records();
  return Object.keys(now?.mods ?? {}).sort().flatMap((id) => { try { if (all[id]) return []; const { name, about, team } = open(id, now).mod; return [{ id, name, about, signs: team?.signs ?? [] }]; } catch { return []; } });
}
