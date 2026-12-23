// What MnM changes about itself for one project, from what its runs showed: how long a worker may take, how many test files run side by side,
// and which tests are slow. By plain code or by an agent that says why, always within LIMITS. Checks, models and money aren't in here: only the user changes those.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJson } from "./files.mjs";
import { bookFile } from "./notes.mjs";

/** minutes: for one turn of a worker. lanes: test files side by side at most; what the computer can take still counts. */
export const LIMITS = { minutes: { least: 30, normal: 45, most: 90 }, lanes: { least: 1, normal: 256, most: 256 } };
const file = (root) => path.join(path.dirname(bookFile(root)), "tune.json");
const whole = (n) => (Number.isInteger(n) ? n : null);

/** { minutes, lanes, slow: [{ file, seconds }], why: [{ at, knob, from, to, why, by }] }. A broken or hand-edited file never leaves the limits. */
export function tuned(root) {
  const saved = readJson(file(root)) ?? {}, out = { slow: Array.isArray(saved.slow) ? saved.slow.filter((s) => typeof s?.file === "string" && s.seconds > 0).slice(0, 5) : [], why: Array.isArray(saved.why) ? saved.why.slice(-20) : [], seen: Array.isArray(saved.seen) ? saved.seen.slice(-200) : [], since: typeof saved.since === "string" ? saved.since : "" };
  for (const [k, l] of Object.entries(LIMITS)) out[k] = Math.min(l.most, Math.max(l.least, whole(saved[k]) ?? l.normal));
  return out;
}
function save(root, t) {
  fs.mkdirSync(path.dirname(file(root)), { recursive: true });
  const tmp = `${file(root)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(t));
  fs.renameSync(tmp, file(root));
}

/** Sets one knob. Returns the change, or null when it stands there already. Throws on a knob or a value nobody may set. */
export function tune(root, knob, value, why, by = "MnM") {
  const l = Object.hasOwn(LIMITS, knob) ? LIMITS[knob] : null, to = Number(value);
  if (!l) throw new Error(`Nobody tunes "${knob}". There is: ${Object.entries(LIMITS).map(([k, x]) => `${k} (${x.least} to ${x.most}, normally ${x.normal})`).join(", ")}`);
  if (!Number.isInteger(to) || to < l.least || to > l.most) throw new Error(`${knob} goes from ${l.least} to ${l.most}`);
  if (!String(why ?? "").trim()) throw new Error("Say why: --why \"<what you measured>\"");
  const t = tuned(root), change = { at: new Date().toISOString(), knob, from: t[knob], to, why: String(why).replace(/\s+/g, " ").trim().slice(0, 300), by };
  if (t[knob] === to) return null;
  save(root, { ...t, [knob]: to, why: [...t.why, change] });
  return change;
}
/** Back to normal. What runs before now showed doesn't count any more, for fit.mjs neither. */
export const untune = (root) => save(root, { since: new Date().toISOString() });

/**
 * What the events of a run say should change: [{ key, knob, to, why }]. `key` names the evidence, so that the same is never counted twice.
 * Two workers out of time are no accident any more, one is. Tests that only fail beside others get fewer beside them.
 * What isn't needed any more goes back towards normal, so that one bad day doesn't slow a project down for good.
 */
export function lessons(run, events, now, cores = os.availableParallelism()) {
  const tries = events.filter((e) => e.type === "job" && ["done", "failed", "retrying"].includes(e.state)), late = tries.filter((e) => e.late), out = [];
  const step = Math.floor(late.length / 2);
  if (step && late.length * 3 >= tries.length) out.push({ key: `${run} minutes ${step}`, knob: "minutes", to: Math.min(LIMITS.minutes.most, now.minutes + 15), why: `${late.length} of ${tries.length} tries ran out of time` });
  const normal = LIMITS.minutes.normal, longest = Math.max(0, ...tries.map((e) => e.seconds ?? 0));
  if (now.minutes > normal && tries.length >= 6 && !late.length && longest < normal * 48) out.push({ key: `${run} minutes back`, knob: "minutes", to: Math.max(normal, now.minutes - 15), why: `the longest of ${tries.length} tries took ${Math.round(longest / 60)} minutes` });
  const split = events.filter((e) => e.type === "gate").flatMap((e) => (e.results ?? []).filter((r) => r.split)), shy = new Set(split.flatMap((r) => r.flaky ?? []));
  if (shy.size >= 2) out.push({ key: `${run} lanes ${Math.floor(shy.size / 2)}`, knob: "lanes", to: Math.max(LIMITS.lanes.least, Math.floor(Math.min(now.lanes, cores) / 2)), why: `${shy.size} tests failed beside others and passed alone` });
  if (now.lanes < LIMITS.lanes.normal && split.length >= 3 && !shy.size) out.push({ key: `${run} lanes back`, knob: "lanes", to: Math.min(LIMITS.lanes.normal, now.lanes * 2), why: `${split.length} test runs in a row had no trouble side by side` });
  return out;
}
/** Learns from a run while it goes on, so that what broke once doesn't break the same way an hour later. Returns the changes. */
export function learn(root, run, events, cores) {
  const changes = [];
  for (const l of lessons(run, events, tuned(root), cores)) {
    const t = tuned(root);
    if (t.seen.includes(l.key)) continue;
    save(root, { ...t, seen: [...t.seen, l.key] });
    const c = tune(root, l.knob, l.to, l.why);
    if (c) changes.push(c);
  }
  return changes;
}
/** Remembers which test files took longest, for whoever writes the next ones. */
export function slowOnes(root, slow) {
  const t = tuned(root);
  if (JSON.stringify(t.slow) !== JSON.stringify(slow)) save(root, { ...t, slow });
}
/** A change in words, for the run's log. */
export const inWords = (c) => ({ minutes: `Workers get ${c.to} minutes here instead of ${c.from}, because ${c.why}.`, lanes: `At most ${c.to} test files run side by side here, because ${c.why}.` })[c.knob];
