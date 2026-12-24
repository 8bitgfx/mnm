// A run fits whoever started it and its project, from what earlier runs showed. The user's settings win, and no check is ever left out.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { DEFAULTS } from "../mnm/basics/config.mjs";
import { fit } from "../mnm/run/fit.mjs";
import { untune } from "../mnm/run/tune.mjs";
import { sized, swarm, task } from "./fake-swarm.mjs";
import { folder } from "./helpers.mjs";

process.env.MNM_HOME = folder({});
const runs = path.join(process.env.MNM_HOME, "runs"), root = folder({}), at = "2026-01-01T00:00:00Z";
beforeEach(() => { delete process.env.MNM_FIT; fs.rmSync(runs, { recursive: true, force: true }); fs.rmSync(path.join(process.env.MNM_HOME, "swarm.json"), { force: true }); });
const log = (name, start, events) => { fs.mkdirSync(runs, { recursive: true }); fs.writeFileSync(path.join(runs, `${name}.jsonl`), [{ type: "start", at, project: root, ...start }, ...events].map((e) => JSON.stringify({ at, ...e })).join("\n")); };
const question = (id, unanswered) => [{ type: "question", id, state: "open" }, { type: "question", id, state: "answered", ...(unanswered && { unanswered }) }];
const job = (id, difficulty, ...tries) => tries.map(([model, state, more]) => ({ type: "job", job: id, difficulty, model, state, ...more }));
const knobs = (o) => fit(DEFAULTS, { root, ...o }).changes.map((c) => c.knob);

test("nobody waits for an agent's user who never answers, while the user's own runs still ask", () => {
  log("a", { from: "agent" }, ["1", "2", "3"].flatMap((id) => question(id, true)));
  log("u", { from: "user" }, ["1", "2", "3"].flatMap((id) => question(id)));
  assert.equal(fit(DEFAULTS, { root, from: "agent" }).config.away, true);
  assert.deepEqual(knobs({ from: "user" }), []);
  assert.deepEqual(knobs({ from: "agent", options: { away: false } }), [], "what the run was started with wins");
  fs.writeFileSync(path.join(process.env.MNM_HOME, "swarm.json"), '{"askTimeout":"1 hour"}');
  assert.deepEqual(knobs({ from: "agent" }), [], "so do the user's settings");
});

test("steps that never change anything are left out, checks never are", () => {
  for (let i = 0; i < 5; i++) log(`r${i}`, { from: "user" }, [{ type: "said", who: "Wildcard" }, { type: "debate", from: "Lead", to: "Wildcard", stance: "dispute" }, { type: "debate", from: "Lead", to: "Questioner", push: true, stance: "dispute" }]);
  const { config, changes } = fit(DEFAULTS, { root, from: "user" });
  assert.deepEqual([config.wildcard, config.pushes, changes.length], [false, [], 2]);
  assert.deepEqual([config.review, config.harshTests, config.council, config.roles], [true, true, DEFAULTS.council, DEFAULTS.roles]);
  untune(root); assert.deepEqual(knobs({ from: "user" }), [], "after a reset the old runs don't count");
});

test("jobs that mostly needed a stronger model start with it, and running out of time is no reason", () => {
  const weak = [["small", "failed"], ["big", "done"]], late = [["small", "failed", { late: true }]], old = [["small", "failed", { seconds: 2716 }]], other = folder({}), here = folder({});
  log("t", { project: other }, [...Array(6).keys()].flatMap((i) => job(`l${i}`, "easy", i % 2 ? late[0] : old[0])));
  assert.deepEqual(knobs({ root: other }), []);
  // As a run writes it: whoever started and ran out of time stands in the log too, and another model finished the job.
  const taken = folder({});
  log("w", { project: taken }, [...Array(6).keys()].flatMap((i) => job(`w${i}`, "easy", ["small", "working"], late[0], ["big", "working"], ["big", "done"])));
  assert.deepEqual(knobs({ root: taken }), []);
  log("j", { project: here }, [...Array(6).keys()].flatMap((i) => job(`j${i}`, "easy", ...(i < 3 ? weak : [["small", "done"]]))));
  assert.deepEqual(fit(DEFAULTS, { root: here }).levels, { easy: "medium" });
  assert.deepEqual(fit(DEFAULTS, { root: folder({}) }).levels, { easy: "medium" }, "a new project learns from the others");
});

test("a run says who started it, tells the Lead, and starts the job higher", async () => {
  log("j", {}, [...Array(6).keys()].flatMap((i) => job(`j${i}`, "easy", ["small", "failed"], ["big", "done"])));
  const lead = () => ({ summary: "Adds.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes: [{ id: "core", title: "Core", goal: "add", tasks: [task("add")] }] });
  const { out, events, t3 } = await swarm({ ...sized("small"), lead }, {}, { payload: { from: "agent" }, replay: true, fit: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(events.find((e) => e.type === "start").from, "agent");
  assert.equal(events.find((e) => e.type === "tuned").knob, "easy jobs");
  assert.equal(events.find((e) => e.type === "job" && e.job === "1-core add").difficulty, "medium");
  assert.match(t3.seen.find((s) => s.name.startsWith("lead")).brief, /An AI agent that works with the user/);
});
