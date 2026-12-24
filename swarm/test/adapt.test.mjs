// The Lead changes the plan while it is built: only on evidence, twice at most, and the same way however often T3 replays the run.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { changeOf, evidence, tellRunning } from "../mnm/run/adapt.mjs";
import { createScheduler } from "../mnm/run/schedule.mjs";
import { note } from "../mnm/run/runs.mjs";
import { evilTest, sized, swarm, task, write } from "./fake-swarm.mjs";

const jobs = (states) => Object.entries(states).map(([key, [state, ...needs]]) => ({ job: `1-a ${key}`, ref: `1-a/${key}`, lane: "1-a", state, t: { id: key, key, title: key, instructions: key, files: [`${key}.js`], needs, difficulty: "easy" } }));
const add = (id, needs = []) => ({ id, title: id, instructions: `do ${id}`, files: [`${id}.js`], needs, difficulty: "easy" });

test("only what speaks against the plan is evidence: not time, not quota, not a job that came too early", () => {
  assert.match(evidence({ ok: false, problem: "Blocked: the file format has no such field" }, "x"), /came to nothing/);
  assert.match(evidence({ ok: false, early: true, problem: "Blocked: the contract is impossible to keep" }, "x"), /came to nothing/);
  assert.match(evidence({ ok: true, tell: "The contract is wrong: read() can't return both" }, "x"), /says/);
  for (const r of [{ ok: true }, { ok: true, tell: "add takes three numbers now" }, { ok: true, tell: "There is nothing wrong with the contract" }, { ok: false, problem: "" }, { ok: false, problem: "Blocked: x", early: true },
    { ok: false, problem: "Blocked: out of time" }, { ok: false, problem: "You've hit your usage limit" }, { ok: false, problem: "x", begun: "branch" }]) assert.equal(evidence(r, "x"), "", JSON.stringify(r));
});

test("finished work stays, who runs is told, who waits is changed or dropped, and nothing waits in a circle", () => {
  const all = jobs({ done: ["done"], bad: ["failed"], runs: ["running"], waits: ["waiting", "bad"], late: ["waiting", "runs"] }), change = (v) => changeOf(v, { n: 1, lane: "1-a", by: "bad", jobs: all });
  assert.equal(change({}), null);
  assert.equal(change({ drop: [{ id: "1-a/done", why: "x" }, { id: "nobody", why: "x" }] }), null);
  const c = change({ why: "w", drop: [{ id: "bad", why: "gone" }, { id: "runs", why: "useless" }], change: [{ id: "1-a/waits", instructions: "other" }, { id: "runs", instructions: "new way" }], contract: "read() returns a list" });
  assert.deepEqual([c.dropped.map((d) => d.job), c.changed.map((x) => x.job), c.told.map((t) => t.job)], [["1-a bad"], ["1-a waits"], ["1-a runs", "1-a runs", "1-a runs"]]);
  const n = change({ change: [{ id: "bad", instructions: "again" }], add: [add("x", ["y", "waits", "late", "done"]), add("y", ["x", "bad"]), add("y"), add("z"), add("too many")] });
  assert.deepEqual(n.redone, ["1-a bad"]);
  assert.equal(n.added.length, 4, "four new ones at most");
  const by = Object.fromEntries(n.added.map((t) => [t.key, t.needs]));
  assert.equal(new Set(Object.keys(by)).size, 4);
  assert.ok(by["c1-x"].includes("late") && !by["c1-x"].includes("waits") && !by["c1-x"].includes("done"), JSON.stringify(by));
  const seen = []; for (const t of n.added) { for (const k of t.needs) assert.ok(k === "late" || seen.includes(k), `${t.key} waits for ${k}`); seen.push(t.key); }
});

test("a running job is told in the middle of its turn, where T3 Code can", async () => {
  const sent = [], turn = (step, more) => ({ run: "abc", step, thread: `t ${step}`, turn: "r1", takes: true, waits: false, ...more });
  await tellRunning("abc", [{ job: "1-a x", text: "new way" }, { job: "1-a y", text: "no" }], { turns: async () => [turn("1-a x 0"), turn("1-a x more 0"), turn("1-a y 0", { takes: false })], send: async (...a) => sent.push(a) });
  assert.equal(sent.length, 1); assert.equal(sent[0][0], "t 1-a x 0"); assert.match(sent[0][1], /new way/); assert.deepEqual(sent[0][2], { turn: "r1" });
});

test("two long names that are alike up to the cut stay two jobs, also next to an earlier one of that name", () => {
  const long = "write the reader for the old file format", c = changeOf({ add: [add(`${long} one`), add(`${long} two`, [`${long} one`]), add("x")] }, { n: 1, lane: "1-a", by: "a", jobs: jobs({ a: ["done"], "c1-x": ["waiting"] }) });
  const keys = c.added.map((t) => t.key);
  assert.equal(new Set([...keys, "c1-x"]).size, 4, keys.join()); assert.deepEqual(c.added.map((t) => t.id), keys);
  const two = c.added.find((t) => t.title.endsWith("two")); assert.deepEqual(two.needs, [c.added.find((t) => t.title.endsWith("one")).key]);
  const five = changeOf({ change: ["a", "b", "c", "d", "e"].map((id) => ({ id, instructions: "again" })) }, { n: 1, lane: "1-a", by: "a", jobs: jobs(Object.fromEntries([..."abcde"].map((k) => [k, ["failed"]]))) });
  assert.deepEqual([five.added.length, five.redone.length], [4, 4], "a failed job over the limit stays open");
});

test("a need that would close a circle through the job that led to it is left out, and said", () => {
  const c = changeOf({ add: [add("n", ["w"]), add("free", ["other"])] }, { n: 1, lane: "1-a", by: "a", jobs: jobs({ a: ["done"], w: ["waiting", "a"], other: ["running"] }) });
  assert.deepEqual(c.added.map((t) => t.needs), [[], ["other"]]); assert.deepEqual(c.loose, [{ job: "n", need: "w" }]);
  assert.match(c.added[0].instructions, /comes after this job: "w"/);
  // Also through the new jobs of an earlier change, while the job that led to those still waits for them.
  const all = jobs({ a: ["done"], j: ["done"], w: ["waiting", "a"], "c1-n": ["running", "j"] });
  all.find((x) => x.t.key === "c1-n").t.by = "a";
  assert.deepEqual(changeOf({ add: [add("m", ["w"])] }, { n: 2, lane: "1-a", by: "c1-n", jobs: all }).added[0].needs, []);
});

/** One part's jobs as `team` in mnm-swarm.ts runs them, without AIs: random plans, ends and changes. `guard`: whether changeOf's own check is on. Returns how many were stuck. */
async function play(seed, guard = true) {
  let x = seed; const rnd = (n) => { x = (x * 48271) % 2147483647; return x % n; }, some = (xs) => xs.filter(() => !rnd(3));
  const keys = Array.from({ length: 2 + rnd(6) }, (_, i) => `j${i}`), tasks = keys.map((k, i) => ({ ...add(k, some(keys.slice(0, i))), key: k })), state = new Map(), done = new Set(), pool = createScheduler({ perLane: 1 + rnd(3), global: 1 + rnd(3) });
  let looks = 0, stuck = 0, ran = 0;
  const one = async (t, group) => {
    const bad = await new Promise((go) => pool.enqueue({ lane: "a", priority: rnd(5), orderIndex: rnd(9), ready: () => t.needs.every((n) => done.has(n)), go: () => go(false), stuck: () => go(true) }));
    if (bad) stuck++; else {
      ran++; state.set(t.key, "running");
      for (let i = rnd(4); i > 0; i--) await Promise.resolve();
      state.set(t.key, rnd(2) ? "done" : "failed"); pool.release("a");
      if (looks < 5 && !rnd(2)) {
        const n = ++looks; for (let i = rnd(4); i > 0; i--) await Promise.resolve();
        const names = [...tasks.map((y) => y.key), "n0", "n1", "n2"], pickOf = () => some(names).map((id) => ({ id, why: "w", instructions: "i" }));
        const c = changeOf({ drop: some(pickOf()), change: some(pickOf()), add: ["n0", "n1", "n2"].slice(rnd(4)).map((id) => add(id, some(names))) }, { n, lane: "a", by: t.key, jobs: tasks.map((y) => ({ job: `a ${y.key}`, ref: `a/${y.key}`, lane: "a", t: y, state: state.get(y.key) ?? "waiting" })) });
        const added = (c?.added ?? []).map((y) => (guard ? y : { ...y, needs: [...y.needs, ...some(tasks.map((z) => z.key))] }));
        tasks.push(...added);
        if (added.length) { const g = { left: added.length }; pool.expect("a", added.length); pool.over("a"); await Promise.all(added.map((y) => one(y, g))); }
      }
    }
    done.add(t.key); pool.over("a", group && --group.left === 0 ? 0 : 1);
  };
  pool.expect("a", tasks.length);
  const first = [...tasks];
  let late; const end = await Promise.race([Promise.all(first.map((t) => one(t))).then(() => "ended"), new Promise((ok) => { late = setTimeout(ok, 2000, "hangs"); })]);
  clearTimeout(late);
  assert.equal(end, "ended", `seed ${seed} hangs`);
  assert.deepEqual([done.size, ran + stuck], [tasks.length, tasks.length], `seed ${seed}`);
  return stuck;
}
test("random plans with random changes always end: no job ever gets stuck, and without the check for circles the scheduler still ends them", async () => {
  let saved = 0;
  for (let seed = 1; seed <= 3000; seed++) { assert.equal(await play(seed), 0, `seed ${seed}: a circle got through`); saved += await play(seed, false); }
  assert.ok(saved > 50, `only ${saved} jobs were stuck without the check, so this proves little`);
});

const lane = (tasks) => () => ({ summary: "Adds.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes: [{ id: "a", title: "A", goal: "g", tasks }] });
/** Who does which job of the part, by its key. The others write the file they are called after. */
const workers = (by) => ({ "1-a": (c) => { const key = c.name.split(" ")[1]; return (by[key] ?? (({ dir }) => make(dir, key)))(c); } });
const make = (dir, f, body = "export const x = 1;\n") => { write(dir, `src/${f}.js`, f === "add" ? "export const add = (a, b) => a + b;\n" : body); return { worktree: dir, summary: `${f} works` }; };

test("a job that can't be done makes the Lead change the plan: new work comes before what waits for it, dropped work is never started, and a replay gives the same run", async () => {
  let saw = null;
  const over = {
    ...sized("normal"), lead: lane([task("add"), task("bad"), task("next", { needs: ["bad"] }), task("useless", { needs: ["bad"] })]),
    ...workers({
      bad: ({ dir }) => ({ worktree: dir, summary: "", blocked: "The format has no such field, so this can't be stored that way" }), "c1-bad": ({ dir }) => make(dir, "side"),
      next: ({ dir }) => { saw = fs.existsSync(path.join(dir, "src/side.js")); return make(dir, "next"); },
    }),
    change: () => ({ why: "The format can't hold it", drop: [{ id: "1-a/bad", why: "impossible" }, { id: "1-a/useless", why: "pointless now" }], change: [{ id: "1-a/next", instructions: "write next in the new way" }], add: [{ id: "bad", title: "Side file", instructions: "write the side file", files: ["src/side.js"], difficulty: "easy" }], contract: "Extra fields live in src/side.js" }),
    news: ({ dir, brief }) => { assert.match(brief, /Extra fields live in/); return { worktree: dir, summary: "all hold", command: "x", blocked: "All of them still hold" }; },
  };
  const { out, names, t3, events } = await swarm(over);
  const brief = (x) => t3.seen.find((s) => s.name === x)?.brief ?? "";
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(saw, true, "what waited for the failed job waits for the new one");
  assert.match(brief("change plan 1"), /came to nothing[^]*no such field[^]*1-a\/bad \(failed\)[^]*1-a\/next \(waiting\)/);
  assert.equal(t3.seen.find((s) => s.name === "change plan 1").thread, "lead");
  assert.match(brief("1-a next 0"), /write next in the new way[^]*Changed by the Lead during the build[^]*Extra fields live in/);
  assert.ok(!names.some((x) => /useless|finish/.test(x)), names.join());
  assert.match(brief("reviewer"), /The Lead dropped[^]*"useless"[^]*The Lead changed the contract/);
  const plan = events.findLast((e) => e.type === "plan");
  assert.match(plan.plain, /^The Lead changed the plan: The format can't hold it\. 1 new job \("Side file"\)/); assert.match(plan.contract, /Extra fields/);
  assert.deepEqual(plan.lanes[0].tasks.map((t) => t.id), ["add", "next", "c1-bad"]);
  const again = await swarm(over, {}, { replay: true });
  assert.equal(again.out.ok, true, JSON.stringify(again.out));
  assert.deepEqual([...again.names].sort(), [...names].sort());
});

test("the Lead looks twice at most, a plan that stays costs nothing more, and a small job never asks", async () => {
  const blocked = ({ dir }) => ({ worktree: dir, summary: "", blocked: "This can't be done as written" });
  const over = { lead: lane([task("add"), task("b1", { needs: ["add"] }), task("b2", { needs: ["b1"] }), task("b3", { needs: ["b2"] })]), ...workers({ b1: blocked, b2: blocked, b3: blocked, finish: blocked }) };
  const { names, out, events } = await swarm({ ...sized("normal"), ...over });
  assert.equal(names.filter((x) => x.startsWith("change plan")).length, 2);
  assert.equal(events.filter((e) => e.type === "plan").length, 1);
  assert.equal(out.ok, false); assert.equal(out.unfinished.length, 3, JSON.stringify(out.unfinished));
  const small = await swarm({ ...sized("small"), ...over });
  assert.ok(!small.names.some((x) => x.startsWith("change plan")));
  const fine = await swarm({ ...sized("normal"), lead: lane([task("add")]) });
  assert.ok(!fine.names.some((x) => x.startsWith("change plan")));
});

test("a job that may only have come too early gets its second try first, and the Lead is asked when that fails too", async () => {
  const blocked = ({ dir }) => ({ worktree: dir, summary: "", blocked: "There is no table to read from" });
  const { names, out } = await swarm({
    ...sized("normal"), lead: lane([task("add"), task("odd")]), ...workers({ odd: blocked, finish: blocked }),
    change: () => ({ why: "There is no table", change: [{ id: "odd", instructions: "write the table too" }] }),
  }, {}, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  const at = (x) => names.findIndex((n) => n.startsWith(x));
  assert.ok(at("1-a finish odd") > 0 && at("1-a finish odd") < at("change plan 1") && at("change plan 1") < at("1-a c1-odd"), names.join());
});

test("a new job that asks for work which waits for the job that led to it doesn't hang the run", async () => {
  let free; const run = swarm({
    ...sized("normal"), lead: lane([task("add"), task("w", { needs: ["add"] })]),
    ...workers({ add: ({ dir }) => ({ ...make(dir, "add"), tell: "The contract is wrong: one file is missing" }) }), change: () => ({ why: "One file is missing", add: [{ ...add("n", ["w"]), files: ["src/n.js"] }] }),
  }, {}, { replay: true }).finally(() => clearTimeout(free));
  const { out, events } = await Promise.race([run, new Promise((_, no) => { free = setTimeout(no, 60000, new Error("it hangs")); })]);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(events.findLast((e) => e.type === "plan").plain, /"n" can't wait for "w", which waits for it/);
});

test("who builds on a job that the Lead dropped hears that it won't come, and why", async () => {
  const { t3 } = await swarm({
    ...sized("normal"), lead: lane([task("add"), task("bad", { needs: ["add"] }), task("mid", { needs: ["bad"] }), task("end", { needs: ["mid"] })]),
    ...workers({ bad: ({ dir }) => ({ worktree: dir, summary: "", blocked: "There is no such format" }) }), change: () => ({ why: "x", drop: [{ id: "bad", why: "no such format" }, { id: "mid", why: "nobody can read it" }] }),
  });
  assert.match(t3.seen.find((s) => s.name === "1-a end 0").brief, /Not there yet[^]*- mid: The Lead dropped it: nobody can read it/);
});

test("two jobs that fail at the same moment get one look after the other, also in a replay", async () => {
  let busy = 0, most = 0;
  const blocked = ({ dir }) => ({ worktree: dir, summary: "", blocked: "The contract asks for something impossible" });
  const { out, names } = await swarm({
    ...sized("normal"), lead: lane([task("add"), task("b1"), task("b2"), task("end", { needs: ["b1", "b2"] })]), ...workers({ b1: blocked, b2: blocked }),
    change: async ({ name }) => {
      most = Math.max(most, ++busy); await new Promise((r) => setTimeout(r, 50)); busy--;
      return { why: name, drop: ["b1", "b2"].map((id) => ({ id, why: "impossible" })), add: [{ id: "new", title: name, instructions: "do it", files: [`src/n${name.at(-1)}.js`], difficulty: "easy", needs: ["end"] }] };
    },
  }, {}, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.equal(most, 1);
  assert.ok(names.includes("1-a c1-new 0") && names.includes("1-a c2-new 0") && names.includes("1-a end 0"), names.join());
});

test("what the user says while it is built reaches the plan, once", async () => {
  let id;
  const { names, t3, out } = await swarm({
    ...sized("normal"), lead: lane([task("add"), task("more", { needs: ["add"] })]),
    ...workers({ add: ({ dir }) => { note(id, { type: "steer", from: "The user", to: "all", text: "Forget more, I want less" }); return make(dir, "add"); } }),
    change: () => ({ why: "You want less", drop: [{ id: "more", why: "you don't want it" }] }),
    news: ({ dir }) => { write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5));")); return { worktree: dir, summary: "t", command: "node --test tests/evil/add.test.js" }; },
  }, {}, { before: (r) => { id = r; }, replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(t3.seen.find((s) => s.name === "change plan 1").brief, /Forget more/);
  assert.ok(!names.some((x) => x.startsWith("1-a more")), names.join());
});

test("whom and what the Dispatcher names reaches those who need it, and an ordinary job's briefs stay as they were", async () => {
  const says = { experts: [{ field: "integer programming", eyes: "Is every bound valid?" }], methods: ["murphys-law"], risks: ["a sum that is silently wrong"], uses: ["computer"] };
  const run = (more) => swarm({ dispatcher: () => ({ size: "normal", why: "x", reasoning: "high", ...more }), lead: lane([task("add", { expert: "integer programming" }), task("side")]), ...workers({}) });
  const { t3, events, out } = await run(says), brief = (x, y = t3) => y.seen.find((s) => s.name === x).brief;
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(brief("dispatcher"), /To use here: .*computer: 4 CPU threads/);
  assert.match(brief("look up"), /people from these fields[^\n]*integer programming/);
  assert.match(brief("lead"), /Murphy's law[^]*What this job calls for[^]*integer programming[^]*silently wrong/);
  assert.match(brief("1-a add 0"), /specialist for integer programming/); assert.doesNotMatch(brief("1-a side 0"), /specialist/);
  assert.match(brief("1-a side 0"), /Where you work\n- The computer/);
  for (const x of [/Murphy's law/, /Is every bound valid/, /Worst if wrong here[^]*silently wrong/]) assert.match(brief("breaker"), x);
  assert.ok(events.some((e) => e.type === "job" && e.as === "integer programming"));
  const plain = await run({});
  for (const x of ["look up", "lead", "breaker"]) assert.doesNotMatch(brief(x, plain.t3), /What this job calls for|Worst if wrong here|people from these fields/);
});

test("in plan mode the Dispatcher's word reaches the Checker of the answer", async () => {
  const decision = { decision: "Do it", why: "w", claims: [{ text: "c", how: "h" }], rejected: [], unsure: [], next: [], worktree: "." };
  const { t3 } = await swarm({ dispatcher: () => ({ size: "normal", why: "x", reasoning: "high", risks: ["the wrong key is deleted"], experts: [{ field: "key storage", eyes: "Who can read it?" }] }), lead: () => decision, settle: () => ({ ...decision, rulings: [] }) }, {}, { config: { mode: "plan" } });
  const brief = (x) => t3.seen.find((s) => s.name === x).brief;
  assert.match(brief("check"), /Who can read it\?[^]*the wrong key is deleted/); assert.match(brief("look up"), /people from these fields[^\n]*key storage/);
});

test("when a repair fails, the next one is made by whom the failure calls for", async () => {
  let n = 0;
  const { events } = await swarm({
    dispatcher: () => ({ size: "normal", why: "x", reasoning: "high", experts: [{ field: "rounding arithmetic", eyes: "Which cent goes where?" }] }),
    "1-core": ({ dir }) => { write(dir, "src/add.js", "export const add = () => 5;\n"); return { worktree: dir, summary: "add" }; },
    judge: () => ({ wrongTests: [], broken: [n++ ? "the rounding of the sum is off" : "add is off"] }),
    repair: ({ dir, name }) => { write(dir, "src/add.js", name.startsWith("repair build1") ? "export const add = () => 5; // x\n" : "export const add = (a, b) => a + b;\n"); write(dir, "test/add.test.js", `// ${name}\n`); return { worktree: dir, summary: "tried" }; },
  });
  const as = (job) => events.find((e) => e.type === "job" && e.job === job)?.as;
  assert.deepEqual([as("repair build1"), as("repair build2")], [undefined, "rounding arithmetic"]);
});
