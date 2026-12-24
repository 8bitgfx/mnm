// Tunes the numbers an attempt leaves in params.tune.json, on the CPU, without an AI. Successive halving is the inner loop of https://homes.cs.washington.edu/~jamieson/hyperband.html, and the
// local search after it steps through the one-exchange neighbourhood of https://github.com/automl/ConfigSpace/blob/main/src/ConfigSpace/util.py (as SMAC does, which LLaMEA-HPO uses).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJson } from "../basics/files.mjs";
import { middle, read, stagesOf } from "./measure.mjs";
import { needsAlone } from "./static.mjs";
import { coresNow, look } from "../computer/presence.mjs";

export const KNOBS = "params.tune.json";
const ETA = 3, NEIGHBOURS = 4, STDEV = 0.2, COPY_MOST = 500 * 1024 ** 2;
const LINKED = new Set(["node_modules", ".venv", "venv"]);

/** The same numbers for the same seed, so that a step that is done twice does the same (mulberry32). */
export const seeded = (seed) => () => { let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** { name: { value, min, max, int?, log? } }: the ones that can be tuned, or null when there are none. */
export function knobsIn(dir) {
  const raw = readJson(path.join(dir, KNOBS));
  if (!raw || typeof raw !== "object") return null;
  const names = Object.keys(raw).filter((k) => { const x = raw[k]; return x && [x.value, x.min, x.max].every(Number.isFinite) && x.min < x.max && x.value >= x.min && x.value <= x.max && !(x.log && x.min <= 0); });
  return names.length ? { raw, names } : null;
}
const put = (dir, { raw, names }, at) => fs.writeFileSync(path.join(dir, KNOBS), JSON.stringify({ ...raw, ...Object.fromEntries(names.map((k) => [k, { ...raw[k], value: at[k] }])) }, null, 2) + "\n");

/** Between a value and its place from 0 to 1, where steps are equally large everywhere. */
const unit = (k, v) => (k.log ? Math.log(v / k.min) / Math.log(k.max / k.min) : (v - k.min) / (k.max - k.min));
const back = (k, u) => { const v = k.log ? k.min * (k.max / k.min) ** u : k.min + u * (k.max - k.min); return Math.min(k.max, Math.max(k.min, k.int ? Math.round(v) : Number(v.toPrecision(6)))); };

function neighbours({ raw, names }, at, random) {
  const out = [];
  for (const k of names) {
    for (let n = 0; n < NEIGHBOURS; n++) {
      const step = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()) * STDEV, u = Math.min(1, Math.max(0, unit(raw[k], at[k]) + step));
      out.push({ ...at, [k]: back(raw[k], u) });
    }
  }
  return out.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
}

/** Copies of `dir` to measure in side by side. Installed packages are only linked. Fewer when the folder is large. */
async function copies(dir, n) {
  const all = [];
  const size = (d, left) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (left < 0) break; if (e.name === ".git" || LINKED.has(e.name)) continue; const p = path.join(d, e.name); left = e.isDirectory() ? size(p, left) : left - (fs.statSync(p, { throwIfNoEntry: false })?.size ?? 0); } return left; };
  if (n < 1 || size(dir, COPY_MOST / n) < 0) return all;
  for (let i = 0; i < n; i++) {
    const to = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-knobs-"));
    all.push(to);
    await fs.promises.cp(dir, to, { recursive: true, filter: (from) => { const name = path.relative(dir, from).split(path.sep).pop(); return name !== ".git" && !LINKED.has(name); } });
    for (const l of LINKED) if (fs.existsSync(path.join(dir, l))) fs.symlinkSync(path.join(dir, l), path.join(to, l), "junction");
  }
  return all;
}

/** The links go first, so that nothing follows them into the real packages. */
async function clear(all) {
  for (const d of all) { for (const l of LINKED) try { fs.unlinkSync(path.join(d, l)); } catch { try { fs.rmdirSync(path.join(d, l)); } catch {} } await fs.promises.rm(d, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
}

/** How many at once: half of the cores MnM may use now, and only for a score that doesn't move by itself, because company spoils timings. */
export async function lanesNow(steady) {
  if (!steady) return 1;
  await look();
  return Math.max(1, Math.min(8, Math.floor(coresNow() / 2), Math.floor(os.freemem() / (2 * 1024 ** 3))));
}

/** A reading shorter than this many seconds is over before company would pay. */
const QUICK = 0.5;
/**
 * May answers be measured side by side? Shown on one answer: `alone` are its gates with nobody beside it, and now it is read `n` times at once, each in a copy of its own.
 * Yes, when neither the score nor any case is worse by more than it moves by itself; one that never moves may not change at all. { n, drag, why }: how many at once (1: no), what company
 * cost the score, and why not. MNM_SCORE_LANES sets how many are tried, and 1 turns it off.
 */
export async function company(dir, m, alone, { wide = 3, measure = read } = {}) {
  const no = (why) => ({ n: 1, drag: 0, why }), last = alone.at(-1), own = Number(process.env.MNM_SCORE_LANES);
  if (!alone.every((x) => x.valid) || !(last.seconds >= QUICK)) return no("");
  const n = Math.min(wide, own >= 1 ? Math.floor(own) : await lanesNow(true));
  if (n < 2) return no("no room for more");
  const shared = needsAlone(dir, m.files, m.command);
  if (shared) return no(shared);
  const extra = await copies(dir, n - 1).catch(() => []);
  try {
    if (extra.length < n - 1) return no("the folder is too large to copy");
    const t0 = Date.now(), cases = m.held?.length && m.cases?.length ? m.cases : null;
    const got = await Promise.all([dir, ...extra].map((d) => measure(d, m, cases, Math.max(5000, n * last.seconds * 1000))));
    const bad = got.find((x) => !x.valid);
    if (bad) return no(bad.note);
    if (Date.now() - t0 > 0.8 * n * last.seconds * 1000) return no("it takes as long as one after the other");
    const sign = m.better === "lower" ? -1 : 1, samples = alone.flatMap((x) => x.samples).sort((a, b) => a - b), steady = samples[0] === samples.at(-1);
    const worse = (low, high, xs) => (steady && low === high ? xs.some((x) => x !== low) : !((middle(xs.toSorted((a, b) => a - b)) - (low + high) / 2) * sign >= low - high));
    const scores = got.map((x) => x.score);
    if (worse(samples[0], samples.at(-1), scores)) return no("the score changes");
    for (const c of Object.keys(last.ranges ?? {})) {
      const seen = alone.flatMap((x) => x.ranges?.[c] ?? []);
      if (worse(Math.min(...seen), Math.max(...seen), got.map((x) => x.cases?.[c] ?? NaN))) return no("a case changes");
    }
    return { n, drag: Math.max(0, (middle(samples) - middle(scores.sort((a, b) => a - b))) * sign), why: "" };
  } finally { await clear(extra); }
}

/**
 * Searches for better numbers for at most `ms`, and leaves the best in `dir`. `spread`: a gain must be larger than it.
 * Returns { runs, from, to, undo }, or null when nothing better was found, with the file as it was.
 */
export async function tuneKnobs(dir, m, { ms = 60000, lanes = 1, spread = 0, seed = 1, measure = read } = {}) {
  const knobs = knobsIn(dir);
  if (!knobs) return null;
  const { raw, names } = knobs, file = path.join(dir, KNOBS), before = fs.readFileSync(file), end = Date.now() + ms;
  const sign = m.better === "lower" ? -1 : 1, random = seeded(seed), start = Object.fromEntries(names.map((k) => [k, raw[k].value]));
  const extra = await copies(dir, lanes - 1).catch(() => []), dirs = [dir, ...extra], seen = new Map();
  let runs = 0;
  const run = async (at, cases, where) => {
    put(where, knobs, at); runs++;
    const r = await measure(where, m, cases, Math.max(1000, end - Date.now()));
    return r.valid ? r.score * sign : -Infinity;
  };
  /** Scores of all these on these cases, side by side. What there is no time for counts as bad. */
  const scores = async (list, cases) => {
    const out = [], todo = list.map((at, i) => ({ at, i, key: JSON.stringify([cases, at]) }));
    await Promise.all(dirs.map(async (where) => {
      for (let x; (x = todo.shift());) {
        if (!seen.has(x.key)) { if (Date.now() >= end) { out[x.i] = -Infinity; continue; } seen.set(x.key, run(x.at, cases, where)); }
        out[x.i] = await seen.get(x.key);
      }
    }));
    return out;
  };
  try {
    const rungs = [...stagesOf(m), null], first = await run(start, null, dir);
    // A copy that says something else, such as for want of git, is no place to measure.
    if (extra.length && await run(start, null, extra[0]) !== first) dirs.length = 1;
    seen.set(JSON.stringify([null, start]), Promise.resolve(first));
    let best = { at: start, score: first };
    const take = (list, got, slack) => { let moved = false; got.forEach((s, i) => { if (s > best.score + slack) { best = { at: list[i], score: s }; moved = true; } }); return moved; };
    if (rungs.length > 1) { // with one rung, halving is only guessing at full price
      let T = [start, ...Array.from({ length: ETA ** rungs.length - 1 }, () => Object.fromEntries(names.map((k) => [k, back(raw[k], random())])))];
      for (const cases of rungs) {
        const got = await scores(T, cases);
        if (!cases) take(T, got, spread);
        T = T.map((at, i) => ({ at, s: got[i] })).sort((a, b) => b.s - a.s).slice(0, Math.max(1, Math.floor(T.length / ETA))).map((x) => x.at);
      }
    }
    const few = rungs.length > 1 ? rungs.at(-2) : null;
    for (let moved = true; moved && Date.now() < end;) {
      moved = false;
      const near = neighbours(knobs, best.at, random), [here] = few ? await scores([best.at], few) : [];
      while (near.length && !moved && Date.now() < end) {
        let some = near.splice(0, dirs.length);
        if (few) { const got = await scores(some, few); some = some.filter((_, i) => got[i] >= here); }
        moved = take(some, await scores(some, null), spread);
      }
    }
    if (best.at === start) { fs.writeFileSync(file, before); return null; }
    put(dir, knobs, best.at);
    return { runs, from: start, to: best.at, undo: () => fs.writeFileSync(file, before) };
  } catch (e) { fs.writeFileSync(file, before); throw e; } finally { await clear(extra); }
}
