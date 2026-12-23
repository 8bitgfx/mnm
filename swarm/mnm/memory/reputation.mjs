// How good an entry of the library is: the scoring of Runtime Memory (memory-layer) in JavaScript, with its numbers. Pure.
// Source: https://github.com/runtimenoteslabs/memory-layer/blob/9cb36889d3a303dc51c2f23a2df40986c05ed6d7/src/runtime_memory/core/outcomes.py and retrieval.py
// Theirs: outcome(), recency and score(). Ours: only what counts as an observation (sayings) and as confidence, because our entries say how a try ended:
// a failed try that failed again is a good entry. "failed" here means that the entry itself was contradicted.

const HALF_LIFE_DAYS = 90, FAILURE_WEIGHT = 1.5, PRIOR = 2, RECENCY_HALF_LIFE_DAYS = 30;
const WEIGHTS = { semantic: 0.55, outcome: 0.25, recency: 0.1, confidence: 0.1 };
const GATE = -0.5, POOL = 2;

const days = (at, now) => (at ? Math.max((now - Date.parse(at)) / 86400000, 0) : 0);
/** Each observation halves over HALF_LIFE_DAYS. WORKED adds 1, PARTIAL a quarter. */
function evidence(n, now) {
  let worked = 0, failed = 0;
  for (const s of n.says ?? []) {
    const w = 0.5 ** (days(s.at, now) / HALF_LIFE_DAYS);
    if (s.against) failed += w; else worked += s.sure ? w : w / 4;
  }
  return [worked, failed];
}
/** From -1 to 1. */
export function outcome(n, now = Date.now()) {
  const [worked, failed] = evidence(n, now), f = FAILURE_WEIGHT * failed;
  return (worked - f) / (worked + f + PRIOR);
}
/** Contradicted twice and never confirmed: not told by itself any more. It can still be found. */
export const gated = (n, now = Date.now()) => outcome(n, now) <= GATE;

/** `semantic`: how well it fits, 0 to 1, where 1 is the best fit there is. `doubt`: its files or its package changed since, or what it stands on fell. */
export function score(n, semantic, { doubt = false, now = Date.now() } = {}) {
  const confidence = (n.proven ? 1 : n.shared ? 0.4 : 0.5) * (doubt ? 0.5 : 1);
  return WEIGHTS.semantic * semantic + WEIGHTS.outcome * (outcome(n, now) + 1) / 2 + WEIGHTS.recency * 0.5 ** (days(n.at, now) / RECENCY_HALF_LIFE_DAYS) + WEIGHTS.confidence * confidence;
}

/** rows: [{ n, fit, doubt }]. First the `limit` x POOL that fit best, then the best of those by score: record and age choose among what fits, and never bring in what doesn't. */
export function best(rows, limit, now = Date.now()) {
  const fit = rows.filter((r) => r.fit > 0 && !gated(r.n, now)).sort((a, b) => b.fit - a.fit), top = fit[0]?.fit ?? 1;
  return fit.slice(0, Math.ceil(limit * POOL)).map((r) => ({ ...r, score: score(r.n, r.fit / top, { doubt: !!r.doubt, now }) })).sort((a, b) => b.score - a.score);
}
