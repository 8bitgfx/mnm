// P6: The Explainer's brief in a build with showAndTell on contains the goals of the plan's parts
// and what the finished jobs said they did, and asks for name, changes, how and left.
// With showAndTell off it contains and asks none of that.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as B from "../../swarm/mnm/briefs.mjs";
import { install } from "../../swarm/test/fake-t3.mjs";
import { swarm, task, write } from "../../swarm/test/fake-swarm.mjs";
import { buildEvents, loadMnm, t } from "./_helper.mjs";

// Contract: "workOf(events) in explain.mjs (pure) returns { parts: [{ title, goal }], jobs: [{ label, ok, said }] }: the parts of the last plan event, and the last state of every job that is done or failed, at most 20, said being its text cut at 600 characters."
test("P6 workOf returns last plan parts and last done/failed state of at most 20 jobs with said cut at 600 chars", async () => {
  install({ agents: () => ({}) });
  const { workOf } = await loadMnm("explain.mjs");
  assert.equal(typeof workOf, "function", "explain.mjs must export workOf");
  const longText = "x".repeat(900);
  const jobs = [
    { at: t(1), type: "job", job: "j0", lane: "a", label: "Working only", state: "working", text: "still running" },
    { at: t(1), type: "job", job: "j1", lane: "a", label: "Retry job", state: "failed", text: "first try failed" },
    { at: t(2), type: "job", job: "j1", lane: "a", label: "Retry job", state: "done", text: longText },
    ...Array.from({ length: 24 }, (_, i) => ({
      at: t(3 + i), type: "job", job: `extra-${i}`, lane: "a", label: `Job ${i}`, state: i % 2 ? "done" : "failed", text: `did ${i}`,
    })),
  ];
  const events = [
    { at: t(0), type: "plan", summary: "old", lanes: [{ id: "old", title: "Old", goal: "Old goal", tasks: [] }] },
    ...buildEvents({
      lanes: [{ id: "a", title: "Part A", goal: "Deliver feature A", tasks: [] }],
      jobs,
    }),
  ];
  const w = workOf(events);
  assert.deepEqual(w.parts, [{ title: "Part A", goal: "Deliver feature A" }]);
  assert.ok(w.jobs.length <= 20, `expected <= 20 jobs, got ${w.jobs.length}`);
  assert.equal(w.jobs.some((j) => j.label === "Working only"), false, "working-only jobs must be excluded");
  const retried = w.jobs.find((j) => j.label === "Retry job");
  assert.ok(retried, "retried job should be present");
  assert.equal(retried.ok, true, "last state was done");
  assert.ok(retried.said.length <= 600, `said must be cut at 600 chars, got ${retried.said.length}`);
});

// Contract: "B.explain(goal, outcome, report = false) asks for them only when report is true."
test("P6 B.explain asks for name, changes, how, left only when report=true", () => {
  const withoutReport = B.explain("Add cache", { summary: "Done" }, false);
  const withReport = B.explain("Add cache", { summary: "Done" }, true);
  for (const field of ["name", "changes", "how", "left"]) {
    assert.match(withReport, new RegExp(`\\b${field}\\b`), `report=true brief must ask for ${field}`);
  }
  assert.doesNotMatch(withoutReport, /\bchanges\b/, "report=false brief must not ask for changes");
  assert.doesNotMatch(withoutReport, /^- name:/m, "report=false brief must not ask for name");
  assert.doesNotMatch(withoutReport, /^- how:/m, "report=false brief must not ask for how");
  assert.doesNotMatch(withoutReport, /^- left:/m, "report=false brief must not ask for left");
});

// P6: "The Explainer's brief in a build with showAndTell on contains the goals of the plan's parts and what the finished jobs said they did, and asks for name, changes, how and left. With showAndTell off it contains and asks none of that."
test("P6 build with showAndTell on vs off includes part goals and job summaries only when on", async () => {
  const partGoal = "UNIQUE_PART_GOAL_ZEBRA";
  const jobSaid = "UNIQUE_JOB_SUMMARY_GIRAFFE";
  const agents = {
    lead: () => ({
      summary: "Adds numbers.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"],
      lanes: [{ id: "core", title: "Core", goal: partGoal, manager: "", tasks: [task("add")] }],
    }),
    work: ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => a + b;\n");
      return { worktree: dir, summary: jobSaid };
    },
    explain: () => ({
      answer: "Done.", why: ["Tests passed."], sure: "Checked.",
      name: "Adder", changes: [{ before: "None", now: "Adder", why: "Math" }], how: "Built it.", left: [],
    }),
  };

  const on = await swarm(agents, { "Round?": "You decide" }, { config: { simple: true, showAndTell: true } });
  const briefOn = on.t3.seen.find((s) => s.name === "explain")?.brief ?? "";
  assert.match(briefOn, new RegExp(partGoal));
  assert.match(briefOn, new RegExp(jobSaid));
  for (const field of ["name", "changes", "how", "left"]) assert.match(briefOn, new RegExp(`\\b${field}\\b`));

  const off = await swarm(agents, { "Round?": "You decide" }, { config: { simple: true, showAndTell: false } });
  const briefOff = off.t3.seen.find((s) => s.name === "explain")?.brief ?? "";
  assert.doesNotMatch(briefOff, new RegExp(partGoal));
  assert.doesNotMatch(briefOff, new RegExp(jobSaid));
  assert.doesNotMatch(briefOff, /\bchanges\b/);
});
