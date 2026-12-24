// Is one version better than another, by their scores on the same cases? Plain statistics for `kit race`: no runs, no files.

const SAME = 1e-9; // a smaller relative difference is rounding
/**
 * Cases both have scores for before anything is said, how sure it must be to drop a version, and to name a winner. Whoever leads was picked by the same
 * scores, which doubles the chance of a false alarm, so WIN is half of the usual 0.05. DROP is lower because it is asked after every case.
 */
export const LEAST = 4, DROP = 0.005, WIN = 0.025;

/**
 * How much better `a` is than `b` on one case, as a part of the larger of the two: 0.1 is 10% better, -0.1 is 10% worse. So a case with scores of a
 * million counts as much as one with scores of 3, a swap only changes the sign, and zero and negative scores work. Never beyond 1 either way.
 */
export function gap(a, b, better = "lower") {
  const most = Math.max(Math.abs(a), Math.abs(b)), d = most ? (a / most - b / most) * (better === "lower" ? -1 : 1) : 0;
  return Math.abs(d) < SAME ? 0 : Math.max(-1, Math.min(1, d));
}

export const mean = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 0);

/** The chance of a value above `t` in Student's distribution with `df` degrees of freedom (exact, Abramowitz and Stegun 26.7.3 and 26.7.4). */
export function above(t, df) {
  const at = Math.atan(t / Math.sqrt(df)), c = Math.cos(at) ** 2, odd = df % 2;
  let term = odd ? Math.cos(at) : 1, sum = df === 1 ? 0 : term;
  for (let k = odd ? 3 : 2; k <= df - 2; k += 2) sum += (term *= ((k - 1) / k) * c);
  const inside = odd ? (2 / Math.PI) * (at + Math.sin(at) * sum) : Math.sin(at) * sum;
  return Math.max(0, Math.min(1, (1 - inside) / 2));
}

/** Paired t-test, one-sided: the chance of a mean this far above zero when there is no difference. */
export function tTest(xs) {
  const n = xs.length, m = mean(xs);
  if (n < 2) return 1;
  const se = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1) / n);
  return se > 1e-12 ? above(m / se, n - 1) : m > 0 ? 0 : 1;
}

/** The same without assuming a bell curve: of all ways to flip the signs, how many give a mean at least this high. Equal cases say nothing. Above 14 the t-test is good enough. */
export function flipTest(xs) {
  const d = xs.filter(Boolean), n = d.length, all = 2 ** n, sum = d.reduce((a, x) => a + x, 0);
  if (n > 14) return tTest(xs);
  let hits = 0;
  for (let k = 0; k < all; k++) { let s = 0; for (let i = 0; i < n; i++) s += k & (1 << i) ? -d[i] : d[i]; if (s >= sum - 1e-12) hits++; }
  return hits / all;
}

/** Of `n` cases that only one of two solved, the chance that one of them has at least `k` when both are as good. */
export function signTest(k, n) {
  let p = 0, c = 1;
  for (let i = 0; i <= n; i++) { if (i >= k) p += c / 2 ** n; c = (c * (n - i)) / (i + 1); }
  return Math.min(1, p);
}

/**
 * Two versions over the cases both had a turn on. `a` and `b` are Maps of case to score, null where it failed.
 * { n, gap, won, lost, solved, missed, p, sure }: cases with two scores, a's mean gap there, where a and b were better, cases only a and only b solved, and the chance of this without a difference.
 * `sure`: that chance by the t-test alone, for dropping early, when the exact test can't be below 1 in 16 yet.
 */
export function compare(a, b, better) {
  const both = [...a.keys()].filter((c) => b.has(c)), scored = both.filter((c) => a.get(c) !== null && b.get(c) !== null), d = scored.map((c) => gap(a.get(c), b.get(c), better));
  const t = tTest(d), flip = flipTest(d);
  return { n: d.length, gap: mean(d), won: d.filter((x) => x > 0).length, lost: d.filter((x) => x < 0).length,
    solved: both.filter((c) => a.get(c) !== null && b.get(c) === null).length, missed: both.filter((c) => a.get(c) === null && b.get(c) !== null).length, p: Math.max(t, flip), sure: flip <= 1 / 16 ? t : 1 };
}

/**
 * Is the version that `c` compares the leader with clearly worse, so that it may stop? "score", "failures" or null. `rivals`: how many are compared with the
 * leader. More of them, and a look after every case, find a difference by chance more often, so it has to be surer than for a single look.
 */
export function clearlyWorse(c, rivals = 1) {
  if (c.solved - c.missed >= LEAST && signTest(c.solved, c.solved + c.missed) <= 1 / 16) return "failures";
  return c.n >= LEAST && c.missed <= c.solved && c.gap > 0 && c.sure <= DROP / rivals ? "score" : null;
}

/** Does the first one in `c` beat the other for good? Never when it failed where the other did not. */
export const beatsClearly = (c, rivals = 1) => !c.missed && ((c.n >= LEAST && c.gap > 0 && c.p <= WIN / rivals) || (c.gap >= 0 && signTest(c.solved, c.solved) <= WIN / rivals));

/** The versions, best first, by how they do against the others over `cases`. A failure counts as the worst gap here, so nobody leads by failing on what is hard. The order given decides a tie. */
export function ranked(results, cases, better) {
  const vs = (a, b) => (a === null ? (b === null ? 0 : -1) : b === null ? 1 : gap(a, b, better));
  const strength = new Map([...results].map(([v, r]) => [v, mean([...results].flatMap(([w, s]) => (w === v ? [] : cases.map((c) => vs(r.get(c), s.get(c))))))]));
  return [...results.keys()].sort((a, b) => strength.get(b) - strength.get(a));
}
