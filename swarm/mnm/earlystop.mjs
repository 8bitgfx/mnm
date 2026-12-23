// Stop measuring again once it is clear who wins. BayesianEarlyStop, ported 1:1 from https://github.com/SakanaAI/ShinkaEvolve/blob/8cd2e65/shinka/utils/eval_stop.py

/** The normal distribution's cumulative probability (Abramowitz and Stegun 26.2.17), for scipy's norm.cdf. */
function cdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
  const tail = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - tail : tail;
}

/** Does the mean of `scores` beat `threshold`? { stop, prediction: "beats" | "fails" | "uncertain" } */
export function bayesianEarlyStop(scores, threshold, { probCutoff = 0.05, minTrials = 2 } = {}) {
  const n = scores.length, says = (stop, prediction) => ({ stop, prediction });
  if (n < minTrials) return says(false, "uncertain");
  const mean = scores.reduce((a, x) => a + x, 0) / n;
  const std = n > 1 ? Math.sqrt(scores.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 1, se = std / Math.sqrt(n);
  if (se < 1e-10) return says(true, mean > threshold ? "beats" : "fails");
  const beats = 1 - cdf((threshold - mean) / se);
  return beats < probCutoff ? says(true, "fails") : beats > 1 - probCutoff ? says(true, "beats") : says(false, "uncertain");
}
