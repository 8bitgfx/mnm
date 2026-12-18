import assert from "node:assert/strict";
import { test } from "node:test";
import * as M from "../../swarm/mnm/measure.mjs";
import { freeze, random } from "./helper.mjs";

const up = { better: "higher" }, down = { better: "lower" };
const s = (score, spread = 0) => ({ valid: true, score, spread });
const no = { valid: false, score: null, spread: 0 };

// "valid attempts within max(best.spread, candidate.spread, |best.score| * 0.05) of best for both higher and lower better, and false for ... clearly worse attempts"
test("P8 the limit counts, in both directions, below zero and at zero", () => {
  for (const [ruler, best, candidate, want] of [
    [up, s(5), s(4.75), true], [up, s(5), s(4.74), false], [up, s(5), s(4), false], [up, s(5), s(5), true],
    [down, s(8), s(8.375), true], [down, s(8), s(8.5), false], [down, s(8), s(80), false],
    [up, s(-100), s(-105), true], [up, s(-100), s(-106), false], [down, s(-100), s(-95), true], [down, s(-100), s(-94), false],
    [up, s(0), s(-0.5), false], [up, s(0), s(-0.5, 1), true], [up, s(0, 1), s(-0.5), true], [down, s(0), s(0.5), false],
  ]) assert.equal(M.nearMiss(ruler, best, candidate), want, `${ruler.better}: ${JSON.stringify([best, candidate])}`);
  assert.equal(M.nearMiss(up, s(5), s(4.75), null, 0), false, "the tolerance can be set");
  assert.equal(M.nearMiss(up, s(5), s(4), null, 0.2), true, "the tolerance can be set");
});

// "nearMiss returns true for valid runner-ups beating best, valid attempts beating before ... and false for invalid"
test("P8 better than where it all began is a near miss, however far from the best, but only beyond the noise; an invalid one never is", () => {
  for (const [ruler, a, b, c] of [[up, 5, 100, 20], [down, 100, 5, 60]]) {
    assert.equal(M.nearMiss(ruler, s(b), s(c), s(a)), true);
    assert.equal(M.nearMiss(ruler, s(b), s(c)), false, "without a before it is just worse");
    assert.equal(M.nearMiss(ruler, s(b), s(c), no), false, "a before that was not valid proves nothing");
    assert.equal(M.nearMiss(ruler, s(b), s(c), s(a, 90)), false, "inside the noise of before");
    assert.equal(M.nearMiss(ruler, s(a), s(b), s(a)), true, "a runner-up that beat the best");
    assert.equal(M.nearMiss(ruler, no, s(a)), true, "the first valid one");
  }
  for (const bad of [no, { ...no, score: 999 }, null, undefined]) for (const best of [s(5), no]) assert.notEqual(M.nearMiss(up, best, bad, s(1)), true);
});

const entry = (idea, score, spread = 0, name = "try 1.1") => ({ name, model: "m", angle: "a", idea, score, spread });

// "archiveCandidates deduplicates by idea keeping the better score, sorts best-first, caps at limit (default 5), and never mutates inputs"
test("P8 the archive keeps one entry for an idea, the better one by the ruler, and refuses what has no score or idea", () => {
  const old = freeze([entry("Cache it", 10, 2, "old"), entry("Sort first", 7)]);
  const come = freeze([entry("  cache IT ", 12, 0, "new"), entry("sort first", 7, 0, "later"), entry("", 99), { ...entry("x", 1), idea: undefined }, entry("y", NaN), entry("z", Infinity), entry("q", null), entry("t", "50"), null]);
  assert.deepEqual(M.archiveCandidates(up, old, come).map((c) => c.name), ["new", "try 1.1"]);
  assert.deepEqual(M.archiveCandidates(down, old, come).map((c) => [c.name, c.score]), [["try 1.1", 7], ["old", 10]]);
  assert.deepEqual(M.archiveCandidates(up, [entry("a", 5, 3, "wide")], [entry("A", 5, 1, "narrow"), entry("a", 5, 1, "late")]), [entry("A", 5, 1, "narrow")], "the same score: the steadier one, then the earlier one");
  assert.deepEqual(M.archiveCandidates(up), []);
  assert.deepEqual(M.archiveCandidates(up, old, [], 1), [old[0]]);
  const many = Array.from({ length: 12 }, (_, i) => entry(`idea ${i}`, i));
  assert.deepEqual(M.archiveCandidates(up, many).map((c) => c.score), [11, 10, 9, 8, 7]);
  assert.deepEqual(M.archiveCandidates(down, [], many).map((c) => c.score), [0, 1, 2, 3, 4], "by number, not by letters, and zero is a score");
});

// The same rules, worked out a second way, for many rounds one after the other
test("P8 holds for 800 generated sequences of rounds", () => {
  const r = random(7), ideas = ["a", "B", "b ", "c", "C", " d", "e", "f", "g"];
  for (let n = 0; n < 800; n++) {
    const ruler = r.pick([up, down]), sign = ruler.better === "lower" ? -1 : 1, limit = 1 + r.int(6);
    const round = () => Array.from({ length: r.int(6) }, (_, i) => entry(r.pick(ideas), r.int(41) - 20, r.int(3), `${n}.${i}`));
    const first = freeze(round()), next = freeze(round());
    const got = M.archiveCandidates(ruler, first, next, limit), best = new Map();
    for (const c of [...first, ...next]) {
      const key = c.idea.trim().toLowerCase(), o = best.get(key);
      if (!o || sign * (c.score - o.score) > 0 || (c.score === o.score && c.spread < o.spread)) best.set(key, c);
    }
    assert.deepEqual(got.map((c) => c.score), [...best.values()].map((c) => c.score).sort((a, b) => sign * (b - a)).slice(0, limit));
    for (const c of got) assert.deepEqual(c, best.get(c.idea.trim().toLowerCase()));
  }
});
