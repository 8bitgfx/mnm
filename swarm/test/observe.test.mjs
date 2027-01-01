// What a command should take, what is said when it doesn't, and whose processes may be ended. The clock, the computer's load and the process lists are made up.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runChecks } from "../mnm/checks/gates.mjs";
import { KIT } from "../mnm/kit/kit.mjs";
import { add, belied, costly, counted, expect, fold, limit, named, rowsOf, slowTests, watch } from "../mnm/checks/observe.mjs";
import { sh } from "../mnm/basics/shell.mjs";
import { leftovers, owned, processes, read, state } from "../mnm/kit/state.mjs";
import { folder, repo } from "./helpers.mjs";

Object.assign(process.env, { MNM_HOME: folder({}), MNM_PRESENCE: "here", MNM_CHECKS: "9", MNM_HEADROOM: "0", MNM_SLOT_COOLDOWN: "0" });
let time = Date.parse("2026-01-01");
/** One run of `cmd` that takes `s` seconds. */
const ran = (dir, cmd, s, { ok = true, load = 0.2, short = false, n, late, ...by } = {}) => {
  const pc = { now: () => time, cpu: () => 0, since: () => load, short: () => short };
  return watch({ dir, cmd, by: { run: "r1", me: "aaaaaa", ...by }, pc, late, size: () => n }, async (began) => { began(4_000_000); time += s * 1000; return { ok, out: "" }; });
};
const many = async (dir, cmd, ...times) => { let r; for (const s of times) { r = await ran(dir, cmd, s); time += 3600000; } return r; };
const one = (dir, cmd) => fold(rowsOf(dir)).keys.get(named(cmd, dir).id);
const project = () => repo({ "a.js": "1", "a.test.js": "1" });

test("nothing is said while things go as expected, or while too little is known", async () => {
  const d = project();
  assert.deepEqual((await many(d, "npm test", 8, 8, 90)).odd, [], "two warm runs are too few");
  assert.deepEqual((await many(d, "npm run lint", 3, 8, 9, 8, 7, 20)).odd, [], "slower, but not far");
});

test("a run far over its expectation is asked about once in a run, and a yes with a reason settles it for good", async () => {
  const d = project(), id = named("npm test", d).id;
  await many(d, "npm test", 8, 8, 8, 8);
  assert.match((await ran(d, "npm test", 74)).odd[0], new RegExp(`^EXPECTED 8s, TOOK 74s \\(9x\\)\\. Expected\\? kit expect ${id} yes`));
  assert.deepEqual((await ran(d, "npm test", 74, { me: "bbbbbb" })).odd, [], "not twice, nor to two agents");
  assert.throws(() => expect(d, [id, "yes"]), /why/);
  expect(d, [id, "yes", "browser", "tests", "came", "in"], { run: "r1", me: "aaaaaa" });
  assert.deepEqual((await ran(d, "npm test", 80, { run: "r2" })).odd, []);
  assert.match((await ran(d, "npm test", 300, { run: "r2" })).odd[0], /EXPECTED 74s/);
  assert.match(expect(d, []), /browser tests came in \(aaaaaa r1, \d{4}/);
  expect(d, [id, "20", "measured"]); assert.equal(one(d, "npm test").warm.base.s, 20);
  expect(d, [id, "drop"]); assert.equal(one(d, "npm test"), undefined);
});

test("a busy computer is not the command's fault, and says nothing about what is normal", async () => {
  const d = project();
  await many(d, "npm test", 8, 8, 8, 8);
  assert.deepEqual((await ran(d, "npm test", 74, { load: 0.99 })).odd, []);
  assert.deepEqual((await ran(d, "npm test", 74, { short: true })).odd, []);
  assert.equal(one(d, "npm test").warm.base.s, 8); assert.equal(one(d, "npm test").open, undefined);
});

test("like is compared with like: the first run in a copy apart, twice the tests may take twice as long, a list of test files by its length", async () => {
  const d = project(), k = () => one(d, "npm test");
  await many(d, "npm test", 60, 8, 8, 8);
  assert.equal(k().warm.base.s, 8); assert.equal(k().cold.base, null);
  const e = project();
  for (let i = 0; i < 5; i++) await ran(e, "npm test", 30, { n: 100 });
  assert.deepEqual((await ran(e, "npm test", 110, { n: 200 })).odd, []); assert.equal((await ran(e, "npm test", 110, { n: 100, run: "r2" })).odd.length, 1);
  assert.equal(named("node --test a.test.js b.test.js", d).key, named(`node --test ${path.join(d, "c.test.js")} d.test.js`, d).key);
  assert.notEqual(named("node --test a.test.js", d).key, named("node --test b.test.js", d).key);
  assert.equal(limit(null), null);
});

test("a creeping slowdown never becomes normal by itself, and quicker runs do", async () => {
  const d = project();
  await many(d, "npm test", 20, 20, 20, 20);
  let said = [];
  for (let s = 22; s < 46; s += 2) { said.push(...(await ran(d, "npm test", s, { run: "r9" })).odd); time += 3600000; }
  assert.equal(said.length, 1); assert.match(said[0], /^CREEPING: 20s at its best/);
  assert.equal(one(d, "npm test").warm.base.s, 20);
  await many(d, "npm test", 5, 5, 5); assert.equal(one(d, "npm test").warm.base.s, 5);
});

test("said while it still runs, and not at its end again as a surprise to somebody else", async () => {
  const d = project(), heard = [];
  add(d, { op: "base", id: named("node slow.js", d).id, key: "node slow.js", warm: { s: 0.001 } }, { op: "start", id: named("node slow.js", d).id, key: "node slow.js", dir: d, t: "x" }, { op: "gone", t: "x" });
  const from = Date.now(), pc = { now: () => from + (Date.now() - from) * 100, cpu: () => 0, since: () => 0, short: () => false };
  // The limit is 20 s; a timer for that is too long for a test, so setTimeout runs a hundred times as fast here.
  const real = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => real(f, ms / 100, ...a);
  try { await watch({ dir: d, cmd: "node slow.js", by: { run: "r" }, pc, late: (l) => heard.push(l) }, async (began) => { began(77); await new Promise((r) => real(r, 500)); assert.equal(heard.length, 1); return { ok: true, out: "" }; }); } finally { globalThis.setTimeout = real; }
  assert.match(heard[0], /^LATE: node slow\.js takes 0s, is at 2\ds and still runs\. Hangs\? kit state p77 stop/);
});

test("three slow at once are one cause, said once", async () => {
  const d = project(), cmds = ["npm test", "npm run lint", "npm run build", "npm run types"], said = [];
  for (const c of cmds) await many(d, c, 8, 8, 8, 8);
  for (const c of cmds) said.push((await ran(d, c, 60)).odd);
  assert.deepEqual(said.map((x) => x.length), [1, 1, 1, 0]); assert.match(said[2][0], /^3 commands far over .* one shared cause/);
});

test("slow in run after run goes to a Helper once, and slow again after the fix is a regression", async () => {
  const d = project(), slow = (run) => ran(d, "npm test", 60, { run });
  await many(d, "npm test", 8, 8, 8, 8);
  await slow("a"); assert.equal(costly(d, "a", 0), null); assert.match(costly(d, "a", 6).text, /should take 8 s and took 60 s/);
  time += 3600000; await slow("b"); time += 3600000; assert.match((await slow("c")).odd[0], /3th run/);
  const { id } = costly(d, "c", 0); assert.equal(costly(d, "x", 9), null, "not in this run");
  add(d, { op: "cause", id, why: "reads every file twice" }); assert.equal(costly(d, "c", 9), null);
  await ran(d, "npm test", 8, { run: "d" });
  assert.match((await slow("e")).odd[0], /^REGRESSION \(fixed .*: reads every file twice\)\. EXPECTED/);
});

test("a failure right after a pass with no file changed is called what it is, and an edit is not", async () => {
  const d = project(); time = Date.now() + 60000;
  await ran(d, "npm test", 1); time += 1000;
  assert.match((await ran(d, "npm test", 1, { ok: false })).odd[0], /^FLAPS: passed/);
  await ran(d, "npm test", 1); fs.writeFileSync(path.join(d, "a.js"), "2"); fs.utimesSync(path.join(d, "a.js"), time / 1000 + 5, time / 1000 + 5);
  assert.deepEqual((await ran(d, "npm test", 1, { ok: false })).odd, []);
  await many(d, "npm run lint", 1, 1, 1);
  assert.match((await ran(d, "npm run lint", 1, { ok: false, me: "bbbbbb" })).odd[0], /^STARTED TO FAIL: passed its last 3/);
});

test("words that its own last run denies come back to whoever said them", async () => {
  const d = project(), me = { run: "r1", me: "aaaaaa" };
  await ran(d, "npm test", 74, { ok: false });
  assert.match(belied(d, me, "Added the cache. All tests pass.")[0], /SAID "All tests pass\."\. RECORDED: the last run of npm test failed/);
  assert.match(belied(d, me, "`npm test` takes 5 s.")[0], /RECORDED: 74s/);
  for (const fine of ["The tests don't pass yet.", "Lint passes.", "I passed the test names on.".replace("test", "file"), "npm test takes 70 seconds.", ""]) assert.deepEqual(belied(d, me, fine), [], fine);
  assert.deepEqual(belied(d, { ...me, me: "bbbbbb" }, "All tests pass."), []);
  await ran(d, "npm test", 74); assert.deepEqual(belied(d, me, "All tests pass."), []);
});

test("what was learned outlives the old lines", async () => {
  const d = project(); await many(d, "npm test", 8, 8, 8, 8);
  add(d, ...Array.from({ length: 900 }, (_, i) => ({ op: "gone", t: `x${i}`, pad: "x".repeat(600) })));
  assert.equal(rowsOf(d).length, 401); assert.equal(one(d, "npm test").warm.base.s, 8);
});

const P = (pid, parent, at, args, group = 0) => ({ pid, parent, group, at, args, cpu: 0, mb: 1 });
test("only what surely started in the job's copy is its own: never the user's, an agent's, T3 Code or Docker", () => {
  const s = { pid: 10, at: 1e6, end: 2e6, me: "a" }, now = 9e6, own = (list, o) => owned(list, [s], { now, ...o }).map((p) => p.pid);
  const list = [P(1, 0, 0, "init"), P(10, 1, 1e6, "sh -c x"), P(11, 10, 1.1e6, "node a.js"), P(12, 11, 5e6, "node child.js"), P(13, 11, 1.2e6, "docker run x"), P(14, 13, 1.2e6, "node in-docker.js"), P(20, 1, 1.2e6, "node other.js"), P(21, 1, 1.5e6, "node orphan.js", 10)];
  assert.deepEqual(own(list), [10, 11, 21, 12]);
  assert.deepEqual(own([P(10, 1, 5e6, "node somebody.js"), P(11, 10, 5e6, "node x.js")]), [], "the number was given to another process since");
  const dir = path.resolve("/copies/one"), f = (x) => path.join(dir, x), o = { dirs: [dir], since: 1e6 };
  assert.deepEqual(own([P(30, 1, 3e6, `node "${f("server.js")}"`), P(31, 30, 3e6, "node worker.js"), P(32, 1, 3e6, `code "${dir}"`), P(33, 1, 3e6, `claude --add-dir "${f("x")}"`), P(34, 1, 3e6, `node server.js --root "${dir}"`.replace("server.js", '"/usr/lib/server.js"')), P(35, 1, 5e5, `node "${f("old.js")}"`), P(36, 1, 3e6, `node "${dir}-two/server.js"`)], o), [30, 31]);
});

test("a start that never ended doesn't make the next process with its number, and its children, its own", () => {
  // A crash leaves no end line. The computer later gives the number to somebody else's shell, or server, days later.
  const s = { pid: 10, at: 1e6, me: "a" }, own = (list) => owned(list, [s], { now: 9e8 }).map((p) => p.pid);
  assert.deepEqual(own([P(10, 1, 5e8, "bash", 10), P(11, 10, 6e8, "node server.js", 10), P(12, 1, 6e8, "node watcher.js", 10)]), []);
  assert.deepEqual(own([P(11, 10, 1.1e6, "node orphan.js", 10)]), [11], "what is left of the command itself");
  const over = { ...s, end: 1.2e6 };
  assert.deepEqual(owned([P(10, 1, 5e8, "bash"), P(11, 10, 1.1e6, "node orphan.js"), P(12, 10, 6e8, "node server.js")], [over], { now: 9e8 }).map((p) => p.pid), [11], "older than the number's new holder, so still the command's");
});

test("process lists of Windows and ps are read alike", () => {
  assert.deepEqual(read('12 1 0 1700000000000 30 5 C:\\x\\node.exe a b\r\n'), [{ pid: 12, parent: 1, group: 0, at: 1700000000000, mb: 30, cpu: 5, args: "C:\\x\\node.exe a b" }]);
  assert.deepEqual(read("   12     1    12  1-00:00:10  2048   0:05.10 node a b\n", 1e9), [{ pid: 12, parent: 1, group: 12, at: 1e9 - 86410000, mb: 2, cpu: 5, args: "node a b" }]);
});

/** A project with a copy of it, as a worker has. */
const copied = () => { const d = project(), c = path.join(folder({}), "copy"); execFileSync("git", ["worktree", "add", "-q", "--detach", c], { cwd: d }); return [d, c]; };
test("a job's leftovers end with it, but not in the user's own folder, and not while code's command there still runs", async () => {
  const [d, c] = copied(), all = (dir, pid = 50) => [P(pid, 1, 3e6, `node "${path.join(dir, "server.js")}"`)], ids = (ps) => ps.map((p) => p.pid), kill = (ps) => ps, by = { run: "r1", me: "aaaaaa" };
  add(c, { op: "start", id: "x", key: "x", t: "1", ...by, dir: c, pid: 40, at: 1e6 });
  assert.equal(rowsOf(d).length, 1, "a copy shares its project's book");
  assert.deepEqual(ids(await leftovers(d, { ...by, since: 2e6 }, async () => all(c), kill)), [50]);
  assert.deepEqual(await leftovers(d, { ...by, since: 2e6, keep: [c] }, async () => all(c), kill), []);
  assert.deepEqual(await leftovers(d, { ...by, copy: d, since: 2e6, keep: [c] }, async () => all(d), kill), [], "no copy at all");
  assert.deepEqual(await leftovers(d, { ...by, me: "bbbbbb", since: 2e6 }, async () => all(c), kill), [], "somebody else's");
  assert.deepEqual(ids(await leftovers(d, { run: "r1", copy: c, since: 2e6 }, async () => all(c), kill)), [50]);
  add(c, { op: "start", id: "x", key: "x", t: "2", run: "r1", me: "", dir: c, pid: process.pid, at: 1e6 });
  assert.deepEqual(await leftovers(d, { run: "r1", copy: c, since: 2e6 }, async () => all(c), kill), []);
  for (let i = 0; i < 4; i++) assert.equal(await counted(d, 1, { run: `q${i}`, me: "x" }), "");
  assert.match(await counted(d, 40, { run: "q5", me: "x" }), /^EXPECTED 1, TOOK 40/);
});

test("a real orphan in the copy is found and ended", { timeout: 60000 }, async () => {
  const [d, c] = copied(); fs.writeFileSync(path.join(c, "server.mjs"), "setTimeout(() => {}, 60000)");
  const p = spawn(process.execPath, [path.join(c, "server.mjs")], { stdio: "ignore", windowsHide: true }), gone = new Promise((r) => { p.on("exit", r); });
  assert.ok((await processes()).some((x) => x.pid === p.pid));
  assert.equal((await leftovers(d, { run: "r1", copy: c, since: Date.now() - 10000 })).some((x) => x.pid === p.pid), true); await gone;
});

test("kit state: every line has an id to act on, hidden tests are never named, and nobody stops another's command", async () => {
  const d = project(), killed = [], me = "aaaaaa", o = (more) => ({ run: "r1", me, now: time, list: async () => [P(4_000_000, 1, t0, "sh -c npm test"), P(6, 4_000_000, t0, "node test.js")], kill: (ps) => { killed.push(...ps.map((p) => p.pid)); return ps; }, ...more });
  await many(d, "npm run lint", 2, 2, 2, 2); await ran(d, "npm run types", 1, { ok: false }); await ran(d, "python -m pytest tests/evil/test_secret.py", 1, { ok: false });
  const t0 = time, { id } = named("npm test", d); await many(d, "npm run build", 8, 8, 8, 8); await ran(d, "npm run build", 60);
  add(d, { op: "start", id, key: "npm test", t: "live", run: "r1", me, dir: d, pid: 4_000_000, at: t0 });
  const events = [{ type: "job", job: "one", state: "retrying", check: "lint", label: "Part one", at: new Date(time).toISOString() }, { type: "job", job: "two", state: "done", at: "" }], out = await state(d, [], o({ events }));
  assert.match(out, /RUNNING\n {2}p4000000 npm test \| aaaaaa/); assert.match(out, /ODD\n {2}\w{6} npm run build \| 60s, expected 8s/); assert.match(out, /FAILING\n {2}\w{6} npm run types/);
  assert.match(out, /JOBS\n {2}one: retrying, lint failed/); assert.match(out, /EXPECTED\n {2}\w{6} npm run lint \| 2s \| ok/); assert.doesNotMatch(out, /secret|evil/);
  await assert.rejects(state(d, [named("python -m pytest tests/evil/test_secret.py", d).id], o()), /^Error: No \w+ here/);
  await assert.rejects(state(d, ["p4000000", "stop"], o({ me: "bbbbbb" })), /stops only its own/); assert.deepEqual(killed, []);
  assert.match(await state(d, ["p4000000", "stop"], o()), /Stopped 2/); assert.deepEqual(killed, [4_000_000, 6]);
  const again = []; await state(d, [named("npm run lint", d).id, "again"], o({ again: (c, at) => again.push(c, at) })); assert.equal(again[0], "npm run lint");
  assert.match(await state(d, [named("npm run build", d).id], o()), /expected 8s.*\nlast ok 60s/);
  await state(d, [named("npm run build", d).id, "expect", "bigger now"], o()); assert.equal(one(d, "npm run build").warm.base.s, 60);
});

test("the gates and kit run write it down, with the hidden tests kept apart", async () => {
  const d = repo({ "package.json": { scripts: { test: "node --test" } }, "a.test.js": "require('node:test')('a', () => {});" }), odd = [];
  await runChecks(d, { real: true, by: { run: "r1" }, extra: [{ name: "harsh tests", cmd: 'node -e ""' }], odd: (l) => odd.push(l) });
  const rows = rowsOf(d).filter((r) => r.op === "run"); assert.deepEqual(odd, []);
  assert.deepEqual([rows.length, rows.find((r) => r.hidden).key, rows.find((r) => !r.hidden).n], [2, 'node -e ""', 1]);
  add(d, { op: "hidden", s: 200, slow: [{ file: "tests/evil/a.py", seconds: 90 }] }); assert.equal(slowTests(d).length, 1);
  add(d, { op: "hidden", s: 20, slow: [{ file: "tests/evil/a.py", seconds: 9 }] }); assert.deepEqual(slowTests(d), []);
  const r = spawnSync(process.execPath, [KIT, "run", "--", "node", "--test", "a.test.js"], { cwd: d, encoding: "utf8" }); assert.match(r.stdout, /\[exit 0/);
  const last = rowsOf(d).at(-1); assert.ok(last.ok && last.log && last.s > 0); assert.ok(rowsOf(d).at(-2).pid);
  let pid; await sh("node -e 0", d, { began: (p) => { pid = p; } }); assert.ok(pid > 0);
});
