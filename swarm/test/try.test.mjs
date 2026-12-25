// kit try: finds an input that breaks a rule, makes it small, and never calls "none found" a proof.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { engine, reason, search, shaped } from "../mnm/checks/try.mjs";
import { getLibraries, LIBRARIES, library } from "../mnm/computer/tools.mjs";
import { KIT } from "../mnm/kit/kit.mjs";
import { folder } from "./helpers.mjs";

const READ = "import fs from 'node:fs';\nconst c = JSON.parse(fs.readFileSync(process.argv.at(-1), 'utf8'));\n";
const dir = folder({
  // The planted bug: everybody's share is rounded on its own, so 3 cents for 5 people come out as 5.
  "split.mjs": `${READ}if (c.people < 1 || c.cents < 0) process.exit(77);\nconst sum = Math.round(c.cents / c.people) * c.people;\nif (sum !== c.cents) throw new Error(\`\${c.cents} became \${sum}\`);\n`,
  "fine.mjs": READ, "crash.mjs": "import './not-there.mjs';\n", "never.mjs": `${READ}process.exit(c.n === 7 ? 0 : 77);\n`, "picky.mjs": `${READ}process.exit(c.n % 9 === 7 ? 0 : 77);\n`,
  "luck.mjs": `${READ}if (c.n === 7) process.exit(0);\nif (fs.existsSync('once')) process.exit(0);\nfs.writeFileSync('once', ''); throw new Error('luck');\n`,
  "hang.mjs": `${READ}if (c.n !== 7) setInterval(() => {}, 1000);\n`,
  "case.json": '{"cents": 100, "people": 4}',
});
// Downloaded once for all runs of this test, into a folder of its own; every home here only points to it.
const shared = process.env.MNM_HOME = path.join(process.env.MNM_TEST_TMP ?? os.tmpdir(), "mnm-test-libraries"), missing = await getLibraries(), home = folder({ "tools/x": "" });
fs.symlinkSync(path.join(shared, "tools", "lib"), path.join(home, "tools", "lib"), "junction");
const fc = missing.length ? null : await engine(dir);
const env = { ...process.env, MNM_HOME: home, MNM_CHECKS: "9", MNM_HEADROOM: "0", MNM_SLOT_COOLDOWN: "0", MNM_RUNNER_WORKERS: "3" };
const kit = (more, ...a) => { const r = spawnSync(process.execPath, [KIT, "try", ...a], { cwd: dir, env: { ...env, ...more }, encoding: "utf8", timeout: 60000 }); return { code: r.status, out: r.stdout + r.stderr }; };
const found = (out) => JSON.parse(/^FOUND[^\n]*\n(.*)$/m.exec(out)?.[1] ?? assert.fail(out));

test("a planted rounding bug is found, made small, and comes back with the same seed however many run at once", () => {
  const one = kit({}, "--like", "case.json", "--seed", "3", "--", "node", "split.mjs"), c = found(one.out);
  assert.equal(one.code, 1);
  assert.ok(c.people > 0 && c.people < 10 && c.cents > 0 && c.cents < 10 && Math.round(c.cents / c.people) * c.people !== c.cents, one.out);
  assert.match(one.out, /It says: Error: \d+ became \d+/); assert.match(one.out, /seed 3\./); assert.match(one.out, /[1-9]\d* cases? tried, \d+ not counted/);
  const file = /^Again: node split\.mjs ["'](.+)["']$/m.exec(one.out)?.[1];
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), c, "the case is kept, so that it can be run again");
  assert.notEqual(spawnSync(process.execPath, ["split.mjs", file], { cwd: dir }).status, 0);
  assert.deepEqual(found(kit({ MNM_RUNNER_WORKERS: "1" }, "--like", '{"cents": 100, "people": 4}', "--seed", "3", "--", "node", "split.mjs").out), c);
});

test("what fails on the example too, doesn't count or can't start is unknown, and not a find", () => {
  const crash = kit({}, "--like", '{"n":7}', "--", "node", "crash.mjs");
  assert.equal(crash.code, 2); assert.match(crash.out, /UNKNOWN: it fails on the example already.*ERR_MODULE_NOT_FOUND/); assert.doesNotMatch(crash.out, /FOUND a/);
  const never = kit({}, "--like", '{"n":7}', "--cases", "10", "--", "node", "never.mjs");
  assert.equal(never.code, 2, never.out); assert.match(never.out, /no case counted\. 0 cases tried, 10 not counted/);
  assert.match(kit({}, "--like", '{"n":8}', "--", "node", "never.mjs").out, /UNKNOWN: the example itself doesn't count/);
  for (const bad of [["--like", "{n:7}", "--", "node", "fine.mjs"], ["--like", "1"], ["--", "node", "fine.mjs"], ["--like", "1", "--seeds", "2", "--", "node", "fine.mjs"], ["--like", "1", "--cases", "many", "--", "node", "fine.mjs"]]) assert.equal(kit({}, ...bad).code, 2, bad.join(" "));
});

test("none found is no proof, says how many were tried, and that most didn't count", () => {
  const fine = kit({}, "--like", '{"n":7,"s":"a b"}', "--cases", "12", "--", "node", "fine.mjs");
  assert.equal(fine.code, 0, fine.out); assert.match(fine.out, /^None found in 12 cases\. That is no proof\./); assert.doesNotMatch(fine.out, /Most cases|proven/);
  const picky = kit({}, "--like", '{"n":7}', "--cases", "40", "--", "node", "picky.mjs");
  assert.equal(picky.code, 0, picky.out); assert.match(picky.out, /Most cases didn't count/);
  assert.match(kit({}, "--like", "true", "--", "node", "fine.mjs").out, /None found in 1 case\..*hardly any other variations/);
});

test("a failure that doesn't come back alone is unknown, and time that ends a case is no find", () => {
  const luck = kit({ MNM_RUNNER_WORKERS: "1" }, "--like", '{"n":7}', "--cases", "5", "--", "node", "luck.mjs");
  assert.equal(luck.code, 2, luck.out); assert.match(luck.out, /failed once and not when run again/);
  const late = kit({}, "--like", '{"n":7}', "--for", "1", "--", "node", "hang.mjs");
  assert.equal(late.code, 2, late.out); assert.match(late.out, /no case counted/);
});

test("a smaller case has to fail in the same way", async () => {
  // Over 50 it breaks one way, and 1 to 9 another: made small, it may not slip from the first into the second.
  const ask = async (c) => (c.n > 50 ? { state: "broken", why: "big" } : c.n > 0 && c.n < 10 ? { state: "broken", why: "small" } : { state: "holds" });
  const seen = new Set();
  for (let seed = 0; seed < 20; seed++) { const f = await search(fc, ask, { n: 40 }, { seed, lanes: 3 }); seen.add(`${f.why} ${f.bad.n}`); }
  assert.deepEqual([...seen].sort(), ["big 51", "small 1"]);
});

test("what is made small isn't left beside a smaller one, and nothing is asked twice", async () => {
  const asked = [], ask = async (c) => { asked.push(JSON.stringify(c)); return c.people < 1 || c.cents < 0 ? { state: "skip" } : Math.round(c.cents / c.people) * c.people !== c.cents ? { state: "broken", why: "x" } : { state: "holds" }; };
  const many = [];
  let small = 0;
  for (let seed = 0; seed < 30; seed++) {
    asked.length = 0;
    const f = await search(fc, ask, { cents: 100, people: 4 }, { seed });
    assert.ok(f.at <= 15, `seed ${seed}: ${JSON.stringify(f)}`);
    if (f.bad.cents < 10 && f.bad.people < 10) small++;
    many.push(asked.length);
    assert.equal(new Set(asked.slice(f.at)).size, asked.length - f.at);
  }
  assert.ok(small >= 27, `${small} of 30 are small`); // halving can still end beside one: of 63 cents for 2 it tries only even amounts
  assert.ok(many.sort((a, b) => a - b)[15] < 35, many.join()); // a very large number takes hundreds of steps, but seldom
});

test("cases keep the example's shape, use its own values, and a key that only some have may be gone or null", async () => {
  const example = { row: ["apples", 3], tags: ["x y"], on: true, none: null, list: [{ id: 1, note: "a" }, { id: 2 }], share: 0.25, empty: [] };
  const all = JSON.parse(JSON.stringify(await fc.sample(shaped(fc, [example], 1), { seed: 1, numRuns: 400 })));
  for (const v of all) {
    assert.deepEqual([Object.keys(v).sort(), v.row.map((x) => typeof x), typeof v.on, v.none, v.tags.every((t) => typeof t === "string"), typeof v.share, v.empty], [Object.keys(example).sort(), ["string", "number"], "boolean", null, true, "number", []]);
    assert.ok(v.list.every((x) => Number.isInteger(x.id) && (!("note" in x) || x.note === null || typeof x.note === "string")));
  }
  const has = (f) => assert.ok(all.some(f), String(f)), notes = all.flatMap((v) => v.list);
  has((v) => v.row[0] === "apples"); has((v) => /[^\x00-\x7f]/.test(v.row[0])); has((v) => v.row[0] === ""); has((v) => v.row[1] < 0); has((v) => Math.abs(v.row[1]) > 2 ** 40); has((v) => !Number.isInteger(v.share)); has((v) => v.tags.length > 1);
  assert.ok(notes.some((x) => !("note" in x)) && notes.some((x) => x.note === null) && notes.some((x) => x.note === "a"));
  // All of it can be made small, or a find would stay as big as it was made.
  const f = await search(fc, async (c) => (c.list.length ? { state: "broken", why: "x" } : { state: "holds" }), { ...example, list: [] }, { seed: 2, cases: 5 });
  assert.equal(f.at, undefined, "an empty list stays empty");
  const g = await search(fc, async (c) => (c.list.length > 1 ? { state: "broken", why: "x" } : { state: "holds" }), example, { seed: 2 });
  assert.deepEqual(g.bad, { row: ["", 0], tags: [], on: false, none: null, list: [{ id: 0 }, { id: 0 }], share: 0, empty: [] });
});

test("without the download it says how to get it, one that was changed doesn't count, and the project's own goes first", async () => {
  const none = kit({ MNM_HOME: folder({}) }, "--like", '{"n":7}', "--", "node", "fine.mjs");
  assert.equal(none.code, 2); assert.match(none.out, /UNKNOWN: fast-check.*swarm tools/);
  assert.deepEqual(missing, []);
  const mine = folder({ "node_modules/fast-check/package.json": '{"name":"fast-check","version":"4.1.0","main":"m.cjs"}', "node_modules/fast-check/m.cjs": "exports.assert = () => 'mine';" });
  assert.equal((await engine(mine)).assert(), "mine");
  const old = folder({ "node_modules/fast-check/package.json": '{"name":"fast-check","version":"3.1.0","main":"m.cjs"}' });
  assert.equal(await engine(old), fc, "too old for what is asked of it");
  const lock = JSON.stringify({ packages: Object.fromEntries(Object.entries(LIBRARIES[0].sums).map(([s, integrity]) => [`node_modules/${s.split("@")[0]}`, { version: s.split("@")[1], integrity }])) });
  const files = { "package-lock.json": lock, "node_modules/fast-check/package.json": "{}", "node_modules/pure-rand/package.json": "{}" }, at = (o) => folder(Object.fromEntries(Object.entries({ ...files, ...o }).map(([f, t]) => [`tools/lib/fast-check/${f}`, t])));
  try {
    process.env.MNM_HOME = at({}); assert.match(library("fast-check"), /fast-check$/);
    process.env.MNM_HOME = at({ "package-lock.json": lock.replace("sha512-Q", "sha512-X") }); assert.equal(library("fast-check"), "");
  } finally { process.env.MNM_HOME = shared; }
});

test("the reason is the error itself, not the line that ends every crash", () => {
  assert.equal(reason("file:///a.mjs:3\n  throw new Error('x')\n  ^\n\nError: 3 became 5\n    at a.mjs:3:9\n\nNode.js v24.1.0\n"), "Error: 3 became 5");
  assert.equal(reason("AssertionError [ERR_ASSERTION]: no\n    at a\n {\n  code: 'ERR_ASSERTION',\n  expected: 1\n}\n\nNode.js v24.1.0"), "AssertionError [ERR_ASSERTION]: no");
  assert.equal(reason("Traceback (most recent call last):\n  File \"a.py\", line 1\nValueError: bad 7\n"), "ValueError: bad 7");
});

test("whoever reviews is told which proof fits, and whoever writes the hidden tests isn't sent to the kit for it", async () => {
  const { breaker, reviewer } = await import("../mnm/agents/brief-checking.mjs"), o = { goal: "g", contract: "c", acceptance: ["a"], checks: [], answers: [], board: [], base: "x", branch: "b" };
  const all = reviewer(o).split("\n"), at = ["try all", "z3", "every order", "kit try", "Lean"].map((w) => all.findIndex((l) => l.startsWith("- ") && l.includes(w)));
  assert.ok(at[0] > 0 && at.every((x, i) => !i || x === at[i - 1] + 1), at.join());
  assert.match(reviewer(o), /A promised rule/); assert.match(breaker(o), /order doesn't matter/); assert.doesNotMatch(breaker(o), /kit try/);
});
