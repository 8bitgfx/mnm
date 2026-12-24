// The better brief this computer found for a role (evolve.mjs), in ~/.mnm/briefs/<role>.json: which text a run uses, putting one in, and taking it back.
// It only stands in for the very text it was tried against. Once MnM's own text changes, a slot is missing or the file is broken, MnM's own text counts again,
// and so it does while improving MnM is off. A run writes down which text it had, so that a later wrong answer counts against the right one.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { home, loadConfig } from "../basics/config.mjs";
import { jsonLines, readJson, readText } from "../basics/files.mjs";
import { fill, grade, ROLES, roleOf } from "./cases.mjs";
import { lacks, reads, TRIES, verdict } from "./evolve.mjs";

const file = (id) => path.join(home(), "briefs", `${id}.json`), logFile = () => path.join(home(), "briefs", "log.jsonl");
export const hashOf = (text) => crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);

/** What happened to the briefs here, oldest first: { at, what: "search" | "found nothing" | "new" | "back", role, text?, ... }. */
export const log = () => jsonLines(readText(logFile()));
export const jot = (what, role, more = {}) => { fs.mkdirSync(path.dirname(logFile()), { recursive: true }); fs.appendFileSync(logFile(), JSON.stringify({ at: new Date().toISOString(), what, role, ...more }) + "\n"); };

/** The better brief of a role that counts now, or null: { old, text, before, at, looked, ... }. */
export function better(id) {
  const role = roleOf(id), b = readJson(file(id));
  return b && typeof b.text === "string" && b.old === hashOf(role.text()) && !lacks(role, b.text) && loadConfig().contribute !== "off" ? b : null;
}
/** The text a role is given now, with its slots. */
export const textOf = (id) => better(id)?.text ?? roleOf(id).text();

/** For the start of a run: { role: { hash, text? } }, with `text` only where it isn't MnM's own. Nothing in here ever keeps a run from starting. */
export function inUse() {
  try {
    return Object.fromEntries(Object.keys(ROLES).map((id) => { const text = better(id)?.text; return [id, { hash: hashOf(text ?? ROLES[id].text()), ...(text && { text }) }]; }));
  } catch { return {}; }
}
export const hashes = (used) => Object.fromEntries(Object.entries(used).map(([id, { hash }]) => [id, hash]));

/** `brief`, which code made from `args`, with this run's own text (`used`, from its start) in place of MnM's. What code adds behind stays. A brief that is made in another way, such as a later question in the same thread, stays whole. */
export function reword(id, used, args, brief) {
  const text = used?.[id]?.text;
  if (!text) return brief;
  const role = ROLES[id], slots = role.slotsOf(args), usual = fill(role.text(), slots);
  return brief.startsWith(usual) ? fill(text, slots) + brief.slice(usual.length) : brief;
}

const save = (id, b) => { const tmp = `${file(id)}.${process.pid}.tmp`; fs.mkdirSync(path.dirname(tmp), { recursive: true }); fs.writeFileSync(tmp, JSON.stringify(b, null, 2)); fs.renameSync(tmp, file(id)); };
/** Uses `text` from the next run on. `more`: what showed that it is better. */
export function put(id, text, more = {}) {
  const was = better(id)?.text;
  save(id, { role: id, old: hashOf(roleOf(id).text()), text, before: was && was !== text ? was : null, at: new Date().toISOString(), looked: [], ...more });
  jot("new", id, { text: hashOf(text), ...more });
}
/** Uses the one from before again. `why`: the case that showed it, or nothing when the user wants it so. */
export function takeBack(id, why = null) {
  const b = readJson(file(id));
  if (!b) return false;
  if (b.before && why) save(id, { role: id, old: b.old, text: b.before, before: null, at: new Date().toISOString(), looked: b.looked ?? [] }); else fs.rmSync(file(id), { force: true });
  jot("back", id, { text: hashOf(String(b.text)), why });
  return true;
}
/** Was this very text taken back before? Then it isn't put in once more. */
export const refused = (id, text) => log().some((l) => l.what === "back" && l.role === id && l.text === hashOf(text));

/** What later runs got wrong with the better brief, and nobody has looked at yet. */
export const suspects = (id, all) => { const b = better(id); return b ? all.filter((c) => c.brief === hashOf(b.text) && grade(c, c.answer).score < 1 && !b.looked?.includes(c.id)) : []; };
/**
 * Would the brief from before have done better on this case? The same rule as for a new text to win (`verdict`), the other way round: the old one is right in all
 * of 3 tries, and the new one wrong in 2 of 3, of which the run itself was the first. One wrong answer alone can be bad luck, and old and new could both be wrong.
 */
export async function worse(id, c, ask) {
  const b = better(id), now = [grade(c, c.answer).score], was = [], again = async (text) => grade(c, (await ask("answer", fill(text, c.slots) + reads(c))).output).score;
  while (was.length < TRIES) { was.push(await again(b.before ?? roleOf(id).text())); if (was.at(-1) < 1) break; }
  if (was.every((s) => s === 1)) while (now.length < TRIES && now.filter((s) => s < 1).length < 2) now.push(await again(b.text));
  const { ok } = verdict([c], new Map([[c.id, now]]), new Map([[c.id, was]]));
  if (!ok) save(id, { ...b, looked: [...(b.looked ?? []), c.id] });
  return ok;
}
