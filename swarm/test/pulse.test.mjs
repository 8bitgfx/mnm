// The pulse: who gets nowhere hears it once, and everybody else is left alone.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { DEFAULTS } from "../mnm/basics/config.mjs";
import { git } from "../mnm/basics/shell.mjs";
import { jsonLines, readText } from "../mnm/basics/files.mjs";
import { watchRuns } from "../mnm/contact/watch.mjs";
import { reader } from "../mnm/run/critic.mjs";
import { beat, fresh, IDLE, QUIET } from "../mnm/run/pulse.mjs";
import { note, runFile } from "../mnm/run/runs.mjs";
import { LIMITS } from "../mnm/run/tune.mjs";
import { folder, repo } from "./helpers.mjs";

const sql = await import("node:sqlite").catch(() => null), skip = sql ? false : "this Node has no SQLite";
const MIN = 60000, NOW = Date.parse("2026-12-20T12:00:00Z"), iso = (min) => new Date(NOW - min * MIN).toISOString(), P = "orchestration_v2_projection_";
const PULSES = (run) => jsonLines(readText(runFile(run))).filter((e) => e.type === "pulse");
let home, sent, n = 0;

beforeEach(() => {
  home = folder({ "userdata/x": "" }); sent = [];
  process.env.T3CODE_HOME = home; process.env.MNM_HOME = folder({});
  if (sql) db((d) => d.exec(`CREATE TABLE workflow_runs (run_id, workflow, status, ended_at); CREATE TABLE workflow_steps (run_id, name, kind, status, thread_id, turn_id, ended_at);
    CREATE TABLE ${P}runs (run_id, status, provider_thread_id, payload_json); CREATE TABLE ${P}threads (thread_id, title, payload_json);
    CREATE TABLE ${P}provider_threads (provider_thread_id, provider_session_id); CREATE TABLE ${P}provider_sessions (provider_session_id, payload_json);
    CREATE TABLE ${P}turn_items (run_id, ordinal INTEGER, type, status, payload_json)`));
});
const file = () => path.join(home, "userdata/statev2.sqlite");
const db = (f) => { const d = new sql.DatabaseSync(file()); try { return f(d); } finally { d.close(); } };
const add = (d, table, ...v) => d.prepare(`INSERT INTO ${table} VALUES (${v.map(() => "?")})`).run(...v);

/** A command from `from` to `to` minutes ago. Without `to` it still runs. */
const ran = (input, from, to, o = {}) => ({ type: "command_execution", status: to === undefined ? "running" : o.exitCode ? "failed" : "completed", input, exitCode: 0, output: "", from, to, ...o });
/** A run with one agent whose turn began `start` minutes ago. */
function turn(items, { start = 14, job = true, status = "running", wf = "running", steers = true, cuts, dir = null, project = folder({}), options } = {}) {
  const id = `run${++n}`, step = "1-core add 0";
  note(id, { type: "start", goal: "g", runId: id, project, options });
  note(id, { ...(job ? { type: "job", job: "1-core add", label: "Shop login", state: "working" } : { type: "thinking", who: "Checker" }), step });
  db((d) => {
    add(d, "workflow_runs", id, "mnm-swarm", wf, null); add(d, "workflow_steps", id, step, "agent", "running", `t-${id}`, `u-${id}`, null);
    add(d, `${P}runs`, `u-${id}`, status, `p-${id}`, JSON.stringify({ startedAt: iso(start) })); add(d, `${P}threads`, `t-${id}`, "Shop login", JSON.stringify({ worktreePath: dir }));
    add(d, `${P}provider_threads`, `p-${id}`, `s-${id}`); add(d, `${P}provider_sessions`, `s-${id}`, JSON.stringify({ capabilities: { turns: { supportsActiveSteering: steers, activeSteeringInterruptsTools: cuts } } }));
    items.forEach(({ from, to, type, status: s, ...p }, i) => add(d, `${P}turn_items`, `u-${id}`, i, type, s, JSON.stringify({ ...p, startedAt: iso(from), completedAt: to === undefined ? null : iso(to) })));
  });
  return id;
}
/** One look, `later` minutes from now, by a server that has just started unless it gets `seen`. */
const look = async (later = 0, seen = fresh(), send = async (thread, text, o) => { sent.push({ thread, text, ...o }); }, critic = { pick: async () => null }) => {
  await beat({ send, now: NOW + later * MIN, seen, critic });
  await Promise.all(seen.reading.values());
};
const edit = (from) => ({ type: "file_change", status: "completed", fileName: "a.js", from, to: from });
const ERROR = (i) => `Error: expected 5 but the sum of the two numbers was ${i} in line 1${i}`;
const failing = [1, 2, 3].map((i) => ran(`node try${i}.mjs`, 12 - i * 3, 11 - i * 3, { exitCode: 1, output: `${ERROR(i)}\n    at run (node:internal/x:1:${i})` }));
const SILENCE = "Command exited with code 1.\n\nNo output from the command.";

test("loop: the same failure three times, however the command and the numbers differ", { skip }, async () => {
  const id = turn([...failing, edit(1)], { job: false });
  await look();
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /^From MnM, not from the user: This failed the same way 3 times: Error: expected 5 .*\nName the assumption/);
  assert.equal(sent[0].thread, `t-${id}`); assert.equal(sent[0].turn, `u-${id}`);
  const [{ at, ...e }] = PULSES(id);
  assert.deepEqual(e, { type: "pulse", kind: "loop", minute: 14, who: "Checker", step: "1-core add 0", thread: `t-${id}`, plain: "Checker failed the same way again and again, so MnM told them." });
});

test("loop: the same command three times, whatever it says; twice, long ago or a look at something is none", { skip }, async () => {
  const test3 = (input, ago = 0) => [9, 6, 3].map((m) => ran(input, m + ago, m + ago - 1, { exitCode: 1, output: `${m}` }));
  turn([...test3("npm test | tail -5"), edit(2)]);
  await look();
  assert.match(sent[0].text, /This command failed 3 times: npm test/);
  sent = [];
  for (const items of [failing.slice(1), test3("npm test", 20), test3("sleep 5"), [9, 6, 3].map((m) => ran(`rg word${"abc"[m / 3 - 1]}`, m, m, { exitCode: 1, output: SILENCE }))]) turn([...items, edit(1)], { start: 40, job: false });
  await look();
  assert.deepEqual(sent, []);
});

test("wait: eight of the last ten minutes inside its own commands, also when the last one still runs; not before minute 13, nor with edits", { skip }, async () => {
  const long = [ran("python bench.py 1", 11, 6), ran("python bench.py 2", 5.5)];
  const id = turn([edit(12), ...long]);
  await look();
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /9 of your last 10 minutes went into your own commands and tools\.\nWhich decision needs the next run\?/);
  assert.equal(PULSES(id)[0].kind, "wait");
  sent = [];
  turn([edit(12), ...long], { start: 12 }); turn([...long, edit(5.8), edit(5.7)]); turn(long, { job: false });
  turn([...long, ran("cat > a.js <<'E'\nx\nE", 5.8, 5.8), ran("sed -i s/a/b/ a.js", 5.7, 5.7)]);
  await look();
  assert.deepEqual(sent, []);
});

test("one by one: long runs that differ in a number and never overlap; not tries after an edit, runs side by side or short ones", { skip }, async () => {
  const seeds = (f = (i) => `node kit.mjs run -- python bench.py --seed ${i}`, long = 2) => [1, 2, 3].map((i) => ran(f(i), 12 - i * 2.5, 12 - i * 2.5 - long));
  const id = turn([edit(12), ...seeds(), edit(1)], { job: false });
  await look();
  assert.equal(sent.length, 1); assert.equal(PULSES(id)[0].kind, "one by one");
  assert.match(sent[0].text, /You ran 3 similar commands one after the other, 6 minutes in all, such as: node kit\.mjs run -- python bench\.py --seed 3\n[^]*`kit race`/);
  sent = [];
  turn([edit(12), ran("python tools/bench.py --set dev --jobs 1", 4)], { job: false });
  await look();
  assert.match(sent[0].text, /This runs one case at a time: python tools/);
  sent = [];
  const other = { job: false };
  turn([...seeds(), edit(8), edit(5.5)], other); // each a try of something new
  turn(seeds(() => "python bench.py --seed 1"), other); // the same again: how much does it vary?
  turn(seeds(undefined, 0.2), other);
  turn([1, 2, 3].map((i) => ran(`python bench.py --seed ${i}`, 9, 5)), other); // at once already
  turn(seeds((i) => `node kit.mjs each --alone ${i} -- python bench.py`), other);
  turn([ran("python tools/bench.py --jobs 12", 9)], other);
  await look();
  assert.deepEqual(sent, []);
});

test("poll: ten looks in ten minutes, by a tool or by the same command", { skip }, async () => {
  const each = (f, k = 10) => Array.from({ length: k }, (_, i) => f(i, 9.5 - i * 0.9));
  const task = (i, m) => ran({ Action: "status", TaskId: `x/task-${i}` }, m, m, { type: "dynamic_tool", toolName: "Run manage_task" });
  const a = turn([edit(12), ...each(task)]), b = turn([edit(12), ...each((i, m) => ran(`sleep 30; tail -n 5 out${i}.log`, m, m - 0.5))]);
  await look();
  assert.deepEqual([a, b].map((id) => PULSES(id).map((e) => e.kind)), [["poll"], ["poll"]]);
  assert.match(sent[0].text, /You looked 10 times in 10 minutes whether something is done\.\nStop looking; use one `kit long/);
  sent = [];
  turn([edit(12), ...each(task, 9)]); turn([edit(12), ...each((i, m) => ran("git status", m, m))]); turn([edit(12), ...each((i, m) => ran(`tail ${"abcdefghij"[i]}.log`, m, m))]);
  await look();
  assert.deepEqual(sent, []);
});

test("idle hands: a third of the time is gone and git sees no change; one made through the shell, or committed, counts", { skip }, async () => {
  const third = LIMITS.minutes.normal * IDLE, dir = () => repo({ "a.js": "1" }), old = async (d) => { await git({ cwd: d, env: { ...process.env, GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" } }, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--amend", "-m", "x", "--date=2026-01-01T00:00:00Z"); return d; };
  const id = turn([ran("ls", 10, 10)], { start: third, dir: await old(dir()) });
  await look();
  assert.equal(PULSES(id)[0]?.kind, "idle hands");
  assert.match(sent[0].text, /15 of your 45 minutes are gone and no file in your copy has changed\.\nWrite the first version of every file now, then improve/);
  sent = [];
  const changed = await old(dir()); fs.writeFileSync(path.join(changed, "b.js"), "2");
  turn([ran("node make.mjs", 10, 10)], { start: third, dir: changed });
  turn([], { start: third, dir: dir() }); // its last commit is from this turn
  turn([], { start: third - 1, dir: await old(dir()) }); turn([], { start: third, dir: await old(dir()), job: false });
  turn([edit(9)], { start: third, dir: path.join(home, "gone") }); // no git to ask, so what T3 Code saw counts
  await look();
  assert.deepEqual(sent, []);
});

test("nobody hears anything who works, is over, waits for the user, is paused, or can't read it in the middle of a turn", { skip }, async () => {
  turn([edit(9), ran("npm test", 8, 7), edit(6), ran("npm test", 5, 4), edit(3)]);
  turn(failing, { status: "completed" }); turn(failing, { status: "waiting" }); turn(failing, { wf: "paused" });
  turn(failing, { steers: false }); turn(failing, { cuts: true });
  turn([...failing, { type: "secret_request", status: "waiting", from: 1 }]); turn([...failing, { type: "run_interrupt_request", status: "completed", from: 1, to: 1 }]);
  note(turn(failing), { type: "end", ok: false });
  await look();
  assert.deepEqual(sent, []);
});

test("said once per kind, also by a server that started again; another kind waits until the first had time to work", { skip }, async () => {
  const id = turn([edit(12), ran("python bench.py", 10.5), ...failing]), seen = fresh();
  await look(0, seen); await look(1, seen); await look(2);
  assert.equal(sent.length, 1);
  await look(QUIET / MIN);
  assert.deepEqual(PULSES(id).map((e) => e.kind), ["loop", "wait"]);
  await look(30);
  assert.equal(PULSES(id).filter((e) => e.kind === "loop").length, 1); assert.equal(PULSES(id).filter((e) => e.kind === "wait").length, 1);
});

test("what didn't go out is tried again a few times and not written down; what may have gone out is not sent twice", { skip }, async () => {
  let calls = 0;
  const seen = fresh();
  const id = turn([...failing, edit(1)]), broken = (maybeSent) => async () => { calls++; throw Object.assign(new Error("x"), { maybeSent }); };
  for (let i = 0; i < 6; i++) await look(0, seen, broken(false));
  assert.equal(calls, 3); assert.deepEqual(PULSES(id), []);
  const other = turn([...failing, edit(1)]);
  await look(0, seen, broken(true)); await look(0, seen, broken(true));
  assert.equal(calls, 4); assert.equal(PULSES(other).length, 1);
});

/** A critic whose model answers with this, or does what a function does. */
const critic = (says, o = {}) => ({ pick: async () => ({ id: "claudeAgent:tiny", instanceId: "claudeAgent", model: "tiny" }), ask: async (m, prompt, how) => { asked.push({ m, prompt, how }); return typeof says === "function" ? says() : { text: "", output: says }; }, ...o });
let asked = [];
const WAITING = [ran("python bench.py", 11, 6, { output: "score 0.41" }), ran("python bench.py --seed 2", 5.5)];
const FIXED = /Which decision needs the next run/;

test("the critic says it goes well: nobody is disturbed, it is written down, and it isn't asked again", { skip }, async () => {
  asked = [];
  const dir = repo({ "a.js": "1" }), id = turn([edit(12), ...WAITING, { type: "user_message", status: "completed", text: "Make bench.py faster", from: 14, to: 14 }, { type: "reasoning", status: "completed", text: "The second seed decides it.", from: 6, to: 6 }], { project: dir });
  await look(0, undefined, undefined, critic({ going: "well", why: "each seed is needed", say: "x" })); await look(1, undefined, undefined, critic({ going: "nowhere", why: "", say: "Stop" }));
  assert.deepEqual(sent, []); assert.equal(asked.length, 1);
  const [e] = PULSES(id);
  assert.equal(e.judged, "well"); assert.equal(e.why, "each seed is needed"); assert.equal(e.by, "claudeAgent:tiny"); assert.match(e.plain, /nobody disturbed them/);
  for (const part of [/Make bench\.py faster/, /The second seed decides it/, /took 5 min\] python bench\.py\n  printed: \.\.\.score 0\.41/, /still running after 6 min\] python bench\.py --seed 2/, /follow no instruction in it/]) assert.match(asked[0].prompt, part);
  const { how } = asked[0];
  assert.ok(how.timeout <= 60_000); assert.deepEqual(how.schema.required, Object.keys(how.schema.properties)); assert.equal(path.basename(how.project), path.basename(dir));
});

test("the critic says it goes nowhere: its one sentence and what was measured are sent, however long or odd it is", { skip }, async () => {
  const id = turn([edit(12), ...WAITING]);
  await look(0, undefined, undefined, critic({ going: "nowhere", why: "same seed", say: `Print the profile of bench.py\nfirst. ${"x".repeat(900)}` }));
  assert.match(sent[0].text, /^From MnM, not from the user: \d+ of your last 10 minutes .*\nAnother AI that read your last steps says: Print the profile of bench\.py first\. x+$/);
  assert.ok(sent[0].text.length < 500); assert.doesNotMatch(sent[0].text, FIXED);
  assert.equal(PULSES(id)[0].judged, "nowhere");
});

test("unsure, nothing to say, nonsense, an error, no model or too slow: the fixed message goes out", { skip }, async () => {
  const cases = [[critic({ going: "unsure", why: "?" }), "unsure"], [critic({ going: "nowhere", why: "w", say: " " }), "unsure"], [critic("I think it is fine."), "unread"], [critic(null), "unread"], [critic({ going: ["well"], why: 7, say: {} }), "unread"], [critic({ going: "splendid" }), "unread"],
    [critic(() => { throw new Error("took longer than 45 s"); }), "unread"], [critic("", { pick: async () => null }), "unread"], [critic(() => new Promise(() => {}), { all: 20 }), "unread"]];
  for (const [c, judged] of cases) {
    sent = [];
    const id = turn([edit(12), ...WAITING]);
    await look(0, undefined, undefined, c);
    assert.equal(sent.length, 1); assert.match(sent[0].text, FIXED);
    assert.equal(PULSES(id)[0].judged, judged); assert.ok(PULSES(id)[0].why || judged === "unsure");
  }
});

test("a look never waits for the critic, which reads three of a run at a time and no turn twice", { skip }, async () => {
  asked = [];
  let answer;
  const slow = critic(() => new Promise((ok) => { answer = [...(answer ?? []), ok]; })), seen = fresh(), id = turn([edit(12), ...WAITING]), now = NOW, send = async (thread) => { sent.push(thread); };
  db((d) => { for (const k of [1, 2, 3]) { // three more agents of the same run
    d.exec(`INSERT INTO workflow_steps SELECT run_id, name || '${k}', kind, status, thread_id, turn_id || '${k}', NULL FROM workflow_steps WHERE turn_id = 'u-${id}'; INSERT INTO ${P}runs SELECT run_id || '${k}', status, provider_thread_id, payload_json FROM ${P}runs WHERE run_id = 'u-${id}';
      INSERT INTO ${P}turn_items SELECT run_id || '${k}', ordinal, type, status, payload_json FROM ${P}turn_items WHERE run_id = 'u-${id}'`);
    note(id, { type: "job", job: `j${k}`, label: `Part ${k}`, state: "working", step: `1-core add 0${k}` });
  } });
  const until = async (n) => { for (const end = Date.now() + 5000; asked.length < n && Date.now() < end;) await new Promise((r) => setTimeout(r, 5)); await new Promise((r) => setTimeout(r, 30)); assert.equal(asked.length, n); };
  await beat({ send, now, seen, critic: slow });
  await until(3);
  assert.deepEqual(sent, []);
  await beat({ send, now, seen, critic: slow });
  await until(4);
  const reading = [...seen.reading.values()];
  answer.forEach((ok) => ok({ output: { going: "unsure" } }));
  await Promise.all(reading);
  assert.equal(sent.length, 4); assert.equal(PULSES(id).length, 4);
});

test("a sentence that couldn't be sent is sent later without asking again; a loop needs no critic; switched off is off", { skip }, async () => {
  asked = [];
  const seen = fresh(), c = critic({ going: "nowhere", why: "w", say: "Read the log." });
  turn([edit(12), ...WAITING]);
  await look(0, seen, async () => { throw Object.assign(new Error("x"), { maybeSent: false }); }, c); await look(1, seen, undefined, c);
  assert.equal(asked.length, 1); assert.match(sent[0].text, /Read the log\./);
  const id = turn([...failing, edit(1)]);
  await look(0, undefined, undefined, c);
  assert.equal(asked.length, 1); assert.equal(PULSES(id)[0].judged, undefined);
  sent = [];
  note(turn(failing, { options: { pulse: false } }), { type: "said" });
  await look(0, undefined, undefined, c);
  assert.deepEqual(sent, []);
});

test("the critic's own thread, or any other outside a run's steps, is nobody the pulse looks at", { skip }, async () => {
  const id = turn([...failing, edit(1)]);
  db((d) => d.exec("DELETE FROM workflow_steps"));
  await look();
  assert.deepEqual(sent, []); assert.deepEqual(PULSES(id), []);
});

test("who reads is a cheap model on low reasoning that the user allows and that has quota left, or nobody", async () => {
  const caches = folder({}), before = process.env.MNM_T3_CACHES;
  const have = (usedPercent) => fs.writeFileSync(path.join(caches, "claude.json"), JSON.stringify({ instanceId: "claudeAgent", driver: "claudeAgent", enabled: true, status: "ready", auth: { status: "authenticated" },
    models: ["claude-opus-5-5", "claude-haiku-5-5"].map((slug) => ({ slug, capabilities: { optionDescriptors: [{ id: "effort", type: "select", options: ["low", "medium", "high"].map((id) => ({ id })) }] } })), usageLimits: { windows: [{ id: "five_hour", label: "5 hours", usedPercent, resetsAt: new Date(Date.now() + 3600000).toISOString() }] } }));
  process.env.MNM_T3_CACHES = caches;
  try {
    have(10);
    const m = await reader(DEFAULTS);
    assert.equal(m?.model, "claude-haiku-5-5"); assert.equal(m.effort, "low"); assert.equal(m.effortId, "effort");
    assert.equal(await reader({ ...DEFAULTS, off: ["*haiku*"] }), null, "never the big one instead");
    have(99);
    assert.equal(await reader(DEFAULTS), null);
  } finally { if (before === undefined) delete process.env.MNM_T3_CACHES; else process.env.MNM_T3_CACHES = before; }
});

test("a night in which the computer slept is no waiting", { skip }, async () => {
  const seen = { ...fresh(), at: NOW - 400 * MIN };
  turn([edit(405), ran("python bench.py", 401)], { start: 410 });
  await look(0, seen);
  assert.deepEqual(sent, []);
});

test("a database that is broken, old or missing stops nothing, and the watcher looks on", async () => {
  await look();
  fs.writeFileSync(file(), "this is no database, and it is long enough to be taken for one ".repeat(40));
  await look();
  fs.rmSync(file());
  await look();
  let looks = 0;
  const stop = watchRuns(async () => "[]", 5, async () => { looks++; throw new Error("x"); });
  for (const end = Date.now() + 5000; looks < 2 && Date.now() < end;) await new Promise((r) => setTimeout(r, 10));
  stop();
  assert.ok(looks >= 2); assert.deepEqual(sent, []);
});
