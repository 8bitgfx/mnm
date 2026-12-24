// Versions of a solver against each other: losers stop early, chance names no winner, a crowded computer runs fewer at once, and no result is never a win.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { KIT } from "../mnm/kit/kit.mjs";
import { mixed, parse, race, scoreOf, wordsFor } from "../mnm/kit/race.mjs";
import { above, beatsClearly, clearlyWorse, compare, flipTest, gap, ranked, signTest, tTest } from "../mnm/score/paired.mjs";
import { folder } from "./helpers.mjs";

const near = (a, b, e = 1e-3) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const scores = (...xs) => new Map(xs.map((x, i) => [String(i), x]));

test("a gap is a part of the score, whatever its size or sign", () => {
  near(gap(90, 100, "lower"), 0.1); near(gap(90e6, 100e6, "lower"), 0.1); near(gap(90, 100, "higher"), -0.1);
  near(gap(-110, -100, "lower"), 1 / 11); near(gap(-1, 1, "lower"), 1);
  assert.equal(gap(0, 0), 0); assert.equal(gap(0, 5, "lower"), 1); assert.equal(gap(5, 0, "lower"), -1);
  assert.equal(gap(0.1 + 0.2, 0.3, "lower"), 0); near(gap(1e308, -1e308, "higher"), 1);
});

test("the tests give the numbers of the tables", () => {
  for (const [t, df] of [[12.706, 1], [4.303, 2], [2.776, 4], [2.571, 5], [2.228, 10]]) near(above(t, df), 0.025, 1e-4);
  near(above(-2.776, 4), 0.975, 1e-4); assert.equal(above(0, 3), 0.5);
  assert.equal(tTest([0.1, 0.1, 0.1, 0.1]), 0); assert.equal(tTest([0, 0, 0, 0]), 1); assert.equal(tTest([1]), 1);
  assert.equal(flipTest([1, 2, 3, 4]), 1 / 16); assert.equal(flipTest([0, 0, 0]), 1); assert.equal(flipTest([0, 0, 0, 5]), 1 / 2);
  near(signTest(5, 5), 1 / 32); near(signTest(3, 4), 5 / 16);
});

test("worse needs four cases and a clear gap, a winner needs more, and a failure is never better", () => {
  const good = scores(100, 10, 1000, 1, 50, 7), bad = scores(120, 12.1, 1190, 1.2, 61, 8.4), upTo = (m, n) => new Map([...m].slice(0, n));
  assert.equal(clearlyWorse(compare(upTo(good, 3), upTo(bad, 3), "lower")), null);
  assert.equal(clearlyWorse(compare(upTo(good, 4), upTo(bad, 4), "lower")), "score");
  assert.equal(clearlyWorse(compare(good, bad, "higher")), null);
  assert.equal(beatsClearly(compare(upTo(good, 4), upTo(bad, 4), "lower")), false); assert.equal(beatsClearly(compare(good, bad, "lower")), true);
  assert.equal(clearlyWorse(compare(good, good, "lower")), null);
  const fails = scores(1, null, null, null, null, 1);
  assert.equal(clearlyWorse(compare(good, fails, "lower")), "failures"); assert.equal(beatsClearly(compare(fails, good, "lower")), false);
  assert.deepEqual(ranked(new Map([["fails", fails], ["bad", bad], ["good", good]]), [...good.keys()], "lower"), ["good", "bad", "fails"]);
});

test("equal versions with noise are seldom dropped or named", () => {
  let s = 7, wrong = 0;
  const noise = () => { s = (s * 1103515245 + 12345) % 2147483648; return 1 + (s / 2147483648 - 0.5) * 0.1; };
  for (let r = 0; r < 300; r++) { const [a, b] = [0, 1].map(() => scores(...Array.from({ length: 12 }, noise))); if (beatsClearly(compare(a, b, "lower")) || beatsClearly(compare(b, a, "lower"))) wrong++; }
  assert.ok(wrong < 25, `${wrong} of 300`);
});

test("the words say what to run, and what is missing or could go wrong unseen is refused", () => {
  const o = parse(["--versions", "a,b,a", "--better", "lower", "--seconds", "60", "1..3", "--", "node", "solve_VERSION.mjs", "--t=SECONDS"]);
  assert.deepEqual([o.versions, o.base, o.cases], [["a", "b"], "a", ["1", "2", "3"]]);
  assert.deepEqual(wordsFor(o.command, { version: "CASE", c: "$&", seconds: 60 }), ["node", "solve_CASE.mjs", "--t=60", "$&"]);
  const good = ["--versions", "a,b,c", "--better", "lower", "1..3"], end = ["--", "x", "VERSION"];
  for (const [words, why] of [[["--versions", "a,b", "1", ...end], /--better lower/], [["--versions", "a", "--better", "lower", "1", ...end], /which versions/], [[...good, "--", "x"], /Put VERSION/], [[...good, "--base", "z", ...end], /none of the versions/],
    [[...good, "--", "x", "VERSION", "SECONDS"], /--seconds 60/], [[...good, "--seconds", "60", "--screen", "15", ...end], /--screen needs SECONDS/], [[...good, "--nope", ...end], /doesn't know/]]) assert.throws(() => parse(words), why);
  assert.equal(scoreOf({ ok: true, out: 'x\n{"valid":true,"score":0}\nbye' }).score, 0);
  for (const r of [{ ok: false, code: 3, out: '{"valid":true,"score":1}' }, { ok: true, out: "7" }, { ok: true, out: '{"valid":false,"score":1}' }, { ok: true, out: '{"valid":true,"score":null}' }]) assert.ok(scoreOf(r).why, r.out);
  assert.deepEqual(mixed(["1", "2", "3", "4", "5"]), mixed(["5", "4", "3", "2", "1"])); assert.notDeepEqual(mixed(o.cases.concat("4", "5", "6")), ["1", "2", "3", "4", "5", "6"]);
});

/** A race with a stand-in for the solver: `solve(version, case, { seconds, busy })` gives the score, null for a failure. */
async function stand(solve, { cases = 12, ms = 15, jobs = 4, ...o } = {}) {
  const said = [], ran = [];
  let busy = 0, log = "";
  const exec = async (cmd, dir, { timeout }) => {
    const [version, c, seconds] = cmd.split(" "), t = typeof ms === "function" ? ms(version, c) : ms;
    ran.push({ version, c, seconds, busy: ++busy });
    await new Promise((r) => setTimeout(r, Math.min(t, timeout)));
    const now = busy--;
    if (t > timeout) return { ok: false, late: true, code: null, out: "" };
    const score = solve(version, c, { seconds: Number(seconds), busy: now });
    return { ok: score !== null, code: score === null ? 1 : 0, out: score === null ? "crash" : JSON.stringify({ valid: true, score }) };
  };
  const r = await race({ versions: ["a", "b"], base: "a", better: "lower", cores: 1, memory: 0, seconds: 0, screen: 0, minutes: 1, probe: false, jobs, cases: Array.from({ length: cases }, (_, i) => String(i + 1)), command: ["VERSION", "CASE", "SECONDS"], ...o },
    { line: (w) => w.join(" "), say: (l) => said.push(l), keep: (t) => { log = t; return "id"; }, exec, apart: 0, workers: () => 16, free: () => 64 * 1024 ** 3 });
  return { ...r, ran, log, said: said.join("\n"), of: (v) => ran.filter((x) => x.version === v).length };
}
const wobble = (c, k) => 1 + ((Number(c) * k) % 7 - 3) / 1000;

test("a clear loser stops early, for lower and for higher", async () => {
  const solve = (v, c) => 100 * c * wobble(c, 3) * { a: 1, b: 0.9, c: 1.5 }[v], versions = ["a", "b", "c"];
  const low = await stand(solve, { versions, cases: 20 }), high = await stand(solve, { versions, cases: 20, better: "higher" });
  assert.equal(low.winner, "b", low.text); assert.equal(high.winner, "c", high.text); assert.ok(low.ok);
  assert.ok(low.of("c") <= 7 && low.runs < 35, `${low.of("c")} runs of c, ${low.runs} in all`);
  assert.match(low.said, /OUT +c after ([4-6]) cases: worse than b by 40% on average, on \1 of \1 cases/);
  assert.match(low.text, /^c +([4-6]) of 20 +\1 +-33% over \1 +0 \/ \1 +dropped after \1 cases/m); assert.match(low.text, /Not run on all cases: [^]*c \([4-6] of 20\)/); assert.match(low.text, /WINNER: b, clearly better than a \(10%\), c/);
});

test("equal versions have no winner, and all their cases run", async () => {
  const same = await stand((v, c) => Number(c)), noisy = await stand((v, c) => 100 * wobble(c, v === "a" ? 3 : 5));
  for (const r of [same, noisy]) { assert.equal(r.winner, null); assert.equal(r.runs, 24); assert.match(r.text, /NO CLEAR WINNER/); assert.ok(r.ok); }
  assert.match(same.text, /a and b score the same/); assert.match(noisy.text, /that can be chance/);
  assert.match((await stand((v) => (v === "a" ? 1 : 2), { cases: 4 })).text, /NO CLEAR WINNER[^]*at least 6 cases/);
});

test("a failure is no score: the better version that fails once doesn't win", async () => {
  const r = await stand((v, c) => (v === "b" && c === mixed(Array.from({ length: 12 }, (_, i) => String(i + 1)))[0] ? null : v === "b" ? 50 : 100));
  assert.equal(r.winner, null, r.text); assert.match(r.said, /FAILED [\d.]+s b on \d+: exit 1, crash/); assert.match(r.text, /b failed on 1 cases that a solved/); assert.match(r.text, /^b +12 of 12 +11 +\+50% over 11 +11 \/ 1/m);
  const broken = await stand((v) => (v === "b" ? null : 1)), none = await stand(() => null);
  assert.equal(broken.winner, "a"); assert.ok(broken.of("b") < 12); assert.match(broken.text, /failed on 6 cases that a solved/);
  assert.equal(none.winner, null); assert.equal(none.ok, false); assert.match(none.text, /No version has a valid score[^]*\[exit 1/);
});

test("a crowded computer leads to fewer at once, and chance or an easy load doesn't", async () => {
  const o = { probe: true, jobs: 8, cases: 32, ms: 150 }, most = (r) => Math.max(...r.ran.slice(-30).map((x) => x.busy));
  let first = 0;
  const [crowded, easy, lucky] = await Promise.all([stand((v, c, { busy }) => 100 + Math.max(0, busy - 4) * 5, o), stand(() => 100, o), stand(() => (first++ < 2 ? 90 : 100), o)]);
  assert.match(crowded.said, /with 8 at once is \d+% worse than alone: the computer is too crowded. From now on 4 at once/); assert.ok(most(crowded) <= 4);
  assert.match(crowded.text, /with 4 at once is as good as alone, so 4 at once it stays/);
  assert.match(easy.text, /with 8 at once is as good as alone. So many it stays/); assert.equal(most(easy), 8);
  assert.match(lucky.text, /as many as before again/); assert.equal(most(lucky), 8);
});

test("memory of one run limits how many go at once", async () => {
  const r = await stand(() => 1, { memory: 20, jobs: 8 });
  assert.ok(Math.max(...r.ran.map((x) => x.busy)) <= 3);
});

test("when the time is up, what was measured stays, and what is missing is named", async () => {
  const r = await stand((v) => (v === "a" ? 1 : 1.01), { ms: 400, jobs: 2, minutes: 0.015 });
  assert.equal(r.ok, false); assert.match(r.text, /^a +2 of 12 +2 /m); assert.match(r.text, /NO RESULT, the 0\.015 minutes were up: a on [^]*\[exit 1/); assert.match(r.said, /CUT/); assert.equal(r.winner, null);
  const timed = await stand(() => 1, { seconds: 60, minutes: 0.5 });
  assert.equal(timed.runs, 0); assert.match(timed.text, /NO RESULT/); // none could have ended
});

test("--screen keeps the better half and the base, and its scores stay out of the table", async () => {
  const short = { a: 9, b: 3, c: 2, d: 8, e: 7 }, full = { a: 5, b: 4, c: 6, d: 1, e: 1 };
  const r = await stand((v, c, { seconds }) => (seconds === 1 ? short : full)[v] * c, { versions: ["a", "b", "c", "d", "e"], seconds: 4, screen: 1, cases: 8 });
  assert.equal(r.ran.filter((x) => x.seconds === "1").length, 40); assert.deepEqual([...new Set(r.ran.filter((x) => x.seconds === "4").map((x) => x.version))].sort(), ["a", "b", "c", "e"]);
  assert.equal(r.winner, "e"); assert.match(r.text, /^d +0 of 8 +0 .*left out by the short runs/m); assert.match(r.text, /A version that starts slowly and ends well may be among them/);
});

const dir = folder({ "solve.mjs": "const [v, c, ms] = process.argv.slice(2);\nsetTimeout(() => console.log(JSON.stringify({ valid: true, score: c * (v === 'slow' ? 2 : 1) })), v === 'slow' && c > 90 ? 60000 : Number(ms));\n" });
const env = { ...process.env, MNM_HOME: folder({}), MNM_CHECKS: "9", MNM_HEADROOM: "0", MNM_SLOT_COOLDOWN: "0", MNM_RUNNER_WORKERS: "6", MNM_PRESENCE: "away" };
const kit = (...a) => { const r = spawnSync(process.execPath, [KIT, ...a], { cwd: dir, env, encoding: "utf8", timeout: 60000 }); return { code: r.status, out: r.stdout + r.stderr }; };

test("kit race and kit long race run real programs, and the loser's running ones are ended", () => {
  const cases = mixed(Array.from({ length: 16 }, (_, i) => String(i + 1))), t = Date.now();
  const r = kit("long", "race", "--versions", "slow,quick", "--better", "lower", "--no-probe", ...cases.slice(0, 7), "--", "node", "solve.mjs", "VERSION", "CASE", "100");
  assert.equal(r.code, 0, r.out); assert.match(r.out, /WINNER: quick/); assert.match(r.out, /^slow +6 of 7/m);
  assert.match(kit("log", /kit log (\w+)/.exec(r.out)[1], "quick", cases[0]).out, /##### quick on \d+: exit 0/);
  assert.ok(Date.now() - t < 30000);
  assert.equal(kit("race", "1", "--", "x").code, 1);
});

test("--score reads the number of a program that prints no JSON, and no number is a failure", () => {
  const { score } = parse(["--versions", "a,b", "--better", "lower", "--score", "cost: ([-0-9.e+]+)", "1", "--", "x", "VERSION"]), of = (out, ok = true) => scoreOf({ ok, code: ok ? 0 : 1, out }, score);
  assert.deepEqual(of("cost: 9\ncost: -1.5e3\ndone"), { score: -1500 });
  assert.match(of("cost: none").why, /no number fits/); assert.match(of("cost: -").why, /no number fits/); assert.match(of("cost: 3", false).why, /exit 1/);
  assert.throws(() => parse(["--versions", "a,b", "--better", "lower", "--score", "(", "1", "--", "x", "VERSION"]), /--score needs a pattern/);
});
