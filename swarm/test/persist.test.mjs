// Runs that keep going: limits, restarts, and what happens to a run that T3 Code paused.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { AGAIN, cause, clock, decideRun, freeAgain, whyStopped } from "../mnm/run/persist.mjs";
import { DEFAULTS } from "../mnm/basics/config.mjs";
import { pause, paused, resetIn } from "../mnm/models/providers.mjs";
import { look } from "../mnm/contact/watch.mjs";
import { jsonLines, readText } from "../mnm/basics/files.mjs";
import { note, runFile } from "../mnm/run/runs.mjs";
import { provider, swarm, tmp } from "./fake-swarm.mjs";

const HOUR = 3600000, NOW = Date.parse("2026-12-15T12:00:00Z");
const home = () => process.env.MNM_HOME;
const threadError = (errors) => { fs.mkdirSync(home(), { recursive: true }); fs.writeFileSync(path.join(home(), "thread-errors.json"), JSON.stringify(errors)); };
const everyone = () => {
  provider("claude", ["claude-opus-5-5", "claude-sonnet-5-5"]);
  provider("google", ["gemini-4-neon"]);
  provider("open", ["deepseek-flash-free"]);
};
beforeEach(() => { fs.rmSync(path.join(home(), "paused.json"), { force: true }); threadError({}); everyone(); });
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("why an agent stopped: a limit, a restart or a sleeping computer, never somebody the user stopped", () => {
  const cut = "the agent's turn was cut short: failed", late = "the agent's turn was stopped: it was not done after 30 minutes";
  assert.equal(cause({ reason: cut, error: "Claude usage limit reached" }), "limit");
  assert.equal(cause({ reason: cut, error: "The model crashed" }), "");
  assert.equal(cause({ reason: "the agent's turn was stopped: cancelled" }), "cut");
  assert.equal(cause({ reason: "the agent's turn was stopped: interrupted", error: "usage limit reached" }), "");
  assert.equal(cause({ reason: late, took: 31 * 60000, allowed: 30 * 60000 }), ""); // it was just slow
  assert.equal(cause({ reason: late, took: 5 * HOUR, allowed: 30 * 60000 }), "cut");
  assert.equal(cause({ reason: late, left: 0, took: 31 * 60000, allowed: 30 * 60000 }), "limit"); // it sat out its limit
});

test("how long a turn took counts from its start, not from a message the pulse sent it meanwhile", async () => {
  const ago = (h, e) => JSON.stringify({ at: new Date(Date.now() - h * HOUR).toISOString(), step: "s", ...e });
  fs.mkdirSync(path.join(home(), "runs"), { recursive: true });
  fs.writeFileSync(path.join(home(), "runs", "slept.jsonl"), [ago(5, { type: "thinking" }), ago(0.1, { type: "pulse" })].join("\n") + "\n");
  const x = await whyStopped({ run: "slept", step: "s", turn: { reason: "the agent's turn was stopped: it was not done after 30 minutes" }, model: "google:gemini-4-neon", allowed: 30 * 60000 }, async () => "{}");
  assert.equal(x.why, "cut");
});

test("a provider's pause lasts until its limit really ends, when anybody knows", () => {
  const ends = Date.now() + 5 * HOUR;
  provider("claude", ["claude-opus-5-5"], { usageLimits: { windows: [{ id: "five_hour", label: "5 hours", usedPercent: 100, resetsAt: new Date(ends).toISOString() }] } });
  pause("claude:claude-opus-5-5"); pause("google:gemini-4-neon"); pause("open:x", { reason: "429 too many requests" });
  const p = paused();
  assert.equal(p.claude, ends);
  assert.ok(Math.abs(p.google - Date.now() - HOUR) < 5000); assert.ok(Math.abs(p.open - Date.now() - HOUR / 4) < 5000);
  assert.equal(resetIn(`usage limit reached|${Math.floor(NOW / 1000) + 7200}`, NOW), NOW + 2 * HOUR);
  assert.equal(resetIn("usage limit reached at line 1234567890", NOW), null);
});

test("who is free first, and no waiting for an AI that this run may not use", () => {
  const m = (instanceId, model, o) => ({ id: `${instanceId}:${model}`, instanceId, provider: instanceId.toUpperCase(), model, efforts: [], family: instanceId, ...o });
  const models = [m("claude", "claude-opus-5-5", { until: NOW + 3 * HOUR }), m("google", "gemini-4-neon", { quota: { left: 1, resetsAt: NOW + HOUR } })];
  const ask = (config = {}, only = models, role = "council") => freeAgain({ role, config: { ...DEFAULTS, ...config }, models: only }, NOW);
  assert.deepEqual(ask(), { provider: "GOOGLE", until: NOW + HOUR });
  assert.deepEqual(ask({}, models, "reviewer"), { provider: "GOOGLE", until: NOW + HOUR }, "reviewers wait like the council");
  assert.deepEqual(ask({ providers: { google: false } }), { provider: "CLAUDE", until: NOW + 3 * HOUR });
  assert.equal(ask({ off: ["*"] }), null);
  assert.deepEqual(ask({}, [m("google", "gemini-4-neon", { quota: { left: 1 } })]), { provider: "GOOGLE", until: null });
});

test("a paused run: T3 tries first, then we do, with growing waits and a limited number of times", () => {
  const row = { status: "paused", detail: "Step broke", updatedAt: new Date(NOW).toISOString(), resumesAt: null }, start = { type: "start" };
  const at = (now, o = {}) => decideRun({ row: { ...row, ...o.row }, events: [start, ...(o.events ?? [])], reset: o.reset ?? null }, now);
  for (const status of ["cancelled", "stopped", "completed", "running", "waiting"]) assert.equal(at(NOW + 99 * HOUR, { row: { status } }).act, "leave", status);
  assert.equal(at(NOW + 99 * HOUR, { events: [{ type: "end" }] }).act, "leave");
  assert.equal(at(NOW, { row: { resumesAt: new Date(NOW + 60000).toISOString() } }).until, NOW + 60000);

  const again = (n) => Array(n).fill({ type: "resumed" });
  for (const [n, ms] of AGAIN.entries()) {
    assert.equal(at(NOW + ms - 1000, { events: again(n) }).act, "wait"); assert.equal(at(NOW + ms, { events: again(n) }).act, "resume");
  }
  assert.match(at(NOW + 99 * HOUR, { events: again(3) }).plain, /3 times.*Step broke/);
  assert.equal(at(NOW + 99 * HOUR, { events: [...again(3), { type: "said" }] }).act, "resume"); // it got somewhere, so it counts anew

  const limit = { row: { detail: "Claude usage limit reached" }, reset: NOW + 2 * HOUR };
  assert.equal(at(NOW + HOUR, limit).act, "wait"); assert.ok(at(NOW + HOUR, limit).plain.includes(clock(NOW + 2 * HOUR + 60000, NOW)));
  assert.equal(at(NOW + 2 * HOUR + 60000, { ...limit, reset: null }).act, "resume");
});

/** Fails the first `times` turns of this step the way T3 reports it. */
const failing = (reason, then, times = 1) => { let n = 0; return (c) => { if (n++ < times) throw new Error(reason); return then(c); }; };
const plan = { summary: "Adds numbers.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"],
  lanes: [{ id: "core", title: "Core", goal: "add", tasks: [{ id: "add", title: "add", instructions: "write add", files: ["src/add.js"], needs: [], difficulty: "easy", model: "" }] }] };

test("at a limit another AI takes over with everything the first one knew, and the run still finishes", async () => {
  threadError({ lead: "Claude usage limit reached" });
  const { out, t3, events } = await swarm({ lead: failing("the agent's turn was cut short: failed", () => plan) }, {}, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  const first = t3.seen.find((s) => s.name === "lead"), next = t3.seen.find((s) => s.name === "lead go on 1");
  assert.notEqual(next.model.instanceId, first.model.instanceId); assert.equal(next.brief, first.brief);
  assert.ok(events.some((e) => /reached its limit, so .* takes over/.test(e.plain)));
  assert.equal(events.find((e) => e.type === "said" && e.who === "Lead").model, `${next.model.instanceId}:${next.model.model}`);
});

test("a limit in Claude's own words is a limit: another takes over, and the pause lasts as long as it says", async () => {
  threadError({ lead: "You've hit your weekly limit \u00b7 resets 6am (Europe/Paris)" });
  const { out, events } = await swarm({ lead: failing("the agent's turn was cut short: failed", () => plan) });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(events.some((e) => /reached its limit, so .* takes over/.test(e.plain)));
  assert.equal(new Date(Math.max(...Object.values(paused()))).toLocaleTimeString("en-GB", { timeZone: "Europe/Paris" }), "06:00:00");
});

test("too many requests at once is over sooner than a used up plan", async () => {
  threadError({ lead: "429 Too Many Requests" });
  const { out } = await swarm({ lead: failing("the agent's turn was cut short: failed", () => plan) });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(Object.keys(paused()).length);
  assert.ok(Math.max(...Object.values(paused())) - Date.now() <= HOUR / 4, "a quarter of an hour, not a whole one");
});

test("with nobody left it waits for the limit to end, and then goes on in the same thread", async () => {
  const ends = Date.now() + 3 * HOUR;
  for (const p of ["google", "open"]) fs.rmSync(path.join(process.env.MNM_T3_CACHES, `${p}.json`));
  threadError({ lead: "Claude usage limit reached" });
  const full = () => provider("claude", ["claude-opus-5-5"], { usageLimits: { windows: [{ id: "five_hour", label: "5 hours", usedPercent: 100, resetsAt: new Date(ends).toISOString() }] } });
  const onSleep = () => { everyone(); fs.rmSync(path.join(home(), "paused.json"), { force: true }); };
  let tried = 0;
  const { out, t3, events } = await swarm({ lead: () => { if (!tried++) { full(); throw new Error("the agent's turn was cut short: failed"); } return plan; } }, {},
    { replay: true, onSleep, config: { ask: false, only: ["claude-opus-5-5"] } });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(t3.slept.length >= 1);
  const waits = events.filter((e) => e.type === "wait");
  assert.match(waits[0].plain, /Waiting for claude's limit, continues at \d\d:\d\d/); assert.equal(waits.at(-1).state, "over");
  assert.equal(t3.seen.find((s) => s.name === "lead go on 1").thread, "lead");
});

test("a job doesn't wait days for a manager's model while a worker may do it now", async () => {
  // Claude and Google are down to 10% of their week: under what a manager needs (20), over what a worker needs (5).
  const week = (used) => ({ usageLimits: { windows: [{ id: "seven_day", label: "Weekly", usedPercent: used, resetsAt: new Date(Date.now() + 96 * HOUR).toISOString(), windowDurationMins: 10080 }] } });
  const all = (used) => { provider("claude", ["claude-opus-5-5", "claude-sonnet-5-5"], week(used)); provider("google", ["gemini-4-neon"], week(used)); };
  const medium = { ...plan, lanes: [{ ...plan.lanes[0], tasks: [{ ...plan.lanes[0].tasks[0], difficulty: "medium" }] }] };
  const { out, t3 } = await swarm({ lead: () => { all(90); return medium; } }, {}, { onSleep: () => all(0), config: { ask: false, council: { debate: false }, wildcard: false, harshTests: false } });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(t3.slept.filter((s) => / 1-core /.test(s.name)).map((s) => s.name), []);
});

test("cut off by a restart, a worker goes on in its own thread; stopped by the user, it does not", async () => {
  const cut = await swarm({ "1-core add 0": failing("the agent's turn was stopped: cancelled") });
  assert.equal(cut.out.ok, true, JSON.stringify(cut.out));
  const on = cut.t3.seen.find((s) => s.name === "1-core add 0 go on 1");
  assert.equal(on.thread, "1-core add 0"); assert.match(on.brief, /You were cut off/);

  const { names } = await swarm({ "1-core add 0": failing("the agent's turn was stopped: interrupted") });
  assert.ok(!names.some((n) => /go on/.test(n)), names.join());
});

test("the server never resumes a paused improvement job from a previous installation", async () => {
  const { set } = await import("../mnm/improve/improve.mjs");
  const row = { runId: "old", workflow: "mnm-swarm", status: "paused", updatedAt: new Date(NOW).toISOString() };
  note("old", { type: "start", runId: row.runId });
  set("problem", { state: "fixing", fix: { run: "old", id: row.runId } });
  const calls = [];
  await look(async (args) => { calls.push(args[1]); return JSON.stringify([row]); }, NOW + HOUR);
  assert.ok(!calls.includes("resume"));
});

test("the server sets a paused run going again, says when, gives up honestly, and never touches one the user stopped", async () => {
  const log = (id) => jsonLines(readText(runFile(id))), asked = [];
  const row = (runId, o) => ({ runId, workflow: "mnm-swarm", status: "paused", detail: "Step broke", updatedAt: new Date(NOW).toISOString(), resumesAt: null, ...o });
  let rows = [row("aaa"), row("bbb"), row("ccc", { workflow: "other" }), row("ddd", { status: "cancelled" })];
  for (const id of ["aaa", "bbb", "ccc", "ddd"]) note(id, { type: "start", goal: "g", runId: id });
  note("bbb", { type: "end", ok: false }); // the user stopped it
  const t3 = async (a) => { asked.push(a); return JSON.stringify(a[1] === "list" ? rows : {}); };
  const resumed = () => asked.filter((a) => a[1] === "resume").map((a) => a[2]);

  await look(t3, NOW + 60000); await look(t3, NOW + 120000);
  assert.deepEqual(resumed(), []);
  assert.deepEqual(log("aaa").filter((e) => e.type === "wait").map((e) => e.plain), [`Something went wrong, continues at ${clock(NOW + AGAIN[0], NOW)}.`]); // said once
  let now = NOW;
  for (const ms of AGAIN) { now += ms; rows = [row("aaa", { updatedAt: new Date(now - ms).toISOString() })]; await look(t3, now); }
  assert.deepEqual(resumed(), ["aaa", "aaa", "aaa"]);
  for (let i = 0; i < 3; i++) await look(t3, now + 99 * HOUR);
  assert.equal(resumed().length, 3);
  assert.deepEqual(log("aaa").filter((e) => e.state === "gave up").map((e) => /Step broke/.test(e.plain)), [true]);
  for (const id of ["bbb", "ccc", "ddd"]) assert.ok(!log(id).some((e) => ["wait", "resumed"].includes(e.type)), id);
});

test("the agent's chat hears of a stall once, and only when the run still stands still a while later", async () => {
  const { STILL } = await import("../mnm/contact/watch.mjs");
  const sent = [], row = (detail) => ({ runId: "eee", workflow: "mnm-swarm", status: "paused", detail, updatedAt: new Date(NOW).toISOString(), resumesAt: null, retired: true });
  let rows = [row("first")];
  note("eee", { type: "start", goal: "g", runId: "eee", wake: "chat-1" });
  const t3 = async (a) => { if (a[0] === "thread") sent.push(a.at(-1)); return JSON.stringify(a[1] === "list" ? rows : {}); };
  await look(t3, NOW); await look(t3, NOW + 60000);
  assert.deepEqual(sent, [], "the panel shows it at once; the chat waits whether it goes on");
  rows = [row("second")]; // T3 Code words it otherwise each time it is asked
  for (const ms of [STILL, STILL + 60000, 3 * STILL]) await look(t3, NOW + ms);
  assert.equal(sent.length, 1); assert.match(sent[0], /run eee stands still/);

  note("fff", { type: "start", goal: "g", runId: "fff", wake: "chat-2" });
  rows = [{ ...row("x"), runId: "fff" }];
  await look(t3, NOW);
  note("fff", { type: "end", ok: false, outcome: "cancelled" }); // the user stopped it meanwhile: only the end is news
  await look(t3, NOW + 2 * STILL);
  assert.equal(sent.length, 1);
});

test("a line that a crash cut off does not take the next event with it", async () => {
  const { board, note, runFile } = await import("../mnm/run/runs.mjs");
  note("torn", { type: "start" });
  fs.appendFileSync(runFile("torn"), '{"type":"deba'); // the computer went off mid-write
  note("torn", { type: "debate", lanes: ["a"], from: "User", text: "Stop using X." });
  assert.deepEqual(board("torn"), ["User: Stop using X."]);
});

test("a hard job waits for a manager's model whose limit is over soon, and isn't handed to a weaker one", async () => {
  const hard = { ...plan, lanes: [{ ...plan.lanes[0], tasks: [{ ...plan.lanes[0].tasks[0], difficulty: "hard" }] }] };
  for (const [minutes, waits] of [[10, true], [600, false]]) {
    const until = Date.now() + minutes * 60000, over = () => fs.writeFileSync(path.join(home(), "paused.json"), "{}");
    const lead = () => { for (const id of ["claude:claude-opus-5-5", "google:gemini-4-neon"]) pause(id, { until, reason: "usage limit reached" }); return hard; };
    const { out, t3, events } = await swarm({ lead }, {}, { replay: true, onSleep: over, config: { ask: false, council: { debate: false }, wildcard: false, harshTests: false } });
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.equal(t3.slept.some((s) => / 1-core /.test(s.name)), waits, `${minutes} minutes`);
    assert.equal(/deepseek/.test(events.find((e) => e.type === "job" && e.model && e.job.startsWith("1-core")).model), !waits, `${minutes} minutes`);
    over();
  }
});
