// MnM rethinks itself: when, from which numbers, and what such a change may never touch.
import assert from "node:assert/strict";
import { test } from "node:test";
import { trouble } from "../mnm/briefs.mjs";
import { due, ended, FREE, measure } from "../mnm/evolve.mjs";
import { withHome } from "./helpers.mjs";

const at = (min) => new Date(Date.UTC(2026, 0, 1, 0, min)).toISOString(), DAY = 86400000;

test("a run becomes numbers that say nothing about the project", () => {
  const job = (state, min, name = "Secret shop login") => ({ at: at(min), type: "job", job: name, label: name, state });
  const m = measure([
    { at: at(0), type: "start", mode: "build", project: "/p/secret-shop", goal: "Secret shop", version: "abc1234" }, { at: at(0), type: "phase", phase: "plan", size: "normal" },
    { at: at(0), type: "thinking", who: "Scout" }, { at: at(4), type: "said", who: "Scout", strayed: 2 },
    { at: at(5), type: "debate", from: "Scout", to: "Lead", stance: "dispute" }, { at: at(5), type: "debate", from: "Scout", to: "Lead", stance: "agree" },
    { at: at(6), type: "debate", from: "Lead", to: "Scout", stance: "agree" },
    job("working", 7), job("retrying", 8), job("done", 9), job("done", 9, "Second secret"),
    { at: at(10), type: "gate", name: "build", ok: false }, { at: at(12), type: "gate", name: "build1", ok: true }, { at: at(20), type: "end", ok: true },
  ], { agents: [{ who: "Secret shop login", usd: 2 }, { who: "Scout", usd: 1 }], total: { usd: 3 } });
  assert.deepEqual(m.roles.Scout, { turns: 1, minutes: 4, usd: 1, raised: 1, taken: 1, strayed: 1 });
  assert.equal(m.roles.Worker.usd, 2);
  assert.deepEqual([m.minutes, m.held, m.usd, m.jobs, m.atOnce, m.lost, m.gates, m.gatesFailed], [20, true, 3, 2, 1, 0, 2, 1]);
  assert.doesNotMatch(JSON.stringify(m), /secret/i);
  assert.equal(measure([{ type: "start" }]), null, "it goes on");
});

test("a better model gets to rethink MnM right away, the same one once a week and only with new runs", () => {
  const now = Date.parse(at(0)) + 30 * DAY, day = (n) => new Date(now - n * DAY).toISOString(), runs = [1, 2, 3].map((n) => ({ id: `r${n}`, at: day(n) }));
  const ask = (past, mind = "a:big-1", r = runs) => due({ past, mind, runs: r, now });
  assert.match(ask([]), /never looked/);
  assert.equal(ask([], "a:big-1", runs.slice(1)), "", "nothing to learn from yet");
  assert.equal(ask([], null), "");
  assert.equal(ask([{ mind: "a:big-1", at: day(5) }]), "", "not twice a week");
  assert.match(ask([{ mind: "a:big-1", at: day(8) }]), /3 new runs/);
  assert.equal(ask([{ mind: "a:big-1", at: day(2) }]), "");
  assert.match(ask([{ mind: "a:big-1", at: day(2) }], "a:big-2"), /never looked/);
  assert.equal(ask([{ mind: "a:big-1", at: day(0.5) }], "a:big-2"), "", "at most one a day");
});

test("every agent hears that MnM itself is open to question, and that checks still count in this run", () => {
  assert.ok(trouble("kit", "r").includes(FREE));
  assert.match(trouble("kit", "r"), /--wish[^]*skip no check/);
});

test("MnM's work on itself is not a run to learn from, wherever its folder is", () => {
  const run = (project) => `${JSON.stringify({ type: "start", project })}\n${JSON.stringify({ type: "end", at: "2026-01-01" })}\n`;
  return withHome({ "runs/theirs.jsonl": run("C:/work/improve/mnm") }, async () => {
    const { home } = await import("../mnm/config.mjs"), fs = await import("node:fs"), path = await import("node:path");
    fs.writeFileSync(path.join(home(), "runs/own.jsonl"), run(path.join(home(), "improve", "r1", "mnm")));
    assert.deepEqual(ended().map((r) => r.id), ["theirs"]);
  });
});
