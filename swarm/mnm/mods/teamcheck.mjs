// The checks of the mods that joined a run: each runs on the folder being checked, and its result looks like that of a project's own check (checks/gates.mjs).
import path from "node:path";
import { inTurn } from "../computer/slots.mjs";
import { command, oneLine } from "./command.mjs";
import { kept } from "./join.mjs";
import { dataDir } from "./status.mjs";

export const CHECK_LIMIT = 60000;

/** Runs one: { level, text }, or { broken: true, text } when it said nothing that counts. */
export const checkOnce = (check, { id, dir, data, project, timeout = CHECK_LIMIT }) =>
  command(check.run, { id, dir, data, project: path.resolve(project), timeout, strict: true }).then((r) => r ?? { broken: true, text: "It was ended, because the mod was changed" });

/**
 * All checks of these packs on `project`. `bad` fails the work with its text as the problem. One that crashes, hangs or talks nonsense is `broken`: no pass, and nobody's fault,
 * so it blocks nothing (`known`) and the result says so. `known`: { name: [texts] } that were bad before this work.
 */
export async function teamChecks(run, packs, project, known = {}) {
  const one = async (p, c, { dir, why }) => {
    const name = `${p.id}: ${c.id}`, base = { name, cmd: c.run, mod: p.id };
    const r = why ? { broken: true, text: why } : await checkOnce(c, { id: p.id, dir, data: dataDir(p.id), project }).catch((e) => ({ broken: true, text: oneLine(e.message) }));
    if (r.broken) return { ...base, ok: false, known: true, broken: true, failing: null, said: r.text, log: `This check of a mod could not run, so it says nothing about the work: ${r.text}` };
    if (r.level !== "bad") return { ...base, ok: true, known: false, failing: null, said: r.text, log: "" };
    return { ...base, ok: false, known: !!known[name]?.includes(r.text), failing: [r.text], log: `${r.text}\nWhat it is for: ${c.why}` };
  };
  // Those of one mod share a turn, and a light one: they only read.
  const all = (packs ?? []).filter((p) => p.checks.length).map((p) => inTurn(() => { const at = kept(run, p); return Promise.all(p.checks.map((c) => one(p, c, at))); }, { light: true }));
  return (await Promise.all(all)).flat();
}
/** What these results found wrong, by name, for `known`. */
export const badOf = (results) => Object.fromEntries((results ?? []).filter((r) => r.mod && !r.ok && !r.broken).map((r) => [r.name, r.failing]));
