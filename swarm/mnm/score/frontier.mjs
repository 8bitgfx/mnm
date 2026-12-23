// Which version to start the next attempt from: one that is best on some case. Ported 1:1 from https://github.com/gepa-ai/gepa/blob/a1c0d03/src/gepa/gepa_utils.py, with
// the front for each case from core/state.py and the acceptance on a few cases from strategies/acceptance.py. Scores are higher-is-better.

/** Case -> the programs with the best score there. `programs`: [{ case: score }], with cases missing where one was never run. */
export function paretoFronts(programs) {
  const best = {}, fronts = {};
  programs.forEach((scores, i) => {
    for (const [c, s] of Object.entries(scores)) {
      if (!(c in best) || s > best[c]) { best[c] = s; fronts[c] = [i]; } else if (s === best[c]) fronts[c].push(i);
    }
  });
  return fronts;
}

/** Without the programs whose every case somebody else covers, the weakest by `scores` first. */
export function removeDominated(fronts, scores) {
  const where = new Map(), left = Object.fromEntries(Object.entries(fronts).map(([c, f]) => [c, f.length]));
  for (const [c, f] of Object.entries(fronts)) for (const p of f) where.set(p, [...(where.get(p) ?? []), c]);
  const dominated = new Set();
  for (const p of [...where.keys()].sort((a, b) => (scores[a] < scores[b] ? -1 : scores[a] > scores[b] ? 1 : 0))) {
    if (!where.get(p).every((c) => left[c] > 1)) continue;
    dominated.add(p);
    for (const c of where.get(p)) left[c]--;
  }
  return Object.fromEntries(Object.entries(fronts).map(([c, f]) => [c, f.filter((p) => !dominated.has(p))]));
}

/** One program at random, each as likely as the number of cases it is best on. */
export function selectCandidate(fronts, scores, random) {
  const list = Object.values(removeDominated(fronts, scores)).flat();
  return list.length ? list[Math.floor(random() * list.length)] : null;
}

/** GEPA's gate before the full evaluation (ImprovementOrEqualAcceptance): the sum over the same few cases must not be lower. `slack` is what noise explains. */
export const improvesOrEqual = (before, after, slack = 0) => after.reduce((a, x) => a + x, 0) >= before.reduce((a, x) => a + x, 0) - slack;
