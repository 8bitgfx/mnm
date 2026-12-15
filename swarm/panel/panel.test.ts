import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { asText } from "./src/Answer";
import { activityOf, tokens } from "./src/activity";
import { cast, headline, standing } from "./src/cast";
import { milestones, progress } from "./src/milestones";
import { recordOf } from "./src/record";
import { jobCounts, openQuestions, reduceEvents } from "./src/reducer";
// @ts-expect-error plain JavaScript, without types
import { DEFAULTS, LEVELS as SWARM_LEVELS } from "../mnm/config.mjs";
import { change, changesLabel, LEVELS, switchModel, toggleModel } from "./src/options";
import { NEW_JOB, resolveRunId } from "./src/store";
import { leave, placeOf, reviewersNow, showTour, stepsFor, suggest, usableModels } from "./src/tour";
import type { FirstRun, ModelsResponse, SwarmConfig, SwarmEvent } from "./src/types";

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

describe("progress", () => {
  const start: SwarmEvent = { at: t(0), type: "start", goal: "x", project: "/p", runId: "r", steps: ["questions", "plan", "build", "join", "test"] };
  const plan: SwarmEvent = { at: t(2), type: "plan", lanes: [{ id: "a", title: "A", tasks: [{ id: "1", title: "One" }, { id: "2", title: "Two" }] }] };
  const build: SwarmEvent = { at: t(3), type: "phase", phase: "build" };

  it("has no total before there is a plan", () => {
    const p = progress(reduceEvents([start, { at: t(1), type: "phase", phase: "plan" }]));
    assert.deepEqual([p.done, p.total], [1, null]);
  });

  it("counts finished work, not time, and leaves out stages that are switched off", () => {
    const run = reduceEvents([start, plan, build, { at: t(4), type: "job", job: "a1", lane: "a", label: "One", state: "done" }]);
    const p = progress(run);
    assert.deepEqual([p.plan, p.build, p.check, p.done, p.total], [1, 0.5, 0, 3, 6]);
    assert.equal(milestones(run).some((m) => m.label.startsWith("Reviewed")), false);
  });

  it("does not call a stopped run complete", () => {
    const p = progress(reduceEvents([start, plan, build, { at: t(5), type: "end", ok: false, branch: "", summary: "Cancelled" }]));
    assert.deepEqual([p.done, p.total], [2, 6]);
  });
});

describe("finished is not verified", () => {
  const job = (checks?: ReadonlyArray<{ name: string; ok: boolean }>): SwarmEvent[] => [
    { at: t(0), type: "start", goal: "x", project: "/p", runId: "r" },
    { at: t(1), type: "phase", phase: "build" },
    { at: t(2), type: "job", job: "j", lane: "a", label: "One", model: "m", step: "j 0", state: "working" },
    { at: t(3), type: "thread", step: "j 0", thread: "workflow:1" },
    { at: t(4), type: "job", job: "j", lane: "a", state: "done", checks },
  ];
  const orb = (events: SwarmEvent[]) => cast(reduceEvents(events), null)[0]!;

  it("only says passed when a check ran", () => {
    assert.equal(orb(job([])).verdict, null);
    assert.match(standing(orb(job([]))), /isn't confirmed/);
    assert.equal(orb(job([{ name: "test", ok: true }])).verdict, "passed");
  });
  it("knows the thread while the agent is still at work", () => {
    assert.equal(orb(job().slice(0, 4)).thread, "workflow:1");
  });
});

describe("a run that stands still", () => {
  const start: SwarmEvent = { at: t(0), type: "start", goal: "g" };
  const wait = (o: object): SwarmEvent => ({ at: t(1), type: "wait", state: "waiting", plain: "Waiting for Claude's limit, continues at 14:00.", ...o }) as SwarmEvent;
  const said: SwarmEvent = { at: t(2), type: "said", who: "Scout" };
  const title = (...more: SwarmEvent[]) => headline(reduceEvents([start, ...more]), false).title;

  it("says so until it goes on, and other work doesn't hide that it waits for a limit", () => {
    assert.equal(title(wait({ why: "limit" })), "Waiting");
    assert.equal(headline(reduceEvents([start, wait({ why: "limit" })]), false).sub, "Waiting for Claude's limit, continues at 14:00.");
    assert.equal(title(wait({ why: "limit" }), said), "Waiting");
    assert.equal(title(wait({ why: "limit" }), wait({ state: "over" })), "Starting");
    assert.equal(title(wait({ why: "paused" }), said), "Starting");
    assert.equal(title(wait({ state: "gave up" })), "Standing still");
    assert.equal(title(wait({ state: "gave up" }), { at: t(2), type: "resumed" }), "Starting");
  });
});

describe("what stands behind a result", () => {
  it("ties an answer to the objection it answers, and keeps failures and receipts", () => {
    const events: SwarmEvent[] = [
      { at: t(1), type: "debate", from: "Referee", to: "Lead", stance: "dispute", about: "memory", text: "Too big" },
      { at: t(2), type: "debate", from: "Lead", to: "Referee", stance: "agree", about: "memory", text: "Changed" },
      { at: t(3), type: "gate", name: "claims first", ok: false, results: [{ name: "It fits", ok: false, cmd: "x", said: "10 GB" }] },
      { at: t(4), type: "job", job: "j", label: "One", state: "done", checks: [{ name: "test", ok: true, cached: true }] },
      { at: t(5), type: "saved", what: "rg", from: 9000, to: 1000 },
    ];
    const r = recordOf(reduceEvents(events), events);
    assert.deepEqual(r.disputes.map((d) => [d.text, d.reply?.text, d.reply?.agreed]), [["Too big", "Changed", true]]);
    assert.deepEqual(r.failures.map((f) => f.why), ["It fits"]);
    assert.deepEqual([r.receipts.length, r.cached, r.saved.characters], [2, 1, 8000]);
  });

  it("reads what an agent is doing out of its thread", () => {
    const a = activityOf({
      turnItems: [
        { type: "todo_list", status: "running", steps: [{ text: "Read", status: "completed" }, { text: "Time it", status: "running" }] } as never,
        { type: "file_change", status: "completed", fileName: "a.py" } as never,
        { type: "command_execution", status: "running", input: "python  bench.py" } as never,
      ],
      providerTurns: [{ tokenUsage: { usedTokens: 50_000, maxTokens: 200_000, inputTokens: 40_000, cachedInputTokens: 30_000, updatedAt: t(1) } }],
    });
    assert.deepEqual([a.now, a.objective, a.cached], ["Running python bench.py", "Time it", 0.75]);
    assert.deepEqual(a.actions.map((x) => x.state), ["now", "done"]);
    assert.deepEqual([tokens(950), tokens(1234), tokens(50_000)], ["950", "1.2k", "50k"]);
  });
});

describe("the first-run screen", () => {
  const first: FirstRun = { fresh: true, set: [], workflows: false, usage: [], scoresKey: false };
  const config = { ...DEFAULTS, roles: { ...DEFAULTS.roles, reviewer: ["gpt-*", "claude-*"] } } as SwarmConfig;
  const models: ModelsResponse = {
    providers: [{ id: "c", name: "Claude", enabled: true, quota: null }, { id: "o", name: "OpenCode", enabled: true, quota: null }],
    models: [{ id: "c:claude-opus-5-5", provider: "c" }, { id: "o:gpt-x", provider: "o" }, { id: "o:deep-free", provider: "o", free: true }],
    picks: {},
  };

  it("comes by itself once, for somebody new, and never over a run", () => {
    assert.equal(showTour("new", true, false, false), true);
    assert.equal(showTour("new", false, false, false), false);
    assert.equal(showTour("open", false, true, false), false);
    assert.equal(showTour("open", false, true, true), true);
    assert.equal(showTour("later", true, false, false) || showTour("done", true, false, true), false);
    assert.deepEqual([leave("new", null), leave("open", "work"), leave("open", "go"), leave("done", null)], ["later", "later", "done", "done"]);
  });

  it("leaves T3 Code's step out when all is on, and goes on where they were", () => {
    const short = stepsFor(false), long = stepsFor(true);
    assert.deepEqual([long[0], short[0], long.length - short.length], ["t3", "ais", 1]);
    assert.deepEqual([placeOf(long, null), placeOf(long, "work"), placeOf(short, "t3"), placeOf(short, "go")], [0, 2, 0, short.length - 1]);
  });

  it("proposes only what the user hasn't picked, and never leaves them without an AI", () => {
    assert.deepEqual(suggest(first, config, models), { effort: LEVELS[0]!.effort, freeModels: false });
    assert.deepEqual(suggest({ ...first, set: ["effort", "freeModels"] }, config, models), {});
    const onlyFree = { ...models, models: models.models.filter((m) => m.free) };
    assert.equal(suggest(first, config, onlyFree).freeModels, undefined);
  });

  it("names the reviewers without patterns, best first, and only those that are on", () => {
    const on = (c: SwarmConfig) => reviewersNow(c, usableModels(models, c));
    assert.deepEqual(on(config), ["gpt-x", "claude-opus-5-5"]);
    assert.deepEqual(on({ ...config, providers: { o: false } }), ["claude-opus-5-5"]);
  });
});
