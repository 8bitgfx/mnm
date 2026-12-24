// A score that code measures, for goals like "find the best" or "beat this number". No AI decides who won.
import path from "node:path";
import { bayesianEarlyStop } from "./earlystop.mjs";
import { parseJson } from "../basics/files.mjs";
import { improvesOrEqual } from "./frontier.mjs";
import { sh } from "../basics/shell.mjs";

const MOST = 900000; // ms for one reading

const numbers = (o) => (o && typeof o === "object" && !Array.isArray(o) ? Object.fromEntries(Object.entries(o).filter(([, v]) => Number.isFinite(v))) : null);
/**
 * The last line of the output that is JSON: { "valid": true, "score": 1.23, "note"?: "...", "cases"?: { name: score }, "gaps"?: { name: how much better it could get, 0 to 1 } }
 */
function reading(out) {
  for (const l of out.trim().split("\n").reverse()) {
    const v = parseJson(l);
    if (!v || typeof v !== "object" || !("valid" in v)) continue;
    const cases = numbers(v.cases), gaps = numbers(v.gaps);
    return { valid: v.valid === true && Number.isFinite(v.score), score: Number(v.score), note: String(v.note ?? "").slice(0, 300), ...(cases && { cases }), ...(gaps && { gaps }) };
  }
  return null;
}
const invalid = (note, more) => ({ valid: false, score: null, spread: 0, samples: [], note, ...more });

/** One reading. `cases`: only these, which the ruler gets as MNM_CASES. Null: all but the held-out ones, by name, so that they are never measured by mistake; a ruler without any runs what it has. */
export async function read(dir, m, cases = null, timeout = MOST) {
  const some = cases ?? (m.held?.length && m.cases?.length ? m.cases : null);
  const r = await sh(m.command, dir, { timeout, ...(some && { env: { MNM_CASES: some.join(",") } }) }), v = reading(r.out);
  if (!v) return invalid(r.late ? "It took far too long" : `The ruler printed no score: ${r.out.trim().slice(-300)}`);
  return v.valid && r.ok ? v : invalid(v.note || "The ruler says this answer is not valid");
}

/** What comes before everything: the smallest case, then the first third. None for a ruler that names no cases. */
export function stagesOf({ cases = [] }) {
  if (cases.length < 2) return [];
  return [cases.slice(0, 1), ...(cases.length > 3 ? [cases.slice(0, Math.max(2, Math.ceil(cases.length / 3)))] : [])];
}

/**
 * Summary statistics for repeated measurements: mean, standard deviation, standard error, and 95% Student-t margin.
 * Uses exact 95% critical values for small n (df 1..10) and 1.96 above.
 */
export function uncertainty(samples) {
  const xs = (Array.isArray(samples) ? samples : []).filter(Number.isFinite);
  const n = xs.length;
  if (!n) return { n: 0, mean: null, std: 0, se: 0, margin: 0, low: null, high: null };
  const mean = xs.reduce((a, x) => a + x, 0) / n;
  if (n < 2) return { n, mean, std: 0, se: 0, margin: 0, low: mean, high: mean };
  const variance = xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1);
  const std = Math.sqrt(variance), se = std / Math.sqrt(n);
  const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228];
  const t = n - 1 <= T95.length ? T95[n - 2] : 1.96;
  const margin = t * se;
  return { n, mean, std, se, margin, low: mean - margin, high: mean + margin };
}

export const middle = (s) => (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2);
/**
 * Measures an answer in stages, each dearer than the one before: the smallest case, a few, everything, and everything again only when it may win.
 * `best`: what it has to beat. `spread` is how much the score moves by itself. One after the other, because two at once would spoil timings.
 * `lost`: it is valid, but no better on the first few cases, so nobody measured the rest. `sure`: it passed the cheap stages before.
 */
export async function gate(dir, m, best = null, { times = 3, cases = null, sure = false } = {}) {
  const known = best?.valid ? best : null, sign = m.better === "lower" ? -1 : 1;
  const patience = known?.seconds ? Math.min(MOST, Math.max(60000, known.seconds * 10000)) : MOST;
  for (const some of cases || sure ? [] : stagesOf(m)) {
    const r = await read(dir, m, some, patience);
    if (!r.valid) return invalid(r.note, { stage: some.join(", ") });
    if (some.length < 2 || !known?.cases || !some.every((c) => c in known.cases && c in (r.cases ?? {}))) continue;
    if (!improvesOrEqual(some.map((c) => known.cases[c] * sign), some.map((c) => r.cases[c] * sign), known.spread)) {
      return invalid(`Worse than the best on ${some.map((c) => `${c} (${r.cases[c]}, best ${known.cases[c]})`).join(", ")}, so the rest was not measured`, { lost: true, stage: some.join(", "), cases: r.cases });
    }
  }
  const seen = [], t0 = Date.now();
  while (seen.length < times) {
    const v = await read(dir, m, cases);
    if (!v.valid) return v;
    seen.push(v);
    // A score that never moves needs one reading to lose.
    if (known?.samples?.length > 1 && !known.spread && (v.score - known.score) * sign <= 0) break;
    const { stop, prediction } = bayesianEarlyStop(seen.map((x) => x.score * sign), known ? known.score * sign : -Infinity);
    if (stop && (prediction === "fails" || (known ? beats(m, known, summed(seen)) : seen.every((x) => x.score === v.score)))) break;
  }
  return { ...summed(seen), seconds: (Date.now() - t0) / 1000 / seen.length };
}
function summed(seen) {
  const samples = seen.map((v) => v.score).sort((a, b) => a - b), { note, cases, gaps } = seen.find((v) => v.score === samples[samples.length >> 1]);
  // How far each case moved by itself: what company may cost it at most (knobs.mjs).
  const ranges = cases && Object.fromEntries(Object.keys(cases).map((c) => { const all = seen.map((v) => v.cases?.[c]).filter(Number.isFinite); return [c, [Math.min(...all), Math.max(...all)]]; }));
  return { valid: true, score: middle(samples), spread: samples.at(-1) - samples[0], samples, note, ...(cases && { cases, ranges }), ...(gaps && { gaps }) };
}

/** The score on the cases no worker is told about, or null when this ruler can't measure them. */
export async function heldOut(dir, m, best = null) {
  const s = await gate(dir, m, best, { cases: m.held });
  return s.valid && !m.held.every((c) => c in (s.cases ?? {})) ? null : s;
}
/**
 * Better on the shown cases and not on the held-out ones: fitted to what it saw, so it doesn't win. Where the ruler says that no held-out case
 * can get better (`gaps`), not getting worse is enough.
 */
export function holds(m, best, x) {
  if (!best.held || !x.held) return !best.held;
  const full = best.held.valid && m.held?.every((c) => best.held.gaps?.[c] <= 0.001);
  return full ? x.held.valid && !beats(m, x.held, best.held) : beats(m, best.held, x.held);
}

/** Is this file one of the ruler's own? The Lead writes their names by hand: `./ruler.mjs`, a whole folder `bench/`. */
export const isRuler = (m, file) => (m.files ?? []).some((f) => {
  const own = path.posix.normalize(String(f).trim().replace(/\\/g, "/")).replace(/\/$/, "");
  return file === own || file.startsWith(`${own}/`);
});

/** A score as people read it. */
export const show = (s) => (s.valid ? String(Number(s.score.toPrecision(6))) : "no valid answer");

/**
 * Does `b` beat `a` by more than measurement noise? A valid answer beats none.
 * When both carry `samples` (n >= 2), also requires the mean gap to exceed the combined standard error margin.
 */
export function beats(m, a, b) {
  if (!b.valid) return false;
  if (!a.valid) return true;
  const sign = m.better === "lower" ? -1 : 1;
  const medianGain = (b.score - a.score) * sign;
  if (!(medianGain > Math.max(a.spread ?? 0, b.spread ?? 0))) return false;
  if (Array.isArray(a.samples) && Array.isArray(b.samples) && a.samples.length >= 2 && b.samples.length >= 2) {
    const ua = uncertainty(a.samples), ub = uncertainty(b.samples);
    const meanGain = (ub.mean - ua.mean) * sign;
    const noise = Math.sqrt(ua.se ** 2 + ub.se ** 2) * 1.96;
    if (!(meanGain > noise)) return false;
  }
  return true;
}
export const reached = (m, a) => a.valid && Number.isFinite(m.target) && (m.better === "lower" ? a.score <= m.target : a.score >= m.target);

/** True when a valid candidate beat best/before, or fell within spread or relative tolerance of best. */
export function nearMiss(ruler, best, candidate, before = null, tolerance = 0.05) {
  if (!candidate?.valid) return false;
  if (!best?.valid || beats(ruler, best, candidate) || (before?.valid && beats(ruler, before, candidate))) return true;
  const gap = ruler.better === "lower" ? candidate.score - best.score : best.score - candidate.score;
  return gap <= Math.max(best.spread ?? 0, candidate.spread ?? 0, Math.abs(best.score) * tolerance);
}

/** Deduplicates near-miss candidates by idea, keeps the best score per idea, sorts best-first, and caps at limit. */
export function archiveCandidates(ruler, archive = [], candidates = [], limit = 5) {
  const byIdea = new Map();
  for (const c of [...archive, ...candidates]) {
    const key = String(c?.idea ?? "").trim().toLowerCase();
    if (!key || !Number.isFinite(c?.score)) continue;
    const prev = byIdea.get(key);
    if (!prev) { byIdea.set(key, c); continue; }
    const better = ruler.better === "lower" ? c.score < prev.score : c.score > prev.score;
    const tie = c.score === prev.score && (c.spread ?? 0) < (prev.spread ?? 0);
    if (better || tie) byIdea.set(key, c);
  }
  return [...byIdea.values()]
    .sort((a, b) => (ruler.better === "lower" ? a.score - b.score : b.score - a.score) || ((a.spread ?? 0) - (b.spread ?? 0)))
    .slice(0, limit);
}
