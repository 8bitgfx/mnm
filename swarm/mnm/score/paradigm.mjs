// When attempts stop paying, new ideas; each used a few times, with its outcome. Ported 1:1 from https://github.com/skydiscover-ai/skydiscover/blob/0d932b6/skydiscover/optimize/search/adaevolve/paradigm/tracker.py
// `Yield` is the decayed reward per visit of https://github.com/skydiscover-ai/skydiscover/blob/0d932b6/skydiscover/optimize/search/adaevolve/adaptation.py (MultiDimensionalAdapter, one dimension).
// Scores here are higher-is-better. The defaults are smaller than theirs: a run has ten attempts, not hundreds.

export class ParadigmTracker {
  constructor({ windowSize = 3, improvementThreshold = 0.05, maxParadigmUses = 2, maxTriedParadigms = 10 } = {}) {
    Object.assign(this, { windowSize, improvementThreshold, maxParadigmUses, maxTriedParadigms });
    this.improvementHistory = []; this.activeParadigms = []; this.usage = {}; this.current = 0; this.triedParadigms = [];
    this.scoreAtGen = 0; this.scoreDuring = 0;
  }
  recordImprovement(improved, best = 0) {
    this.improvementHistory.push(improved ? 1 : 0);
    while (this.improvementHistory.length > this.windowSize) this.improvementHistory.shift();
    if (this.activeParadigms.length && best > this.scoreDuring) this.scoreDuring = best;
  }
  improvementRate() {
    const h = this.improvementHistory;
    return h.length ? h.reduce((a, x) => a + x, 0) / h.length : 0;
  }
  isStagnating() {
    if (this.improvementHistory.length < this.windowSize || this.hasActive()) return false;
    return this.improvementRate() < this.improvementThreshold;
  }
  hasActive() {
    if (!this.activeParadigms.length) return false;
    return (this.usage[this.current] ?? 0) >= this.maxParadigmUses ? this.rotate() : true;
  }
  getCurrent() { return this.hasActive() ? this.activeParadigms[this.current] : null; }
  use() {
    if (!this.activeParadigms.length) return;
    this.usage[this.current] = (this.usage[this.current] ?? 0) + 1;
    this.rotate();
  }
  set(paradigms, best) {
    this.archive();
    Object.assign(this, { activeParadigms: paradigms, usage: {}, current: 0, scoreAtGen: best, scoreDuring: best });
  }
  rotate() {
    const n = this.activeParadigms.length;
    for (let i = 0; i < n; i++) {
      const next = (this.current + 1 + i) % n;
      if ((this.usage[next] ?? 0) < this.maxParadigmUses) { this.current = next; return true; }
    }
    return false;
  }
  archive() {
    const gain = this.scoreDuring - this.scoreAtGen;
    this.activeParadigms.forEach((p, i) => {
      if (this.usage[i]) this.triedParadigms.push({ ...p, uses: this.usage[i], improvement: gain, outcome: gain > 0.001 ? "SUCCESS" : "FAILED" });
    });
    this.triedParadigms = this.triedParadigms.slice(-this.maxTriedParadigms);
  }
  previouslyTried() { return this.triedParadigms.map((p) => `${p.outcome}: ${p.idea} (improvement: ${p.improvement >= 0 ? "+" : ""}${p.improvement.toFixed(4)})`); }
}

/** What an attempt brought lately, on average: reward = decay * reward + gain, visits = decay * visits + 1. Starts with one imagined visit worth `prior`. */
export class Yield {
  constructor({ prior = 0.2, decay = 0.7 } = {}) { Object.assign(this, { decay, rewards: prior, visits: 1 }); }
  record(gain) {
    this.visits = this.decay * this.visits + 1;
    this.rewards = this.decay * this.rewards + Math.min(Math.max(gain, 0), 1);
  }
  average() { return this.rewards / this.visits; }
}
