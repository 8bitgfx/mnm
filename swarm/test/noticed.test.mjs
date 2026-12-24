// What a run's log shows to be wrong with MnM: noted by code, once for each run, with what it cost.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { report, view } from "../app/improve.mjs";
import { all, note, set } from "../mnm/improve/improve.mjs";
import { noticed, tell } from "../mnm/improve/noticed.mjs";
import { withHome } from "./helpers.mjs";

const at = (minutes) => new Date(Date.parse("2026-12-24T08:00:00Z") + minutes * 60000).toISOString();
const START = { type: "start", at: at(0), goal: "secret goal" };
const job = (name, state, minutes, seconds, more = {}) => ({ type: "job", job: name, label: "Fjord pricing", state, seconds, at: at(minutes), ...more });
const run = (...events) => [START, ...events, { type: "end", ok: false, at: at(300) }];
const keys = (events) => noticed(events).map((n) => n.key);

test("work that was thrown away is noted with what it cost, and nothing of the project is in it", () => {
  const [n, ...rest] = noticed(run(job("fix review", "failed", 40, 2325), job("fix review", "failed", 110, 4040)));
  assert.deepEqual([n.key, n.minutes, rest], ["lost a repair of what the review found", 106, []]);
  assert.doesNotMatch(JSON.stringify(n), /fjord|secret/i);
  assert.deepEqual(keys(run(job("fix review", "failed", 40, 2325), job("fix review", "done", 110, 4040))), [], "a later try made it");
  assert.deepEqual(keys(run(job("try 1.1", "failed", 40, 4000))), [], "an attempt at a score that lost is no loss");
  assert.deepEqual(keys(run(job("1-core add", "failed", 5, 200))), [], "a short one is normal life");
});

test("what costs a run its time or goes against a role is found, and a good run has nothing", () => {
  const gate = (minutes, ok) => ({ type: "gate", name: "build", ok, at: at(minutes) }), said = (who, minutes, more) => ({ type: "said", who, at: at(minutes), ok: true, text: "", ...more });
  assert.deepEqual(keys(run(gate(10, false), gate(30, false), gate(50, false), gate(70, true))), ["repairs in circles"]);
  assert.deepEqual(keys(run(gate(10, false), gate(60, true))), []);
  const [tests] = noticed(run(said("Checker", 40, { text: "These files quote no words of the goal, the contract" }), said("Checker", 51)));
  assert.deepEqual([tests.key, tests.minutes], ["tests without a promise", 11]);
  assert.deepEqual(keys(run({ type: "phase", phase: "build", at: at(0) }, { type: "phase", phase: "review", at: at(80) }, { type: "phase", phase: "done", at: at(290) })), ["review longer than building"]);
  assert.deepEqual(keys(run(said("Judge", 5, { ok: false, text: "it was not done after 30m" }), said("Lead", 6, { strayed: 2 }), said("Checker", 7, { ok: false, text: "You've hit your weekly limit" }))), ["silent Judge", "strayed Lead"]);
  assert.deepEqual(noticed([START]), [], "still going on");
  assert.deepEqual(noticed([START, { type: "end", ok: false, outcome: "cancelled", at: at(9) }]), [], "the user stopped it");
  assert.deepEqual(noticed([START, { type: "end", ok: false, outcome: "failed", at: at(9) }]).map((n) => [n.key, n.minutes]), [["run broke off", 9]]);
});

test("each run counts once, the cost adds up, the dearest comes first, and what the user removed stays away", () => withHome({}, async () => {
  const save = (id, events) => { fs.mkdirSync(path.join(process.env.MNM_HOME, "runs"), { recursive: true }); fs.writeFileSync(path.join(process.env.MNM_HOME, "runs", `${id}.jsonl`), events.map((e) => JSON.stringify(e) + "\n").join("")); };
  const lost = run(job("fix review", "failed", 40, 3600));
  save("a", lost); save("b", lost);
  await note({ kind: "problem", text: "The panel flickers while a job is running and I scroll", by: "agent" });
  await tell("a"); await tell("a"); await tell("b");
  const i = all().find((x) => x.key);
  assert.deepEqual([i.by, i.seen, i.minutes, i.odd], ["code", 2, 120, 0], "and it could be sent as it is");
  assert.equal(view().items[0].id, i.id);
  assert.match(report(i).body, /MnM's own code measured it[^]*cost 120 minutes so far/);
  set(i.id, { state: "dropped" });
  save("c", lost); await tell("c");
  assert.equal(all().find((x) => x.key).state, "dropped");
}));
