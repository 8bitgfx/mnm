import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { asText } from "./src/Answer";
import { cast, headline, progress } from "./src/cast";
import { jobCounts, openQuestions, reduceEvents } from "./src/reducer";
// @ts-expect-error plain JavaScript, without types
import { LEVELS as SWARM_LEVELS } from "../mnm/config.mjs";
import { change, changesLabel, LEVELS, switchModel, toggleModel } from "./src/options";
import { NEW_JOB, resolveRunId } from "./src/store";
import type { SwarmEvent } from "./src/types";

const t = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();

const events: SwarmEvent[] = [
  { at: t(0), type: "start", goal: "Add login", project: "/p", branch: "mnm/login", runId: "r1" },
  { at: t(1), type: "phase", phase: "plan" },
  { at: t(2), type: "debate", from: "Lead", to: "Reviewer", stance: "dispute", about: "Scope", text: "too big" },
  { at: t(3), type: "debate", from: "Reviewer", to: "Lead", stance: "agree", about: "Scope", text: "ok" },
  { at: t(4), type: "question", id: "q1", wait: "ask-1", title: "Use SQLite?", choices: ["Yes", "No"], state: "open" },
  {
    at: t(5),
    type: "plan",
    summary: "Two parts",
    lanes: [
      { id: "api", title: "API", tasks: [{ id: "t1" }, { id: "t2" }] },
      { id: "ui", title: "UI" },
    ],
  },
  { at: t(6), type: "job", job: "j1", lane: "api", label: "Routes", model: "m1", state: "working" },
  { at: t(7), type: "job", job: "j1", lane: "api", state: "done", seconds: 12 },
  { at: t(8), type: "job", job: "j2", lane: "ui", label: "Form", state: "failed" },
  { at: t(9), type: "gate", name: "tests", ok: false },
  { at: t(10), type: "gate", name: "tests", ok: true },
  { at: t(11), type: "question", id: "q1", state: "answered", choice: "Yes" },
  { at: t(12), type: "end", ok: true, branch: "mnm/login", summary: "Done" },
];

describe("reduceEvents", () => {
  const s = reduceEvents(events);

  it("merges a job's events and keeps earlier fields", () => {
    const j1 = s.jobs.find((j) => j.id === "j1");
    assert.equal(s.jobs.length, 2);
    assert.deepEqual([j1?.label, j1?.model, j1?.status, j1?.seconds], ["Routes", "m1", "done", 12]);
  });

  it("counts jobs against planned tasks", () => {
    const c = jobCounts(s);
    assert.deepEqual([c.total, c.done, c.failed], [2, 1, 1]);
    assert.equal(jobCounts(reduceEvents(events.slice(0, 6))).total, 2);
  });

  it("closes a question when it is answered, and keeps its choices", () => {
    assert.equal(openQuestions(reduceEvents(events.slice(0, 5))).length, 1);
    assert.equal(openQuestions(s).length, 0);
    assert.equal(s.questions[0]?.choice, "Yes");
    assert.deepEqual(s.questions[0]?.choices.map((c) => c.value), ["Yes", "No"]);
  });

  it("keeps the latest result of a gate and ends the run", () => {
    assert.deepEqual(s.gates.map((g) => [g.name, g.ok]), [["tests", true]]);
    assert.deepEqual([s.endedAt, s.ok, s.phase, s.branch], [t(12), true, "done", "mnm/login"]);
  });

  it("ignores unknown event types", () => {
    const odd = { at: t(1), type: "novel", x: 1 } as unknown as SwarmEvent;
    assert.deepEqual(reduceEvents([odd]).jobs, []);
  });
});

describe("the stage and settings", () => {
  it("shows who is working, and planned jobs that have not started", () => {
    const orbs = cast(
      reduceEvents([...events.slice(0, 7), { at: t(7), type: "phase", phase: "build" }, { at: t(8), type: "thinking", who: "API manager", model: "m2" }]),
      null,
    );
    assert.deepEqual(orbs.map((o) => o.state), ["working", "working", "ghost", "ghost"]);
  });

  it("switches one model off without dropping patterns for other models", () => {
    const models = ["claude-opus-5", "claude-opus-6", "gemini-4"];
    assert.deepEqual(toggleModel(["claude-*", "gpt-*"], models, "claude-opus-5"), ["claude-opus-6", "gpt-*"]);
    assert.deepEqual(toggleModel(["claude-*"], models, "gemini-4"), ["claude-*", "gemini-4"]);
  });
});

describe("switching single models off", () => {
  it("touches only that model, even when a pattern covered it", () => {
    const ids = ["a:x-1", "a:x-2", "b:x-1"];
    assert.deepEqual(switchModel([], ids, "a:x-1", false), ["a:x-1"]);
    assert.deepEqual(switchModel(["a:x-1"], ids, "a:x-1", true), []);
    assert.deepEqual(switchModel(["x-*"], ids, "a:x-1", true), ["a:x-2", "b:x-1"]);
  });
});

describe("reasoning levels", () => {
  it("mean the same in the panel as in the swarm", () => {
    const { auto, ...levels } = Object.fromEntries(LEVELS.map((l) => [l.name.toLowerCase(), l.effort]));
    assert.equal(auto?.council, "auto");
    assert.deepEqual(levels, SWARM_LEVELS);
  });
});

describe("settings for the next run", () => {
  it("drops what was put back and says what is different", () => {
    assert.deepEqual(change({ size: "small", review: false }, { review: undefined }), { size: "small" });
    assert.equal(changesLabel({}), "Usual settings");
    assert.equal(changesLabel({ only: ["a", "b"], size: "large", review: false, council: { debate: false } }), "2 models, Large, 2 off");
  });
});

describe("which run is on screen", () => {
  it("is the chosen one, else the newest, and none for a new job", () => {
    const runs = [{ id: "new-one" }, { id: "old-one" }];
    assert.equal(resolveRunId(null, runs), "new-one");
    assert.equal(resolveRunId("old-one", runs), "old-one");
    assert.equal(resolveRunId("gone", runs), "new-one");
    assert.equal(resolveRunId(NEW_JOB, runs), null);
  });
});

describe("plan mode", () => {
  const answer = {
    decision: "Use SQLite", why: "One file", claims: [{ text: "It is fast enough", state: "checked" as const, how: "Timed it" }],
    rejected: [], unsure: ["Ten users at once"], next: ["Add it"],
  };
  const asked: SwarmEvent[] = [
    { at: t(0), type: "start", mode: "plan", goal: "Which database?", project: "/p", runId: "r2" },
    { at: t(1), type: "phase", phase: "plan" },
    { at: t(2), type: "said", who: "Lead", role: "council", model: "m1", ok: true, plain: "SQLite." },
    { at: t(3), type: "steer", from: "Main agent", to: "Lead", text: "No servers." },
    { at: t(4), type: "reply", who: "Lead", model: "m1", text: "SQLite needs none." },
  ];

  it("has no build step, and says what was decided", () => {
    assert.equal(progress(reduceEvents(asked)).build, null);
    const done = reduceEvents([...asked, { at: t(5), type: "end", ok: true, branch: "", summary: "Decided", unproven: ["Ten users at once"], answer }]);
    assert.deepEqual(headline(done, false), { title: "Decided", sub: "Not all of it could be shown." });
    assert.match(asText(answer), /^Use SQLite[^]*held when tested: Timed it[^]*Not shown:\n- Ten users/);
  });

  it("keeps what was said to an AI and what it answered", () => {
    const run = reduceEvents(asked);
    assert.deepEqual(run.talk.map((x) => [x.who, x.from, x.mine]), [["Lead", "Main agent", true], ["Lead", "Lead", false]]);
    assert.equal(cast(run, null).find((o) => o.name === "Lead")?.to, "Lead");
  });

  it("does not count the kind of job as a changed setting", () => {
    assert.equal(changesLabel({ mode: "build" }), changesLabel({}));
  });
});
