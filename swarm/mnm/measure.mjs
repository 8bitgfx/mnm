// A score that code measures, for goals like "find the best" or "beat this number". No AI decides who won.
import { parseJson } from "./files.mjs";
import { sh } from "./shell.mjs";

/** The last line of the output that is JSON: { "valid": true, "score": 1.23, "note"?: "..." } */
function reading(out) {
  for (const l of out.trim().split("\n").reverse()) {
    const v = parseJson(l);
    if (!v || typeof v !== "object" || !("valid" in v)) continue;
    return { valid: v.valid === true && Number.isFinite(v.score), score: Number(v.score), note: String(v.note ?? "").slice(0, 300) };
  }
  return null;
}

/**
 * Runs the ruler several times, one after the other, because two at once would spoil timings.
 * An answer must be valid every time. `spread` is how much the score moves by itself.
 */
export async function score(dir, m, { times = 3, timeout = 900000 } = {}) {
  const none = (note) => ({ valid: false, score: null, spread: 0, note });
  const seen = [];
  for (let i = 0; i < times; i++) {
    const r = await sh(m.command, dir, { timeout }), v = reading(r.out);
    if (!v) return none(`The ruler printed no score: ${r.out.trim().slice(-300)}`);
    if (!v.valid || !r.ok) return none(v.note || "The ruler says this answer is not valid");
    seen.push(v);
  }
  const s = seen.map((v) => v.score).sort((a, b) => a - b);
  return { valid: true, score: s[s.length >> 1], spread: s.at(-1) - s[0], note: seen[0].note };
}

/** A score as people read it. */
export const show = (s) => (s.valid ? String(Number(s.score.toPrecision(6))) : "no valid answer");

/** Does `b` beat `a` by more than the score moves by itself? A valid answer beats none. */
export function beats(m, a, b) {
  if (!b.valid) return false;
  if (!a.valid) return true;
  return (m.better === "lower" ? a.score - b.score : b.score - a.score) > Math.max(a.spread, b.spread);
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
