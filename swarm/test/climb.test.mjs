// The parts that decide in a run for a better score: what is measured, what is tuned, where the next attempt starts and whether there is one. No AI, no run.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { bayesianEarlyStop } from "../mnm/score/earlystop.mjs";
import { paretoFronts, removeDominated, selectCandidate } from "../mnm/score/frontier.mjs";
import { company, KNOBS, knobsIn, seeded, tuneKnobs } from "../mnm/score/knobs.mjs";
import { gate, heldOut, holds, stagesOf } from "../mnm/score/measure.mjs";
import { ParadigmTracker, Yield } from "../mnm/score/paradigm.mjs";
import { needsAlone, staticCheck } from "../mnm/score/static.mjs";
import { tempDir } from "./helpers.mjs";

process.env.MNM_PRESENCE = "here";
globalThis.Effect ??= { fn: (f) => f };
globalThis.Schema ??= new Proxy(() => {}, { get: () => () => ({}) });
const { aim, effort, gainOf, gapsOf } = await import("../mnm/score/climb.mjs");

/** A ruler over answer.json { case: score }, that writes down which cases it ran. */
const RULER = `import fs from "node:fs";
const all = JSON.parse(fs.readFileSync("answer.json", "utf8")), ask = process.env.MNM_CASES, names = ask ? ask.split(",") : Object.keys(all).filter((c) => !c.startsWith("h"));
fs.appendFileSync("ran.txt", (ask ?? "all") + "\\n");
const cases = Object.fromEntries(names.map((c) => [c, all[c]])), bad = names.some((c) => all[c] === null);
console.log(JSON.stringify({ valid: !bad, score: names.reduce((n, c) => n + all[c], 0) / names.length, cases }));`;
const folder = (answer) => { const d = tempDir("mnm-climb-"); fs.writeFileSync(path.join(d, "r.mjs"), RULER); fs.writeFileSync(path.join(d, "answer.json"), JSON.stringify(answer)); return d; };
const ran = (d) => fs.readFileSync(path.join(d, "ran.txt"), "utf8").trim().split("\n");
const m = { command: "node r.mjs", better: "higher", files: ["r.mjs"], cases: ["a", "b", "c", "d"], held: ["h1"] };

test("a candidate dies at the cheapest stage, and only one that may win is measured again", async () => {
  assert.deepEqual(stagesOf(m), [["a"], ["a", "b"]]); assert.deepEqual(stagesOf({}), []);
  const first = folder({ a: 1, b: 1, c: 1, d: 1 }), best = await gate(first, m);
  assert.equal(best.score, 1); assert.equal(best.spread, 0);
  assert.deepEqual(ran(first), ["a", "a,b", "a,b,c,d", "a,b,c,d"]);
  const invalid = folder({ a: null, b: 9, c: 9, d: 9 });
  assert.equal((await gate(invalid, m, best)).valid, false); assert.deepEqual(ran(invalid), ["a"]);
  const worse = folder({ a: 1, b: 0, c: 9, d: 9 }), lost = await gate(worse, m, best);
  assert.equal(lost.lost, true); assert.deepEqual(lost.cases, { a: 1, b: 0 }); assert.deepEqual(ran(worse), ["a", "a,b"]);
  const loser = folder({ a: 1, b: 1, c: 0, d: 0 });
  assert.equal((await gate(loser, m, best)).score, 0.5); assert.equal(ran(loser).length, 3);
  const winner = folder({ a: 2, b: 2, c: 2, d: 2 });
  assert.equal((await gate(winner, m, best)).samples.length, 2); assert.equal(ran(winner).length, 4);
});

test("tuning numbers never measures the held-out cases, also with a ruler that runs them when nobody names any", async () => {
  const d = folder({}), kn = { step: { value: 1, min: 0, max: 9, int: true } };
  fs.writeFileSync(path.join(d, KNOBS), JSON.stringify(kn));
  fs.writeFileSync(path.join(d, "r.mjs"), `import fs from "node:fs"; const k = JSON.parse(fs.readFileSync("${KNOBS}")).step.value, names = (process.env.MNM_CASES ?? "a,b,h1").split(",");
fs.appendFileSync("ran.txt", names + "\\n"); console.log(JSON.stringify({ valid: true, score: k, cases: Object.fromEntries(names.map((c) => [c, k])) }));`);
  const t = await tuneKnobs(d, { ...m, cases: ["a", "b"] }, { ms: 20000 });
  assert.equal(t.to.step, 9);
  assert.deepEqual(ran(d).filter((x) => x.includes("h1")), []);
});

test("a ruler with only a command and a direction works, and one better on the shown cases alone doesn't hold", async () => {
  const plain = { command: "node r.mjs", better: "lower", files: [] }, d = folder({ a: 4, b: 2 });
  assert.equal((await gate(d, plain)).score, 3); assert.deepEqual([...new Set(ran(d))], ["all"]);
  const old = folder({ a: 1, h1: 5 }), fitted = folder({ a: 2, h1: 4 }), real = folder({ a: 2, h1: 6 });
  const best = { held: await heldOut(old, m) };
  assert.equal(holds(m, best, { held: await heldOut(fitted, m) }), false);
  assert.equal(holds(m, best, { held: await heldOut(real, m) }), true);
  assert.equal(holds(m, {}, {}), true, "without held-out cases nothing is asked");
});

test("numbers are tuned by code within their ranges, and nothing changes when none are better", async () => {
  const d = tempDir("mnm-knobs-test-");
  const put = (x) => fs.writeFileSync(path.join(d, KNOBS), JSON.stringify({ x: { value: x, min: 0, max: 10 }, n: { value: 1, min: 1, max: 64, int: true, log: true }, broken: { value: 3 }, keep: "me" }));
  // Best at x = 7, n = 16. It is worked out here: starting a program for every try takes seconds on a busy computer.
  const cost = { few: 0, all: 0 }, at = (dir) => { const k = JSON.parse(fs.readFileSync(path.join(dir, KNOBS), "utf8")); return 100 - (k.x.value - 7) ** 2 - (Math.log2(k.n.value) - 4) ** 2; };
  const measure = async (dir, _, cases) => { cost[cases ? "few" : "all"]++; return { valid: true, score: at(dir) }; };
  put(1);
  const t = await tuneKnobs(d, { better: "higher", cases: ["a", "b"] }, { ms: 60000, lanes: 2, measure }), after = at(d);
  assert.ok(after > 95, `${after} in ${t.runs} runs`); assert.ok(cost.few > cost.all, JSON.stringify(cost));
  const now = JSON.parse(fs.readFileSync(path.join(d, KNOBS), "utf8"));
  assert.ok(Number.isInteger(now.n.value) && now.x.value >= 0 && now.x.value <= 10); assert.equal(now.keep, "me"); assert.deepEqual(knobsIn(d).names, ["x", "n"]);
  t.undo(); assert.equal(JSON.parse(fs.readFileSync(path.join(d, KNOBS), "utf8")).x.value, 1);
  const flat = { better: "higher" }, same = fs.readFileSync(path.join(d, KNOBS), "utf8");
  assert.equal(await tuneKnobs(d, flat, { measure: async () => ({ valid: true, score: 1 }) }), null); assert.equal(fs.readFileSync(path.join(d, KNOBS), "utf8"), same);
  assert.equal(await tuneKnobs(tempDir("mnm-none-"), flat), null);
});

test("company is allowed only when neither the score nor a case gets worse by more than it moves by itself", async () => {
  process.env.MNM_SCORE_LANES = "3";
  try {
    const d = folder({ a: 1, b: 1 }), rule = { command: "node r.mjs", better: "higher", files: ["r.mjs"], cases: ["a", "b"], held: ["h1"] }, asked = [];
    const alone = (scores, a = scores) => ({ valid: true, score: scores[1] ?? scores[0], samples: scores, seconds: 1, ranges: { a: [Math.min(...a), Math.max(...a)] } });
    const with3 = (base, scores, a = scores, more = {}) => { let i = 0; return company(d, { ...rule, ...more }, base, { measure: async (dir, _, cases) => { asked.push([dir, cases]); const k = i++; return Number.isFinite(scores[k]) ? { valid: true, score: scores[k], cases: { a: a[k] } } : { valid: false, note: "port in use" }; } }); };
    const steady = [alone([5, 5])], moves = [alone([4, 5]), alone([5, 6])];
    assert.deepEqual(await with3(steady, [5, 5, 5]), { n: 3, drag: 0, why: "" });
    assert.equal(new Set(asked.map((x) => x[0])).size, 3, "each in a folder of its own"); assert.ok(asked.every((x) => x[1].join() === "a,b"), "never the held-out ones");
    assert.ok(asked.slice(1).every((x) => !fs.existsSync(x[0])), "the copies are gone");
    assert.equal((await with3(steady, [5, 5, 4])).n, 1); assert.equal((await with3(steady, [5, 5, 6])).n, 1, "one that never moves may not get better either");
    assert.match((await with3(steady, [5, 5, 5], [5, 5, 3])).why, /a case changes/); assert.equal((await with3(steady, [5, NaN, 5])).why, "port in use");
    assert.deepEqual(await with3(moves, [4, 4.5, 6]), { n: 3, drag: 0.5, why: "" }); assert.equal((await with3(moves, [2, 2, 5])).n, 1); assert.equal((await with3(moves, [5, 5, 5], [1, 1, 1])).n, 1);
    assert.equal((await with3(moves, [9, 9, 9], [5, 5, 5], { better: "lower" })).n, 1);
    asked.length = 0;
    assert.equal((await with3([{ ...steady[0], seconds: 0.1 }], [5, 5, 5])).n, 1); fs.writeFileSync(path.join(d, "r.mjs"), "server.listen(8080)"); assert.match((await with3(steady, [5, 5, 5])).why, /r\.mjs uses a place or a port/);
    process.env.MNM_SCORE_LANES = "1"; assert.equal((await with3(steady, [5, 5, 5])).n, 1); assert.equal(asked.length, 0, "no reading is spent where nothing can be won");
  } finally { delete process.env.MNM_SCORE_LANES; }
});

test("files that name a shared place or use many cores are told from those that don't", () => {
  const d = tempDir("mnm-shared-"), says = (text, o) => { fs.writeFileSync(path.join(d, "x"), text); return !!needsAlone(d, ["x", "gone"], "", o); };
  for (const x of ['open("/tmp/out.txt", "w")', "fetch('http://localhost:3000/x')", 's.bind(("127.0.0.1", 9000))', "path.join(os.tmpdir(), 'out')", "PORT = 8080", 'open("C:\\\\out.txt")']) assert.equal(says(x), true, x);
  for (const x of ["fs.mkdtempSync(path.join(os.tmpdir(), 'x'))", "server.listen(0)", "const report = 12", "import x from './tmp/x.mjs'", "https://example.com/a"]) assert.equal(says(x), false, x);
  assert.equal(says("import multiprocessing"), false); assert.equal(says("import multiprocessing", { wide: true }), true);
  assert.ok(needsAlone(d, [], "python r.py > /tmp/out"));
});

test("new ideas are due only when attempts stop paying, and each is used at most twice", () => {
  const t = new ParadigmTracker({ windowSize: 2 });
  t.recordImprovement(false, 5); assert.equal(t.isStagnating(), false);
  t.recordImprovement(true, 6); assert.equal(t.isStagnating(), false);
  t.recordImprovement(false, 6); assert.equal(t.isStagnating(), false, "one of the last two paid");
  t.recordImprovement(false, 6); assert.equal(t.isStagnating(), true);
  t.set([{ idea: "A" }, { idea: "B" }], 6);
  const used = []; while (t.getCurrent()) { used.push(t.getCurrent().idea); t.use(); }
  assert.deepEqual(used, ["A", "B", "A", "B"]);
  t.set([], 6); assert.match(t.previouslyTried()[0], /^FAILED: A/);
});

test("the next attempt starts from a version that is best on some case", () => {
  const fronts = paretoFronts([{ a: 5, b: 1 }, { a: 2, b: 3 }, { a: 5 }, { a: 1, b: 1 }]);
  assert.deepEqual(fronts, { a: [0, 2], b: [1] });
  assert.deepEqual(removeDominated(fronts, [6, 5, -Infinity, 2]), { a: [0], b: [1] });
  const r = seeded(1), picked = new Set(Array.from({ length: 30 }, () => selectCandidate(fronts, [6, 5, -Infinity, 2], r)));
  assert.deepEqual([...picked].sort(), [0, 1]); assert.equal(selectCandidate({}, [], r), null);
});

test("effort follows what an attempt is expected to bring, and goes where the most is left", () => {
  const next = (expected, gaps, left = 9) => effort({ expected, gaps, left, wide: 3 });
  assert.deepEqual(next(0.2), { n: 3, difficulty: "hard", minutes: 45 }); assert.equal(next(0.05).n, 2); assert.equal(next(0.015).difficulty, "medium");
  assert.equal(next(0.005), null); assert.equal(next(0.2, {}, 0), null); assert.equal(next(0.2, { a: 0, b: 0.0005 }), null, "solved");
  assert.equal(next(0.2, { a: 0.03 }).n, 2, "there is little left to win");
  const y = new Yield(); let dry = 0; while (next(y.average())) { y.record(0); dry++; } assert.equal(dry, 6);
  const won = new Yield(); won.record(0.6); won.record(0); assert.ok(won.average() > 0.2);
  assert.equal(aim({ a: 0.1, b: 0.4, c: 0 }, {}), "b"); assert.equal(aim({ a: 0.1, b: 0.3 }, { b: 2 }), "a"); assert.equal(aim({ a: 0, b: 0 }, {}), null);
  assert.deepEqual(gapsOf({ better: "lower" }, { cases: { a: 10, b: 4 } }, [{ cases: { a: 5 } }, {}]).a.toFixed(3), "0.500");
  assert.equal(gainOf({ better: "higher", target: 60 }, { valid: true, score: 10 }, { valid: true, score: 10 }, { valid: true, score: 35 }), 0.5);
});

test("repeating stops as soon as it is clear, and code that doesn't parse is seen without running it", async () => {
  assert.deepEqual(bayesianEarlyStop([5], 1), { stop: false, prediction: "uncertain" });
  assert.equal(bayesianEarlyStop([5, 5], 1).prediction, "beats"); assert.equal(bayesianEarlyStop([1, 1.1], 5).prediction, "fails"); assert.equal(bayesianEarlyStop([1, 9], 5).stop, false);
  const d = tempDir("mnm-static-");
  fs.writeFileSync(path.join(d, "ok.mjs"), "export const a = 1;\n"); fs.writeFileSync(path.join(d, "bad.mjs"), "const = 1;\n");
  assert.equal(await staticCheck(d, ["ok.mjs", "gone.mjs", "a.txt"]), ""); assert.match(await staticCheck(d, ["ok.mjs", "bad.mjs"]), /SyntaxError/);
});

test("held-out cases that can't get better only have to get no worse", () => {
  const up = { command: "node r.mjs", better: "higher", files: [], held: ["h1", "h2"] };
  const at = (score, gaps) => ({ valid: true, score, spread: 0, samples: [score], ...(gaps && { gaps }) }), full = { held: at(5, { h1: 0, h2: 0 }) };
  assert.equal(holds(up, full, { held: at(5) }), true, "as good as they can be, and still so");
  assert.equal(holds(up, full, { held: at(4) }), false);
  assert.equal(holds(up, full, { held: { valid: false, score: null } }), false);
  assert.equal(holds({ ...up, better: "lower" }, full, { held: at(6) }), false);
  assert.equal(holds(up, { held: at(5, { h1: 0, h2: 0.4 }) }, { held: at(5) }), false, "one of them had room");
  assert.equal(holds(up, { held: at(5, { h1: 0 }) }, { held: at(5) }), false, "nothing is known of the other");
  assert.equal(holds(up, { held: at(5) }, { held: at(5) }), false);
});
