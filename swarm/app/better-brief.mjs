// When the user says so (`improve learn`), never by itself, because it costs dozens of calls: looks for a better brief on what later runs showed to be wrong (evolve.mjs), uses it on this computer, and takes it back when it does
// worse (override.mjs). At most one search a week for each role, only with something new to learn from, while no run is going on and plenty of the limits is left.
import { loadConfig } from "../mnm/basics/config.mjs";
import { better, hashOf, jot, log, put, refused, suspects, takeBack, textOf, worse } from "../mnm/improve/override.mjs";
import { cases, grade, ROLES, roleOf } from "../mnm/improve/cases.mjs";
import { asker, CALLS, engine, evolve, fewest, pick, tooFew, write } from "../mnm/improve/evolve.mjs";
import { ofMnm } from "../mnm/improve/noticed.mjs";
import { projects } from "../mnm/run/runs.mjs";
import { running } from "./update.mjs";
import fs from "node:fs";

const WEEK = 7 * 24 * 3600000, AMPLE = 50; // percent of a limit that has to be left
/** A thread needs a project that T3 Code knows: the one MnM worked on last. */
export const lastProject = () => projects().find((p) => !ofMnm(p.project) && fs.existsSync(p.project))?.project;
const WORLD = {
  running, engine, pick: () => pick(null, { least: AMPLE }), ask: asker,
  project: lastProject,
};

/** Is there something to learn for a role: a case that the brief of now got wrong, one that no search has seen, enough of them, and no search this week? */
function worthIt(id, all) {
  const last = log().findLast((l) => l.what === "search" && l.role === id), now = hashOf(textOf(id));
  if (last && Date.now() - Date.parse(last.at) < WEEK) return false;
  return all.some((c) => c.brief === now && grade(c, c.answer).score < 1) && all.some((c) => !last?.cases?.includes(c.id)) && !tooFew(all) && fewest(all.length) <= CALLS;
}
const todo = () => (loadConfig().contribute === "off" ? [] : Object.keys(ROLES).map((id) => { const all = cases(id); return { id, all, bad: suspects(id, all), search: worthIt(id, all) }; }).filter((t) => t.bad.length || t.search));
export const toLearn = () => todo().length > 0;

/** One look. False when something stands in the way now. */
export async function learn(world = {}) {
  const w = { ...WORLD, ...world };
  for (const { id, all, bad } of todo()) {
    const project = w.project();
    if (!project || await w.running()) return false;
    const role = roleOf(id), m = await w.pick().catch(() => null);
    if (!m) return false;
    const ask = w.ask(m, role, project);
    let back = false;
    for (const c of bad) if (!back && await worse(id, c, ask)) back = takeBack(id, c.id);
    if (back || !worthIt(id, all)) continue;
    if (!w.program) try { w.engine(); } catch { continue; } // no uv here, so nothing is spent
    jot("search", id, { cases: all.map((c) => c.id) }); // before it spends anything, so that a search that breaks off isn't started again and again
    const r = await evolve({ ...role, text: () => textOf(id) }, all, { ask, ...(w.program && { program: w.program }) });
    const used = r.state === "won" && !refused(id, r.text);
    const file = await write(role, all, r, { judge: m.model, write: m.model, used });
    if (used) put(id, r.text, { won: r.won, sure: r.split.confirm.length > 0, file }); else jot("found nothing", id, { file });
  }
  return true;
}

/** For the list and the panel, the newest first: [{ at, text, more }], and whether a better brief is in use. */
export function learned() {
  const of = (l) => {
    const name = ROLES[l.role]?.name ?? l.role;
    if (l.what === "new") return { text: `The ${name} works with better instructions.`, more: `They got ${l.won?.length ?? 0} of your earlier cases right that the old ones got wrong, and lost none.${l.sure ? " That was confirmed on cases kept apart for it." : " There were too few cases to keep some apart to confirm it."} Only on this computer. If a later run shows that they do worse, "improve learn" brings the old ones back. Off brings them back now.` };
    if (l.what === "back") return { text: `The ${name} has the old instructions back.`, more: l.why ? "The new ones got something wrong in a later run that the old ones get right." : "You took the new ones back." };
    return l.what === "found nothing" ? { text: `Looked for better instructions for the ${name}. The ones in use stay.`, more: "Nothing was shown to be better, so nothing changed." } : null;
  };
  return { using: Object.keys(ROLES).filter((id) => better(id)), did: log().map((l) => ({ at: l.at, ...of(l) })).filter((l) => l.text).slice(-5).reverse() };
}
/** Takes back every better brief, as the user asked. */
export const undo = () => Object.keys(ROLES).filter((id) => takeBack(id)).map((id) => ROLES[id].name);
