// Which installed mods join a run as a professional pack, by the words of its goal, and the copy of each that the run keeps: an update or a change halfway changes nothing for it.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readText } from "../basics/files.mjs";
import { phrase } from "../basics/words.mjs";
import { ready, records } from "./store.mjs";
import { copy, gone, hashOf } from "./tree.mjs";
import { use } from "./uses.mjs";

/** Signs that say nothing about a field. `mods check` turns them down. */
export const GENERIC = new Set("a the and app application analysis api bug build check code computer create data design develop development feature file files fix function help make model new optimize page performance plan program project python report research review risk run script server software system task test testing tests tool update user web website work write".split(" "));
/** How many may join one run. */
export const MOST = 3;

const plain = (s) => String(s ?? "").normalize("NFKC").toLowerCase(), patterns = new Map();
/** A sign as a whole word or phrase: "option" isn't in "optional", and "walk forward" is in "walk-forward" and "walk_forward". */
function whole(sign) {
  const parts = plain(sign).split(/[\s_-]+/).filter(Boolean).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return parts.length ? new RegExp(`(?<![\\p{L}\\p{N}_])${parts.join("[\\s_-]+")}(?![\\p{L}\\p{N}_])`, "u") : /(?!)/;
}
/** Those of the signs that are in the text. */
export function matched(signs, text) {
  const t = plain(text);
  return (signs ?? []).filter((s) => (patterns.get(s) ?? patterns.set(s, whole(s)).get(s)).test(t));
}
const length = (signs) => signs.join(" ").split(/[\s_-]+/).length;
/** Sorts what is most about the goal to the front: [signs found, words in those, words of its name and what it does]. */
export function relevance({ signs, name, about }, goal) {
  const found = matched(signs, goal), has = new Set(phrase(goal ?? ""));
  return [found.length, found.length ? length(found) : 0, new Set(phrase(`${name ?? ""}. ${about ?? ""}`).filter((w) => !w.includes("+") && has.has(w))).size];
}
/** For `sort`: the higher list first. */
export const byRelevance = (a, b) => a.map((n, i) => b[i] - n).find((d) => d) ?? 0;

/** The mods that fit the goal, the strongest first: installed, on, and with the files the user said yes to. `because`: the signs that were in it. */
export function fitting(goal) {
  return Object.keys(records()).sort().flatMap((id) => {
    const m = ready(id), because = m?.mod.team ? matched(m.mod.team.signs, goal) : [];
    return because.length ? [{ ...m, because }] : [];
  }).sort((a, b) => byRelevance([a.because.length, length(a.because)], [b.because.length, length(b.because)])).slice(0, MOST);
}

const place = (run) => path.join(home(), "mods-joined", run), own = (run, id) => path.join(place(run), id);
/** Puts the installed mod in the run's own folder. Throws when those aren't the files of `hash`. */
function freeze(run, { mod, dir, files, hash }) {
  const to = own(run, mod.id);
  copy(dir, to, files);
  if (hashOf(to) !== hash) throw new Error("its files changed just now");
  return to;
}
/** The skill for the run's agents: they start without the user's skills. Apart from the frozen copy, because running a tool can leave files beside it. */
function tools(run, mod, dir) {
  if (!mod.skill) return "";
  const to = path.join(place(run), ".skills", mod.id);
  fs.cpSync(path.join(dir, mod.skill), to, { recursive: true });
  return to.replaceAll("\\", "/");
}

/** Has the mods that fit join the run. What it returns is all the run needs to know, as plain JSON, so that a run that goes on later has the same. A mod that can't join holds up nothing: `failed` says why. */
export function join(run, goal) {
  const packs = [], failed = [];
  for (const m of fitting(goal)) {
    const { mod, hash, because } = m, { experts, rules, checks } = mod.team;
    try {
      const dir = freeze(run, m);
      packs.push({
        id: mod.id, name: mod.name, hash, because, experts, checks, skill: tools(run, mod, dir),
        rules: rules ? readText(path.join(dir, rules)).replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n\t]|[\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, "").trim() : "",
      });
      use(mod.id, run);
    } catch (e) { failed.push({ id: mod.id, name: mod.name, why: e.message }); }
  }
  return { packs, failed };
}

/** The run's copy of a pack, ready for its commands: { dir }, or { why } it can't be used. The user's "off" also counts for a run that is going on. */
export function kept(run, { id, hash }) {
  const dir = own(run, id), sound = () => { try { return hashOf(dir) === hash; } catch { return false; } };
  if (!records()[id]?.on) return { why: "The mod was turned off or removed during the run" };
  if (sound()) return { dir };
  const m = ready(id);
  try { if (m?.hash === hash) return { dir: freeze(run, m) }; } catch {}
  return { why: "The run's copy of this mod was changed or is gone" };
}

/** Once the run is over. */
export const leave = (run) => { try { gone(place(run)); } catch {} };
