import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { asText, sureness } from "./src/Answer";
import { formatLead, withLead } from "./src/lead";
// @ts-expect-error plain JavaScript, without types
import { formatLead as coreFormatLead, withLead as coreWithLead } from "../mnm/reports/outcome.mjs";
import { AWAY_MS, idle, QUIET_MS } from "./src/autoshow";
import { modelName } from "./src/brands";
import { activityOf, memoryLine, tokens } from "./src/activity";
import { cast, headline, standing, talking, type Orb } from "./src/cast";
import { soFar } from "./src/Checking";
import { milestones, progress } from "./src/milestones";
import { notesOnce, recordOf } from "./src/record";
import { jobCounts, openQuestions, reduceEvents } from "./src/reducer";
// @ts-expect-error plain JavaScript, without types
import { DEFAULTS, LEVELS as SWARM_LEVELS } from "../mnm/basics/config.mjs";
import { ApiError } from "./src/api";
import { endedEarly } from "./src/ended";
import { whyNot, whyNotStarted } from "./src/failed";
import { computerIn, keepComputers, placeOf as computerPlace, showJob } from "./src/computer";
import { allJobs, byDay, chains, find, onTab, tabsOf } from "./src/joblist";
import { inScope, scopeOf, threadIn, type Scope } from "./src/scope";
import { restIn } from "./src/host";
import { about, allows, CONTRIBUTE, LEVELS, PARTS, picksNote, providersInfo, SHOWN, shownOf, switchModel, toggleModel } from "./src/options";
import { debateText, noAnswer, plainLine, talkOf, when } from "./src/plain";
import { shorten, tagOf } from "./src/Stage";
import { canCheck, FIRST, heard, HIGHEST, inUse, LOWEST, missing, modsWaiting, plainCommand, screenDoc, standOf, tidyLibrary, tidyMods } from "./src/modlist";
import { along, arrange, crewDrop, GAP, handOver, NAME_HIGH, onTable, SMALL, stretch, voice } from "./src/seats";
import css from "./src/mnm.css?raw";
import { bodyOf, groupsOf, linksOf, search, tidyEntries } from "./src/shelf";
import { word } from "./src/Stage";
import { onStreamed, seeGoing } from "./src/celebrate";
import { isNewEnd, newQuestion, outcomeOf, shouldNotify } from "./src/finish";
import { burst } from "./src/Party";
// @ts-expect-error plain JavaScript, without types
import { crowd } from "./dev/crowd.mjs";
import { canFix, canSend, grouped, headOf, heldLine, NOTED, placeOf as groupOf, stateOf, waitingFor } from "./src/reports";
import { resolveRunId, useInspectorData, useInspectorUi } from "./src/store";
import { emptyRoles, isIntro, leave, placeOf, reviewersNow, reviewersPicked, showTour, stepsFor, suggest, usableModels } from "./src/tour";
import { mates, teamOf, upFront, usedBy, widths } from "./src/mates";
import { colorsOf, valueOf } from "./src/Spend";
import { tidy, tidySpend, whoUsed } from "./src/tidy";
import type { CheckStep, FirstRun, ModelsResponse, Report, SwarmConfig, SwarmEvent, UpdateState } from "./src/types";
import { versionLine } from "./src/uptodate";
import { heading, jobName } from "./src/name";
import { layers, newest, pictures, tidyReport, verdictState, wordsInto, type FlowNode } from "./src/report";
import { readable } from "./src/testnames";
import { headlineOf, proofOf, ranLine } from "./src/proofs";
import { explain, sections } from "./src/failures";
import { blocksOf } from "./src/Md";
import { firstSentence, stepNote } from "./src/steps";
import { endsOf, kindAbout } from "./src/shelf";

const t = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();

describe("the chat", () => {
  const long = "The Lead measured it. ".repeat(60).trim();
  const ask = (n: number, question: string): SwarmEvent => ({ at: t(n), type: "said", who: "Questioner", text: { question }, plain: question });
  const all: SwarmEvent[] = [
    ask(1, "How do you know?"),
    { at: t(2), type: "said", who: "Scout", plain: "Found two papers." },
    { at: t(3), type: "said", who: "Lead", text: { answer: long }, plain: long },
    { at: t(4), type: "said", who: "Questioner", text: { weak: "Nobody checked it." }, plain: "Nobody checked it." },
    { at: t(5), type: "debate", from: "Questioner", to: "Lead", stance: "dispute", about: "it", text: "Nobody checked it.", plain: "The Questioner found a weak point: Nobody checked it." },
    { at: t(6), type: "debate", from: "Lead", to: "Questioner", stance: "agree", about: "it", text: "I dropped that part.", plain: "The Lead changed the answer on it." },
  ];
  it("keeps all of a long message", () => assert.equal(plainLine(all[2]!), long));
  it("shows who answers whom, also when somebody else spoke in between", () => {
    assert.deepEqual([0, 1, 2, 3].map((i) => talkOf(all, i)), [{ to: "Lead" }, null, { to: "Questioner", question: "How do you know?" }, null]);
  });
  it("says a weak point once, and what the Lead did about it, as the Lead says it", () => {
    assert.equal(debateText(all[4]!, all.slice(0, 4)), null);
    assert.equal(debateText(all[5]!, all.slice(0, 5)), "I dropped that part.", "in its own words, not about it");
  });
});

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
    assert.deepEqual(orbs.map((o) => [o.name, o.state]), [["API", "working"], ["t1", "ghost"], ["t2", "ghost"], ["Routes", "working"], ["UI", "part"]]);
    assert.deepEqual(new Set(orbs.slice(1, 4).map((o) => o.boss)), new Set(["API manager"]));
  });

  it("switches one model off without dropping patterns for other models", () => {
    const models = ["claude-opus-5", "claude-opus-6", "gemini-4"];
    assert.deepEqual(toggleModel(["claude-*", "gpt-*"], models, "claude-opus-5"), ["claude-opus-6", "gpt-*"]);
    assert.deepEqual(toggleModel(["claude-*"], models, "gemini-4"), ["claude-*", "gemini-4"]);
  });

  it("explains every step and keeps its setting keys", () => {
    assert.equal(PARTS[0]?.name, "Ask questions");
    for (const p of PARTS) {
      assert.ok(p.says.trim().length > 0, p.name);
      assert.equal(p.get(p.set(true)), true, p.name);
      assert.equal(p.get(p.set(false)), false, p.name);
    }
    assert.deepEqual(PARTS.map((p) => Object.keys(p.set(true))[0]), ["ask", "council", "wildcard", "harshTests", "review"]);
    assert.equal(PARTS[1]?.set(false).council?.debate, false);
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
  it("are three plain choices, Auto in the middle, and an old Max shows as Deep", () => {
    assert.deepEqual(SHOWN.map((s) => s.name), ["Fast", "Auto", "Deep"]);
    const at = (name: string) => shownOf(LEVELS.find((l) => l.name === name)!.effort);
    assert.deepEqual(["Low", "Auto", "High", "Max", "Medium"].map(at), [0, 1, 2, 2, -1]);
  });
});

describe("MnM's server", () => {
  it("is started again by itself for as long as it is gone, less and less often", () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 60].map(restIn), [0, 15000, 30000, 60000, 120000, 240000, 300000, 300000]);
  });
});

describe("the computer whose MnM is on screen", () => {
  it("is read from the address of the chat", () => {
    const on = { "#/pc-1/chat-1": "pc-1", "#/threads/pc-1/chat-1?x=1": "pc-1", "#/settings/labs#workflows-beta": null, "#/draft/d1": null, "#/projects/p": null, "#/": null, "": null };
    assert.deepEqual(Object.keys(on).map(computerIn), Object.values(on));
  });
  it("is reached through T3 Code when it is another one, and stays as it is while nobody can tell", async () => {
    const says = (message: string) => ({ forwardPort: () => Promise.reject(new Error(message)) });
    const ports = { forwardPort: (_: string, port: number) => Promise.resolve({ localPort: port + 1 }) };
    assert.deepEqual(await computerPlace(ports, "pc-1"), { base: "http://127.0.0.1:47822", away: true });
    assert.deepEqual(await computerPlace(says("Error invoking remote method 'x': LoopbackTunnelSameMachineError: This environment runs on this computer"), "pc-1"), { base: "http://127.0.0.1:47821", away: false });
    assert.equal(await computerPlace(says("LoopbackTunnelUnavailableError"), "pc-1"), null);
  });
  it("takes nothing along from the one before, and shows what it had at once when going back", () => {
    const data = () => useInspectorData.getState();
    data().setServer("up");
    data().setRuns([{ id: "here" } as never]);
    const here = data().swap(undefined);
    assert.deepEqual([data().runs, data().listed, data().server], [[], false, "unknown"]);
    data().setRuns([{ id: "there" } as never]);
    data().swap(here);
    assert.deepEqual([data().runs.map((r) => r.id), data().listed, data().server], [["here"], true, "unknown"]);
  });
});

describe("every job, from every computer", () => {
  const job = (id: string, startedAt: string, more: object = {}) => ({ id, startedAt, project: "C:/p", ...more });
  const runs = [job("a", "2026-03-02T10:00:00Z", { endedAt: "2026-03-02T11:00:00Z", ok: true })];
  const lists = { "pc-3": [job("old", "2026-03-01T10:00:00Z", { endedAt: "2026-03-01T11:00:00Z" })], "pc-2": [job("b", "2026-03-02T12:00:00Z", { project: "/q" })] };
  it("are one list, newest first, and only the chat's project when the user wants that", () => {
    assert.deepEqual(allJobs("", runs, lists).map((j) => `${j.where}:${j.id}`), ["pc-2:b", ":a", "pc-3:old"]);
    assert.deepEqual(allJobs("pc-2", [], lists).map((j) => j.id), ["old"], "the list of the computer on screen is its own");
    assert.deepEqual(allJobs("", runs, lists, (r) => inScope("folder", r, "c:\\p", null)).map((j) => j.id), ["a"]);
    assert.deepEqual(allJobs("", runs, lists, (r) => inScope("folder", r, null, null)).map((j) => j.id), ["a"]);
  });
  it("show every job, the chat's folder, or the chat's own; a job from the panel counts for the chats of its folder", () => {
    const mine = [job("x", "1", { thread: "t1" }), job("y", "2", { thread: "t2" }), job("z", "3"), job("w", "4", { project: "/q", thread: "t1" }), job("v", "5", { project: "/q" })];
    const shown = (scope: Scope, project: string | null, thread: string | null) => mine.filter((j) => inScope(scope, j, project, thread)).map((j) => j.id).join("");
    assert.equal(shown("everywhere", "C:/p", "t1"), "xyzwv");
    assert.equal(shown("folder", "C:/p", "t1"), "xyz");
    assert.equal(shown("chat", "C:/p", "t1"), "xzw", "its own jobs, also in another folder, and the panel's of its folder");
    assert.equal(shown("chat", "C:/p", null), "xyz", "no chat on screen: the folder");
    assert.equal(shown("chat", null, null), "xyzwv");
  });
  it("read the chat from T3 Code's address, and keep an old \"Only this chat's jobs\" as the folder", () => {
    assert.deepEqual([threadIn("#/pc-1/chat-2"), threadIn("#/threads/pc-1/chat%203?x"), threadIn("#/settings/labs"), threadIn("#/pc-1"), threadIn("")], ["chat-2", "chat 3", null, null, null]);
    assert.deepEqual([scopeOf({ perChat: true }), scopeOf({ perChat: false }), scopeOf(undefined), scopeOf({ scope: "chat", perChat: true }), scopeOf({ scope: "odd" })], ["folder", "everywhere", "everywhere", "chat", "everywhere"]);
  });
  it("are tabs while they run, are on screen, or ended while the panel was open; the rest is history", () => {
    const all = allJobs("", runs, lists);
    assert.deepEqual(tabsOf(all, "old", "pc-3", Date.parse("2026-03-02T10:30:00Z")).map((j) => j.id), ["b", "a", "old"]);
    assert.deepEqual(tabsOf(all, null, "", Date.parse("2026-03-03T00:00:00Z")).map((j) => j.id), ["b"]);
    assert.deepEqual(tabsOf(all, "b", "", Date.parse("2026-03-03T00:00:00Z")).map((j) => j.id), ["b"], "the same id on another computer is another job");
  });
  it("share one tab and one place in the history with the runs that go on from them", () => {
    const at = (h: number) => `2026-03-02T${String(h).padStart(2, "0")}:00:00Z`;
    const all = [job("c", at(12), { parent: "b", endedAt: null }), job("other", at(11)), job("b", at(10), { parent: "a", endedAt: at(10) }), job("a", "2026-02-20T09:00:00Z", { endedAt: at(9) })].map((j) => ({ ...j, where: "" }));
    const opened = Date.parse(at(8));
    assert.deepEqual(tabsOf(all, "a", "", opened).map((j) => j.id), ["c", "other"], "the newest run of a chain stands for it");
    assert.ok(onTab(all, all[0]!, "a", "")); assert.ok(!onTab(all, all[1]!, "a", ""));
    assert.deepEqual(chains(all).map((r) => [r.job.id, r.goesOn]), [["c", true], ["b", true], ["a", false], ["other", false]]);
    assert.deepEqual(byDay(chains(all), Date.parse(at(20))).map((d) => d.jobs.map((r) => r.job.id).join("")), ["cbaother"], "a chain stays under the day of its newest run, though it began in February");
  });
  it("are found by words, and grouped by day", () => {
    const now = Date.parse("2026-03-02T20:00:00");
    const all = [job("x", new Date(now - 3600e3).toISOString(), { goal: "Make it faster" }), job("y", new Date(now - 864e5).toISOString(), { goal: "Fix the login" }), job("z", "2026-02-01T10:00:00Z")].map((j) => ({ ...j, where: "" }));
    assert.deepEqual(byDay(all, now).map((d) => [d.day.split(" ")[0], d.jobs.length]), [["Today", 1], ["Yesterday", 1], ["Sunday", 1]]);
    assert.deepEqual(find(all, "LOGIN fix").map((j) => j.id), ["y"]);
  });
  it("stay where they are when the user goes to a chat on another computer, and follow it only when asked", async () => {
    const g = globalThis as Record<string, unknown>;
    const before = { window: g.window, location: g.location, fetch: g.fetch };
    const lists: Record<string, unknown[]> = { "47821": [{ id: "here-1", startedAt: t(1) }], "47900": [{ id: "there-1", startedAt: t(2) }] };
    g.window = { desktopBridge: { preview: { forwardPort: async (c: string) => (c === "pc-2" ? { localPort: 47900 } : Promise.reject(new Error("SameMachine"))) } } };
    g.location = { hash: "#/pc-1/chat-1" };
    g.fetch = async (url: string) => new Response(JSON.stringify(url.endsWith("/api/runs") ? lists[new URL(url).port] : { events: [] }));
    const ui = () => useInspectorUi.getState(), data = () => useInspectorData.getState();
    const tick = () => new Promise((ok) => setTimeout(ok, 40));
    useInspectorUi.setState({ computer: null, away: false, baseUrl: "http://127.0.0.1:47821", computers: [], scope: "everywhere", selectedRun: null });
    data().swap(undefined);
    data().setRuns(lists["47821"] as never);
    const stop = keepComputers(5, 10);
    try {
      await tick();
      (g.location as { hash: string }).hash = "#/pc-2/chat-9";
      await tick();
      assert.equal(ui().baseUrl, "http://127.0.0.1:47821", "the panel stays");
      assert.deepEqual([ui().computers, data().runs.map((r) => r.id), data().lists["pc-2"]?.map((r) => r.id)], [["pc-2"], ["here-1"], ["there-1"]]);
      showJob({ id: "there-1", where: "pc-2" });
      await tick();
      assert.deepEqual([ui().baseUrl, ui().selectedRun, data().lists[""]?.map((r) => r.id)], ["http://127.0.0.1:47900", "there-1", ["here-1"]]);
      showJob({ id: "here-1", where: "" });
      await tick();
      assert.deepEqual([ui().baseUrl, ui().selectedRun, data().runs.map((r) => r.id)], ["http://127.0.0.1:47821", "here-1", ["here-1"]]);
      ui().setScope("folder");
      await tick();
      assert.equal(ui().baseUrl, "http://127.0.0.1:47900", "it follows the chat once asked");
    } finally {
      stop();
      ui().setScope("everywhere");
      Object.assign(g, before);
    }
  });
});

describe("which run is on screen", () => {
  it("is the chosen one, else the newest", () => {
    const runs = [{ id: "new-one" }, { id: "old-one" }];
    assert.equal(resolveRunId(null, runs), "new-one");
    assert.equal(resolveRunId("old-one", runs), "old-one");
    assert.equal(resolveRunId("gone", runs), "new-one");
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
    assert.deepEqual(headline(done, false), { title: "Decided", sub: "Not everything is confirmed yet." });
    const fell = { ...answer, claims: [...answer.claims, { text: "It is the fastest", state: "wrong" as const, how: "Timed both" }] };
    assert.match(headline(reduceEvents([...asked, { at: t(5), type: "end", ok: true, branch: "", summary: "Decided", answer: fell }]), false).sub, /one of its reasons fell/);
    assert.match(asText(answer), /^Use SQLite[^]*held when tested: Timed it[^]*Not shown:\n- Ten users/);
  });

  it("repairs the decision headline and preserves askedStatus and bestLead in asText and tidy", () => {
    const bestLead = { finding: "Pages load faster on phones", scope: "slow networks", effect: "30% quicker", strength: "suggestive" as const, verifyNext: "repeat the test with 100 phones" };
    const mixed = { ...answer, decision: "Keep the setup you have.", askedStatus: "failed" as const, bestLead };
    const text = asText(mixed);
    assert.match(text, /^The main idea failed; however, a suggestive lead shows pages load faster on phones, 30% quicker, slow networks; next check: repeat the test with 100 phones\./);
    assert.match(text, /Outcome status: failed/);
    assert.match(text, /Promising lead \(suggestive\):/);

    const tidied = tidy({ type: "end", ok: true, answer: mixed });
    assert.equal(tidied?.type, "end");
    if (tidied?.type === "end") {
      assert.equal(tidied.answer?.askedStatus, "failed");
      assert.deepEqual(tidied.answer?.bestLead, bestLead);
    }

    for (const [t0, status, s, p] of [
      ["On phones, a suggestive lead shows pages load faster; next, repeat the test with 100 phones.", "failed", "suggestive", "The cache did not help overall."],
      ["On slower phones, a suggestive lead shows pages load faster; next, repeat the test with 100 phones.", "failed", "suggestive", "The cache did not help overall."],
      ["With no extra cost on phones, a suggestive lead shows pages load faster; next, repeat the test with 100 phones.", "failed", "suggestive", "The cache did not help overall."],
      ["Do not switch to the new cache.", "failed", "suggestive", "Do not switch to the new cache."],
      ["Keep what you have, with no changes.", "failed", "suggestive", "Keep what you have, with no changes."],
      ["Sales stayed flat overall, but a suggestive lead shows pages load faster; next, repeat the test with 100 phones.", "failed", "suggestive", "Sales stayed flat."],
      ["Sales did not rise after Jan. 5 at all.", "failed", "suggestive", ""],
      ["The answer is no. Keep the old setup.", "failed", "suggestive", ""],
      ["The cache did not make pages load faster overall, but a suggestive lead shows 30% quicker pages on phones; next, repeat the test with 100 phones.", "failed", "suggestive", ""],
      ["The new plan vs. the old one made no difference. Keep the old one.", "failed", "established", ""],
      ["It could not be established that storing pages helps.", "failed", "established", ""],
    ] as const) {
      const l = { ...bestLead, strength: s };
      assert.equal(withLead(t0, status, l, p), coreWithLead(t0, status, l, p), t0);
      assert.equal(formatLead(l), coreFormatLead(l), s);
    }
  });

  it("keeps what was said to an AI and what it answered", () => {
    const run = reduceEvents(asked);
    assert.deepEqual(run.talk.map((x) => [x.who, x.from, x.mine]), [["Lead", "Main agent", true], ["Lead", "Lead", false]]);
    assert.equal(cast(run, null).find((o) => o.name === "Lead")?.to, "Lead");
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

  it("shows that code is testing, so that a quiet stage doesn't look stuck", () => {
    const step = (n: number, ...checks: CheckStep[]): SwarmEvent => ({ at: t(n), type: "checks", name: "build", checks });
    const events: SwarmEvent[] = [start, plan, build, { at: t(5), type: "phase", phase: "test" }, step(6, { name: "lint", state: "now" }, { name: "test", state: "wait" }), step(9, { name: "lint", state: "ok" }, { name: "test", state: "now", percent: 50 })];
    const run = reduceEvents(events);
    assert.equal(run.checking?.since, t(6));
    assert.deepEqual(headline(run, false), { title: "Testing", sub: "Check 2 of 2 is running." });
    assert.equal(progress(run).check, 0.5 + 0.75 / 2);
    assert.equal(soFar(t(6), Date.parse(t(6)) + 250000), "4 min");
    const over = reduceEvents([...events, { at: t(10), type: "gate", name: "build", ok: true, results: [] }]);
    assert.equal(over.checking, null);
    assert.equal(progress(over).check, 0.5);
  });

  it("reaches the last step of a plan with the debate off, and names the plan's questioning in a build", () => {
    const begin = (...steps: string[]): SwarmEvent => ({ at: t(0), type: "start", mode: "plan", goal: "x", ...(steps.length && { steps }) });
    const said = (who: string): SwarmEvent => ({ at: t(1), type: "said", who, text: "ok" });
    const examined = (...all: SwarmEvent[]) => milestones(reduceEvents(all)).some((m) => m.label === "Question examined");
    const p = progress(reduceEvents([begin("plan", "review"), said("Lead"), said("Referee"), { at: t(2), type: "phase", phase: "done" }]));
    assert.deepEqual([p.done, p.total], [3, 3]);
    assert.deepEqual([examined(begin("plan", "review")), examined(begin("plan", "questions", "review")), examined(begin()), examined(begin("plan", "review"), said("Questioner"))], [false, true, true, true]);
    assert.ok(milestones(reduceEvents([start])).some((m) => m.label === "Plan questioned"));
    const buildWith = (steps: string[], ...extra: SwarmEvent[]) => milestones(reduceEvents([
      { at: t(0), type: "start", mode: "build", goal: "x", steps },
      { at: t(1), type: "phase", phase: "plan" },
      ...extra,
      { at: t(2), type: "phase", phase: "build" },
      { at: t(3), type: "phase", phase: "done" },
    ]));
    assert.equal(buildWith(["plan", "questions", "build", "join", "test", "review"]).some((m) => m.label === "Plan questioned"), false);
    assert.equal(buildWith(["plan", "build", "join", "test", "review"]).some((m) => m.label === "Plan questioned"), false);
    assert.equal(buildWith(["plan", "questions", "build", "join", "test", "review"], said("Questioner")).find((m) => m.label === "Plan questioned")?.state, "done");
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
  const orb = (events: SwarmEvent[]) => cast(reduceEvents(events), null).find((o) => o.key === "j")!;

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
    assert.equal(memoryLine({ used: 46_000, max: 200_000 }), "Its memory is 23% full.");
    assert.equal(memoryLine({ used: 250_000, max: 200_000 }), "Its memory is 100% full.");
    assert.equal(memoryLine({ used: 45_000 }), "It holds 45k tokens in memory.");
    assert.equal(memoryLine({ used: 45_000, max: 0 }), "It holds 45k tokens in memory.");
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
    assert.deepEqual([leave("new", null), leave("open", "habits"), leave("open", "go"), leave("done", null)], ["later", "later", "done", "done"]);
  });

  it("leaves T3 Code's step out when all is on, and goes on where they were", () => {
    const short = stepsFor(false), long = stepsFor(true);
    assert.deepEqual([long.slice(0, 4), short.slice(0, 4), long.length - short.length], [["hello", "when", "how", "t3"], ["hello", "when", "how", "ais"], 1]);
    assert.deepEqual([placeOf(long, null), placeOf(long, "reviewers"), placeOf(short, "t3"), placeOf(short, "go")], [0, 5, 3, short.length - 1]);
    assert.deepEqual([isIntro("hello"), isIntro("how"), isIntro("t3"), isIntro(null)], [true, true, false, false]);
  });

  it("proposes only what the user hasn't picked, and leaves free models on", () => {
    assert.deepEqual(suggest(first), { effort: LEVELS[0]!.effort });
    assert.deepEqual(suggest({ ...first, set: ["effort"] }), {});
  });

  it("names the reviewers without patterns, best first, and only those that are on", () => {
    const on = (c: SwarmConfig) => reviewersNow(c, usableModels(models, c));
    assert.deepEqual(on(config), ["gpt-x", "claude-opus-5-5"]);
    assert.deepEqual(on({ ...config, providers: { o: false } }), ["claude-opus-5-5"]);
  });
});

describe("the panel says what really happens", () => {
  const start: SwarmEvent = { at: t(0), type: "start", goal: "g", project: "/p" };
  const end = (o: object): SwarmEvent => ({ at: t(9), type: "end", ok: false, branch: "", ...o }) as SwarmEvent;
  const early = (o: object, ...before: SwarmEvent[]) => endedEarly(reduceEvents([start, ...before, end(o)]));

  it("says why a job ended early, and when it was the user who stopped it", () => {
    assert.deepEqual(early({ summary: "No plan: the Lead gave none" }), { title: "Why it stopped", text: "No plan: the Lead gave none" });
    assert.deepEqual(early({ summary: "Cancelled from the Swarm Inspector", outcome: "cancelled" }), { title: "Stopped", text: "You stopped this job." });
    assert.deepEqual(early({ summary: "You stopped it: it exists already" })?.title, "Stopped");
    assert.match(early({ summary: "Stopped from the command line", outcome: "cancelled" })!.text, /command line/, "an agent can do that too");
    assert.equal(early({ summary: "failed", outcome: "failed" })?.text, "It ended without giving a reason.");
    assert.equal(early({ summary: "2 tests fail" }, { at: t(8), type: "phase", phase: "done" }), null, "finished, with problems");
    assert.deepEqual(headline(reduceEvents([start, end({ summary: "No plan" })]), false), { title: "Stopped", sub: "It isn't finished." });
  });

  it("shows the server's own advice, or else its reason", () => {
    const git = "This folder isn't a git project. Choose another one.";
    assert.equal(whyNotStarted(new ApiError(400, git, true)), git);
    assert.equal(whyNotStarted(new ApiError(502, "T3 Code isn't open")), "Couldn't start: T3 Code isn't open.");
    assert.equal(whyNotStarted(new TypeError("Failed to fetch"), "start building"), "Couldn't start building: MnM doesn't answer.");
  });

  it("knows a question that ran out of time, also in older logs, from one the user left to the team", () => {
    const q = (o: object) => ({ at: t(1), type: "question", id: "q", state: "answered", choice: "You decide", ...o }) as SwarmEvent;
    assert.equal(noAnswer(q({ unanswered: true })), true);
    assert.equal(noAnswer(q({ plain: "No answer came, so the team decides." })), true);
    assert.equal(noAnswer(q({ plain: "You left this one to the team." })), false);
    assert.equal(openQuestions(reduceEvents([start, q({ state: "open", choice: undefined, timeout: "10 minutes" })]))[0]?.timeout, "10 minutes");
  });

  it("knows when the reviewers were picked by plain name", () => {
    const first: FirstRun = { fresh: false, set: ["roles", "roles.council"], workflows: true, usage: [], scoresKey: false };
    const config = (reviewer: string[]) => ({ ...DEFAULTS, roles: { ...DEFAULTS.roles, reviewer } }) as SwarmConfig;
    const picked = { ...first, set: ["roles.reviewer"] };
    assert.deepEqual([reviewersPicked(first, config(["a"])), reviewersPicked(picked, config(["a"])), reviewersPicked(picked, config(["a-*"]))], [false, true, false]);
  });

  it("names the roles nobody may do", () => {
    const config = { ...DEFAULTS, roles: { council: ["claude-*"], manager: ["gpt-*"], worker: ["*"] } } as SwarmConfig;
    assert.deepEqual(emptyRoles(config, [{ id: "o:gpt-x" }]), ["council", "Checker"]);
  });

  it("takes the numbers for what must be left from the settings", () => {
    assert.match(JSON.stringify(providersInfo({ council: 41, manager: 22, worker: 7 }).choices), /41%.*22%.*7%/);
  });

  it("only says up to date when somebody looked", () => {
    const s: UpdateState = { commit: "abcdef1234", installedAt: "2026-12-10T12:00:00Z", clean: true, installing: false, current: false, newer: null, why: null, failed: false };
    assert.deepEqual(versionLine(s), { text: "Installed: abcdef1, 10 Dec 2026.", button: "Check now" });
    assert.equal(versionLine({ ...s, version: "3.4.0" }).text, "Installed: 3.4.0 (abcdef1), 10 Dec 2026.");
    assert.deepEqual(versionLine({ ...s, current: true }), { text: "Installed: abcdef1, 10 Dec 2026. Up to date.", button: "Check now" });
    assert.deepEqual(versionLine({ ...s, newer: "b" }), { text: "Installed: abcdef1, 10 Dec 2026. A new version is available.", button: "Update now" });
    assert.match(versionLine({ ...s, commit: null, fix: "run me" }).text, /unknown/);
    assert.equal(versionLine({ ...s, clean: false }).button, null);
  });

  it("says what happens to a report with the choice that is on now", () => {
    const r: Report = { id: "r", state: "ready", text: "x", url: null, why: [], stopped: false, print: "p" };
    assert.equal(stateOf({ ...r, back: { run: "r1", at: "2026-12-24", commit: "abc" } }, "ask"), "Came back after a fix.");
    assert.deepEqual([stateOf(r, "ask"), stateOf({ ...r, seen: 3 }, "ask"), stateOf({ ...r, minutes: 106 }, "auto"), stateOf(r, "off")], ["Ready to send", "Seen 3 times.", "Cost 106 minutes.", "Noted"]);
    assert.match(stateOf({ ...r, diff: "+x" }, "auto"), /only goes with your yes/);
    assert.match(stateOf({ ...r, why: ["odd"] }, "auto"), /something private/);
    assert.match(stateOf({ ...r, state: "sent", sentAt: "2026-01-02T10:00:00Z" }, "auto"), /^Sent 2 Jan/);
    assert.deepEqual([canFix({ ...r, fixable: true }, "ask"), canFix({ ...r, fixable: true }, "off"), canFix(r, "auto")], [true, false, false]);
    assert.deepEqual([canSend(r, "ask"), canSend(r, "auto"), canSend(r, "off"), canSend({ ...r, stopped: true }, "ask")], [true, true, false, false]);
  });

  it("puts a problem where it belongs: only a fix and what may be private wait with Auto, all of them with Ask", () => {
    const r: Report = { id: "r", state: "ready", text: "x", url: null, why: [], stopped: false, print: "p" }, fix = { ...r, diff: "+x" }, odd = { ...r, why: ["odd"] }, no = { ...r, stopped: true, why: ["a file"] }, sent = { ...r, state: "sent" };
    assert.deepEqual([r, fix, odd, no, sent].map((x) => groupOf(x, "auto")), ["soon", "waits", "waits", "here", "sent"]);
    assert.deepEqual([r, fix, odd, no, sent].map((x) => groupOf(x, "ask")), ["waits", "waits", "waits", "here", "sent"]);
    assert.deepEqual([r, fix, odd, no, sent].map((x) => groupOf(x, "off")), ["here", "here", "here", "here", "sent"]);
    assert.equal(groupOf({ ...r, waits: true }, "auto"), "waits", "from before Auto was chosen");
    assert.match(stateOf({ ...r, waits: true }, "auto"), /before you chose Auto/);
    assert.deepEqual(grouped([sent, no, fix], "auto").map((g) => g.name), ["Waits for you", "Sent", "Only on this computer"]);
    assert.deepEqual([waitingFor({ items: [r, fix, odd] }, "auto"), waitingFor({ items: [r, fix] }, "off"), waitingFor(null, "ask")], [2, 0, 0]);
  });

  it("gives a problem a short headline without commands, files and ids", () => {
    assert.equal(headOf("kit find crashed on a folder with very deep nesting"), "MnM's find command crashed on a folder with very deep nesting");
    assert.equal(headOf("`swarm/mnm/kit/kit.mjs` failed in run 2026-12-15T09-00-00-login (4dae5bc). Then more."), "A file failed in a job");
    assert.equal(headOf("The panel flickers. It does so while a job is running."), "The panel flickers");
    assert.ok(headOf("word ".repeat(60)).length <= 91);
    assert.equal(headOf("The facade broke 3 times"), "The facade broke 3 times");
  });

  it("says in the same words what Auto, Ask and Off do", () => {
    assert.deepEqual(CONTRIBUTE.map((c) => c.name), ["Auto", "Ask", "Off"]);
    assert.match(CONTRIBUTE[0]!.now, /by itself\. You don't have to do anything/);
    assert.match(NOTED.auto, /sends it by itself/); assert.match(NOTED.ask, /before you say so/); assert.match(NOTED.off, /stays on this computer/);
    assert.equal(heldLine([]), null);
    assert.equal(heldLine([{ key: "a", state: "held", text: "" }, { key: "b", state: "came back", text: "" }]), "2 earlier problems were fixed, 1 stayed away since, 1 came back");
    assert.match(heldLine([{ key: "a", state: "too early", text: "" }])!, /^1 earlier problem was fixed, too early/);
  });
});

describe("the simple version", () => {
  const claim = (state: "checked" | "wrong" | "unsure") => ({ state });
  it("says how sure the answer is in one line, the bad news first", () => {
    assert.match(sureness([]), /no reasons/);
    assert.match(sureness([claim("checked"), claim("checked")]), /^All 2 reasons held/);
    assert.match(sureness([claim("checked"), claim("unsure")]), /^1 of 2 .*Nobody confirmed the rest/);
    assert.match(sureness([claim("unsure")]), /good guess/);
    assert.match(sureness([claim("checked"), claim("wrong")]), /^Careful: 1 of 2/);
  });

  it("comes from the Explainer; a failed try counts but takes nothing away", () => {
    const said: SwarmEvent = { at: t(1), type: "simple", answer: "Wait.", why: ["It works."], sure: "Fairly." };
    const failed: SwarmEvent = { at: t(2), type: "simple", failed: true };
    const s = reduceEvents([events[0]!, said, failed]);
    assert.deepEqual(s.simple, { answer: "Wait.", why: ["It works."], sure: "Fairly.", next: null });
    assert.equal(s.simpleTries, 2);
    assert.equal(reduceEvents([events[0]!, failed]).simple, null);
  });
});

describe("what is easily lost", () => {
  const runs = [{ id: "old" }] as never;
  it("shows a job that is only starting, not the last one", () => {
    assert.equal(resolveRunId("new1", runs, "new1"), null);
    assert.equal(resolveRunId("old", runs, "new1"), "old", "another job can be looked at meanwhile");
    assert.equal(headline(reduceEvents([]), false, false, true).title, "Starting");
  });
  it("keeps what was streamed while the rest was being fetched", () => {
    const { loadRun, push } = useInspectorData.getState();
    loadRun("r1", events.slice(0, 2));
    push("r1", events[2]);
    loadRun("r1", events.slice(0, 2));
    assert.deepEqual(useInspectorData.getState().events, events.slice(0, 3));
    loadRun("r2", events.slice(0, 1));
    assert.equal(useInspectorData.getState().events.length, 1);
  });
  it("keeps drafts apart, and not forever", () => {
    const { setDraft } = useInspectorUi.getState(), drafts = () => useInspectorUi.getState().drafts;
    for (let i = 0; i < 30; i++) setDraft(`q${i}`, "x");
    assert.equal(Object.keys(drafts()).length, 20);
    setDraft("q29", "");
    assert.equal("q29" in drafts(), false);
  });
  it("gives the reason of a refusal, and asks for another try after trouble", () => {
    assert.equal(whyNot(new ApiError(409, "The time was up, so the team decided")), "The time was up, so the team decided.");
    assert.equal(whyNot(new ApiError(500, "Server error: spawn")), "That didn't go through. Try again.");
    assert.equal(whyNot(new TypeError("fetch failed")), "That didn't go through. Try again.");
  });
});

describe("a model on the user's own computer", () => {
  const mini = { id: "opencode:llamacpp/deepseek-mini", local: "off" as const };
  it("has a role only when it is named, and can be switched on and off there", () => {
    assert.equal(allows(["*deepseek*"], mini), false);
    assert.deepEqual(["c:claude-opus-5-5", "c:claude-opus-5-6", "c:claude-opus-6", "c:claude-opus-4-8", "c:claude-sonnet-5-6"].map((id) => allows(["claude-opus-5-5+"], { id })), [true, true, true, false, false]);
    assert.equal(allows(["*deepseek*"], { id: "opencode:x/deepseek-flash" }), true);
    const on = toggleModel(["*deepseek*"], ["llamacpp/deepseek-mini"], "llamacpp/deepseek-mini", false);
    assert.deepEqual(on, ["*deepseek*", "llamacpp/deepseek-mini"]);
    assert.equal(allows(on, mini), true);
    assert.deepEqual(toggleModel(on, ["llamacpp/deepseek-mini"], "llamacpp/deepseek-mini", true), ["*deepseek*"]);
    assert.equal(about(mini), "On your computer, switched off now");
    assert.equal(modelName("opencode:llamacpp/qwen3.5-9b"), "Qwen3.5 9B");
    assert.equal(modelName("claude-opus-5-5"), "Opus 5.5");
  });
});

describe("who talks to whom on the stage", () => {
  const now = (who: string, step: string) => reduceEvents([{ at: t(1), type: "start", goal: "g" }, { at: t(2), type: "thinking", who, model: "m", step }] as SwarmEvent[]);
  it("runs from the one who spoke to the one who thinks about it", () => {
    assert.deepEqual(talking(now("Lead", "answer 1")), { from: "Questioner", to: "Lead" });
    assert.deepEqual(talking(now("Questioner", "examine 2")), { from: "Lead", to: "Questioner" });
    assert.equal(talking(now("Lead", "draft")), null);
  });
  it("runs along the table the short way round, and never through the ring", () => {
    const seat = (hour: number, rx: number, ry: number) => ({ x: 50 + rx * Math.sin((hour / 6) * Math.PI), y: 50 - ry * Math.cos((hour / 6) * Math.PI), size: 11 });
    for (const [rx, ry] of [[35, 35], [31, 40]] as const) {
      for (const [a, b, short] of [[0, 2.4, 1], [0, 9, 0], [3, 9, 1], [11.05, 0.95, 1]] as const) {
        const d = along(seat(a, rx, ry), seat(b, rx, ry), { rx, ry });
        const [x0, y0, , , , large, sweep, x1, y1] = d.match(/-?[\d.]+/g)!.map(Number) as number[];
        for (const [x, y] of [[x0!, y0!], [x1!, y1!]]) assert.ok(Math.abs(((x - 50) / rx) ** 2 + ((y - 50) / ry) ** 2 - 1) < 0.01, `${d} starts and ends on the table`);
        assert.equal(large, 0, `${a} to ${b} is the short way`);
        assert.equal(sweep, short, `${a} to ${b} turns the right way`);
      }
    }
  });
  it("knows where the line starts and ends, just off the two logos", () => {
    const seat = (hour: number, rx: number, ry: number) => ({ x: 50 + rx * Math.sin((hour / 6) * Math.PI), y: 50 - ry * Math.cos((hour / 6) * Math.PI), size: 11 });
    for (const [rx, ry] of [[35, 35], [31, 40]] as const) {
      for (const [a, b] of [[0, 2.4], [3, 9], [11.05, 0.95], [9, 3]] as const) {
        const d = along(seat(a, rx, ry), seat(b, rx, ry), { rx, ry }), { from, turn } = stretch(seat(a, rx, ry), seat(b, rx, ry), { rx, ry });
        const n = d.match(/-?[\d.]+/g)!;
        assert.equal(onTable(from, { rx, ry }), `${n[0]} ${n[1]}`, `${a} to ${b} starts where the line starts`);
        assert.equal(onTable(from + turn, { rx, ry }), `${n[7]} ${n[8]}`, `${a} to ${b} ends where the line ends`);
      }
    }
  });
  it("marks only the two who talk: the one who spoke, and the one who thinks about it", () => {
    const talk = { from: "Questioner", to: "Lead" };
    assert.deepEqual(["Questioner", "Lead", "Referee"].map((k) => voice(k, talk)), ["speaks", "hears", undefined]);
    assert.equal(voice("Lead", null), undefined, "no talk, no cue");
    assert.equal(voice("Lead", { from: "Lead", to: "Lead" }), undefined, "nobody talks to themselves");
  });
  it("fades the old line out when the talk moves on, and keeps a line that stays", () => {
    const a = { from: "Questioner", to: "Lead" }, b = { from: "Lead", to: "Questioner" };
    assert.equal(handOver(a, b), a, "the other way round: the old one fades");
    assert.equal(handOver(a, null), a, "the talk ends: it fades");
    assert.equal(handOver(a, { ...a }), null, "the same two: nothing fades");
    assert.equal(handOver(null, a), null, "the first line only comes in");
  });
  it("is calm: no light runs along the line, the cue only fades and breathes, and stands still for reduced motion", () => {
    const sheet = css.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(sheet, /\.m-run\b/, "nothing travels between the two");
    const talk = /\.m-talk\s*\{([^}]*)\}/.exec(sheet)?.[1] ?? "";
    assert.match(talk, /var\(--m-work\)/, "the line wears the working colour");
    assert.match(talk, /non-scaling-stroke/, "a hairline at any width of the panel");
    const breath = /@keyframes m-voice \{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/.exec(sheet)?.[1] ?? "";
    assert.deepEqual([...new Set([...breath.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]))].sort(), ["opacity", "scale"]);
    const still = [...sheet.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("");
    assert.match(still, /\.m-voice::before\s*\{\s*animation:\s*none/, "no breathing for reduced motion");
  });
});

describe("what moves on its own", () => {
  // In T3 Code the panel shares its window with the chat. A loop that the page has to draw makes the whole window work on every frame.
  const sheet = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body! }));
  it("loops only what the compositor plays by itself", () => {
    const frames = new Map<string, string>();
    for (const m of sheet.matchAll(/@keyframes ([\w-]+) \{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) frames.set(m[1]!, m[2]!);
    const loops = new Set(rules.filter((r) => /animation:[^;]*infinite/.test(r.body)).flatMap((r) => [...r.body.matchAll(/(?:animation:|,)\s*(m-[\w-]+)/g)].map((m) => m[1]!)));
    assert.ok(loops.size >= 5, "finds the loops");
    for (const name of loops) {
      const props = [...(frames.get(name) ?? "").matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]!);
      assert.ok(props.length, `${name} has frames`);
      for (const prop of props) assert.ok(["opacity", "transform", "rotate", "scale", "translate"].includes(prop), `${name} loops ${prop}, which the page draws again on every frame`);
    }
  });
  it("never picks by tag after :has(), which would restyle every such tag when anything changes", () => {
    // Commas inside :has(...) don't part selectors.
    const has = rules.flatMap((r) => r.selector.split(/,(?![^()]*\))/)).filter((s) => s.includes(":has("));
    assert.ok(has.length >= 3, "finds the :has() rules");
    for (const s of has) {
      let after = s.slice(s.indexOf(":has("));
      for (let i = 0; i < 5 && after.includes(":has("); i++) after = after.replace(/:has\((?:[^()]|\([^()]*\))*\)/, "");
      assert.ok(!after.includes(":has("), `${s} can be read`);
      assert.doesNotMatch(after, /(^|[\s>+~])[a-z][a-z0-9]*(?![\w-])/, `${s} picks by tag after :has()`);
    }
  });
});

describe("the word under a name", () => {
  const orb = (state: Orb["state"], verdict: Orb["verdict"] = null) => ({ ...cast(reduceEvents([{ at: t(0), type: "start", goal: "g" }, { at: t(1), type: "said", who: "Lead", model: "m" }] as SwarmEvent[]), null)[0]!, state, verdict });
  it("says in one word what they do", () => {
    assert.deepEqual([orb("working"), orb("retrying"), orb("failed"), orb("stopped"), orb("done"), orb("done", "passed"), orb("done", "wrong"), orb("ghost")].map(word), ["Working", "Fixing", "Failed", "Stopped", "Done", "Checked", "Didn't hold", ""]);
  });
});

describe("notes from earlier runs", () => {
  it("shows each note once, however many AIs got it", () => {
    const got = (who: string, ...notes: string[]) => ({ who, notes, found: [] });
    assert.deepEqual(notesOnce([got("The council", "- [decided] Keep it"), got("One", "- [watch out, n_66ee] Mind the gap"), got("Two", "- [watch out, n_66ee] Mind the gap", "- [decided] Keep it")]), [
      { note: "[decided] Keep it", who: ["The council", "Two"] },
      { note: "[watch out] Mind the gap", who: ["One", "Two"] },
    ]);
  });
});

describe("what comes from an older or newer server", () => {
  const read = (...all: unknown[]) => reduceEvents([{ at: t(0), type: "start", goal: "g" }, ...all].map(tidy).filter((e) => e !== null));
  it("leaves out what it doesn't know, and what lacks its point", () => {
    assert.deepEqual([null, "x", {}, { type: "novel" }, { type: "toString" }, { type: "said" }, { type: "thinking", who: 3 }, { type: "job" }].map(tidy), Array(8).fill(null));
  });
  it("draws a run from half an event of each kind", () => {
    const types = ["phase", "said", "thinking", "debate", "question", "plan", "job", "gate", "checks", "thread", "saved", "recall", "steer", "reply", "rule", "wait", "resumed", "simple", "report", "end"];
    const half = types.map((type) => ({ type, who: "Lead", from: "Lead", to: "all", id: "q", job: "j", name: "g", text: "x", step: "s", thread: "t", state: "odd", phase: "odd", file: "report", lanes: [null, {}], checks: "no", results: [null, {}], why: 1 }));
    const run = read(...half), all = half.map(tidy).filter((e) => e !== null);
    assert.equal(all.length, types.length);
    for (const e of all) plainLine(e);
    recordOf(run, all); milestones(run); progress(run); talking(run); cast(run, null);
    assert.equal(headline(run, false).title, "Stopped");
  });
  it("reads an answer without its parts, and a verdict it doesn't know as not confirmed", () => {
    const run = read({ type: "end", ok: true, answer: { decision: "Use A", claims: [{ text: "It is fast", state: "novel" }] } });
    assert.equal(run.endedAt, t(0));
    assert.equal(run.end?.answer?.claims[0]?.state, "unsure");
    assert.match(asText(run.end!.answer!), /Use A/);
    assert.equal(tidy({ type: "end", answer: {} })?.type === "end" && read({ type: "end", answer: {} }).end?.answer, undefined);
  });
});

describe("what a model's number is made of", () => {
  const agent = (who: string, model: string, usd: number | null, tokens = 1000) => ({ who, model, usd, tokens, cached: 0, missing: 0, context: null });
  it("adds up the models itself when the server only counts AIs", () => {
    const s = tidySpend({ agents: [agent("Lead", "a", 1), agent("Tester", "b", 11), agent("Scout", "a", 2)], total: { tokens: 3000, usd: 14 } })!;
    assert.deepEqual(s.models.map((m) => [m.model, m.used, m.usd]), [["b", 1, 11], ["a", 2, 3]]);
    assert.deepEqual([s.total.priced, s.missing], [true, 0]);
    assert.equal(tidySpend(null), null);
    assert.deepEqual(tidySpend({})!.models, []);
  });
  it("names the dearest, and puts the small ones together", () => {
    const s = tidySpend({ agents: [...Array(9)].map((_, i) => agent(`Task ${i}`, "a", i)) })!;
    const who = whoUsed(s, "a", 3);
    assert.deepEqual(who.map((w) => [w.who, w.usd]), [["Task 8", 8], ["Task 7", 7], ["Task 6", 6], ["6 others", 15]]);
    assert.deepEqual(whoUsed(s, "b"), []);
  });
});

describe("the seats on the stage", () => {
  const look = (n: number, stage: string) => {
    const run = reduceEvents(crowd(n, stage) as SwarmEvent[]), orbs = cast(run, null);
    return { orbs, run, scene: arrange(orbs, run.mode) };
  };
  const all = [1, 2, 3, 4, 5, 6, 7, 10, 12, 18, 25, 33, 40, 60].flatMap((n) => ["build", "late", "over"].map((stage) => ({ n, stage, ...look(n, stage) })));
  const who = (o: Orb) => o.state !== "ghost" && o.state !== "part";

  it("count everybody, and drop nobody", () => {
    for (const { n, stage, orbs, scene } of all) {
      assert.equal(orbs.filter(who).length, n, `${n} ${stage}`);
      assert.equal(scene.at.size + scene.more.reduce((k, m) => k + m.count, 0), orbs.length, `${n} ${stage}`);
    }
  });
  it("leave room for every logo, name and team, off the dial and inside the stage", () => {
    for (const { n, stage, orbs, scene } of all) {
      const seats = orbs.filter((o) => !o.boss && scene.at.has(o.key));
      const box = seats.flatMap((o) => {
        const p = scene.at.get(o.key)!, h = p.size / 2, w = scene.wide / 2;
        const logo = { of: o.key, l: p.x - h, r: p.x + h, t: p.y - h, b: p.y + h };
        const name = { of: o.key, l: p.x - w, r: p.x + w, t: p.y + h + GAP, b: p.y + h + GAP + NAME_HIGH };
        const team = [...[...scene.at].filter(([k]) => orbs.find((x) => x.key === k)?.boss === o.key).map(([, q]) => q), ...scene.more.filter((m) => m.boss === o.key)];
        const xs = team.map((q) => q.x), y = p.y + crewDrop(p.size);
        team.forEach((q) => assert.ok(Math.abs(q.y - y) < 0.01, `${n} ${stage}: ${o.key}'s team sits in one row under the name`));
        const row = team.length ? [{ of: o.key, l: Math.min(...xs) - SMALL / 2, r: Math.max(...xs) + SMALL / 2, t: y - SMALL / 2, b: y + SMALL / 2 }] : [];
        row.forEach((b) => assert.ok(b.r - b.l <= scene.wide + 0.01, `${n} ${stage}: ${o.key}'s row fits under the name`));
        return [logo, name, ...row];
      });
      for (const a of box) {
        const dx = Math.max(a.l - 50, 0, 50 - a.r), dy = Math.max(a.t - 50, 0, 50 - a.b);
        assert.ok(Math.hypot(dx, dy) >= scene.ring + 1, `${n} ${stage}: ${a.of} is off the dial`);
        assert.ok(a.l >= 0 && a.r <= 100 && a.t >= 50 - scene.top && a.b <= 50 - scene.top + scene.tall, `${n} ${stage}: ${a.of} is inside ${JSON.stringify(a)} ${scene.top} ${scene.tall} ${scene.wide}`);
        for (const b of box) assert.ok(a.of === b.of || a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t, `${n} ${stage}: ${a.of} and ${b.of}`);
      }
    }
  });
  it("sit evenly round a true circle, the Lead on top and in a plan the Questioner next to them", () => {
    for (const n of [1, 2, 3, 4, 5, 6, 7]) {
      const { orbs, scene } = look(n, "build"), seated = orbs.filter((o) => !o.boss);
      assert.equal(scene.orbit.rx, scene.orbit.ry);
      const hour = (key: string) => { const p = scene.at.get(key)!; return ((Math.atan2(p.x - 50, -(p.y - 50)) / Math.PI) * 6 + 12) % 12; };
      const hours = seated.map((o) => hour(o.key)).toSorted((a, b) => a - b);
      hours.forEach((h, i) => assert.ok(Math.abs(h - (i * 12) / seated.length) < 0.01, `${n}: ${hours}`));
      if (n >= 2) assert.ok(hour("Lead") < 0.01, `${n}: Lead on top`);
    }
  });
  it("keep their order round the table, and the stage its height, while people join a build", () => {
    for (const n of [12, 25, 40]) {
      const events = crowd(n, "over") as SwarmEvent[];
      let was: string[] = [];
      events.forEach((_, i) => {
        const run = reduceEvents(events.slice(0, i + 1)), orbs = cast(run, null), now = arrange(orbs, run.mode);
        const round = orbs.filter((o) => !o.boss && now.at.has(o.key)).map((o) => { const p = now.at.get(o.key)!; return { key: o.key, a: (Math.atan2(p.x - 50, -(p.y - 50)) + 2 * Math.PI) % (2 * Math.PI) }; }).toSorted((a, b) => a.a - b.a).map((x) => x.key);
        const kept = was.filter((k) => round.includes(k));
        assert.deepEqual(round.filter((k) => kept.includes(k)), kept, `${n}: the order changed at ${events[i]!.type}`);
        was = round;
      });
    }
  });
  it("show everyone who is at work first, when a part is too big", () => {
    const tasks = [...Array(60)].map((_, i) => ({ id: `t${i}`, title: `Task ${i}` }));
    const job = (i: number, state: string): SwarmEvent => ({ at: t(i + 3), type: "job", job: `t${i}`, lane: "a", label: `Task ${i}`, state });
    const orbs = cast(reduceEvents([{ at: t(0), type: "start", goal: "g" }, { at: t(1), type: "plan", lanes: [{ id: "a", tasks }] }, { at: t(2), type: "phase", phase: "build" }, ...[50, 51, 52].map((i) => job(i, "working")), ...[3, 4].map((i) => job(i, "done"))]), null);
    const scene = arrange(orbs, "build"), seen = orbs.filter((o) => scene.at.has(o.key));
    assert.deepEqual(seen.filter((o) => o.boss).map((o) => o.state), ["working", "working", "working"]);
    assert.equal(seen.length + scene.more[0]!.count, 61);
  });
  it("lets those who are finished step back, but not who leads or talks", () => {
    const { orbs } = look(25, "build"), quiet = (key: string) => orbs.find((o) => o.key === key)!.quiet;
    assert.deepEqual(["Questioner", "Scout", "Harsh test writer", "Email manager", "t0", "t16"].map(quiet), [true, true, false, false, true, false]);
    assert.ok(look(25, "over").orbs.every((o) => !o.quiet));
  });
});

describe("the roles since 0.3.16", () => {
  const start = (mode: string): SwarmEvent => ({ at: t(0), type: "start", mode, goal: "g" });
  const said = (n: number, who: string): SwarmEvent => ({ at: t(n), type: "said", who, model: "m", plain: `${who} spoke.` });
  it("tell the same story under the new names as under the old ones", () => {
    const labels = (helper: string, checker: string) => {
      const run = reduceEvents([start("plan"), said(1, "Questioner"), said(2, helper), said(3, "Lead"), said(4, checker)]);
      return milestones(run).map((m) => [m.label, m.state, /spoke/.test(stepNote(m, run, []))]);
    };
    assert.deepEqual(labels("Helper", "Checker"), labels("Scout", "Referee"));
    assert.deepEqual(labels("Helper", "Checker").find(([l]) => l === "Tested by another AI"), ["Tested by another AI", "done", true]);
  });
  it("give the Helper who looks things up and the Checker a seat, and those who try things out a place under the Lead", () => {
    const run = { ...reduceEvents([start("build"), { at: t(1), type: "plan", lanes: [{ id: "a", title: "API", tasks: [] }] }, said(2, "Lead"), said(3, "Helper"), said(4, "Checker"), said(5, "Helper 1")]), team: ["Helper", "Checker"] };
    const orbs = cast(run, null), at = (key: string) => orbs.filter((o) => o.key === key).map((o) => [o.boss, o.state]);
    assert.deepEqual([at("Helper"), at("Checker"), at("Helper 1"), at("part a")], [[[null, "done"]], [[null, "done"]], [["Lead", "done"]], [[null, "part"]]]);
    assert.match(orbs.find((o) => o.key === "Checker")!.doing, /hidden tests/);
  });
  it("show the Questioner talking with the Checker when he comes back", () => {
    const thinks = (who: string, step: string) => talking(reduceEvents([start("build"), { at: t(1), type: "thinking", who, step }]));
    assert.deepEqual(thinks("Judge", "stuck answer build2 1"), { from: "Questioner", to: "Judge" });
    assert.deepEqual(thinks("Checker", "stuck answer review1 1"), { from: "Questioner", to: "Checker" });
    assert.deepEqual(thinks("Questioner", "stuck build2 1"), { from: "Judge", to: "Questioner" });
    assert.deepEqual(thinks("Questioner", "stuck review1 1"), { from: "Checker", to: "Questioner" });
  });
});

describe("the team", () => {
  it("calls a model free only when it did something, not while nobody has counted it yet", () => {
    const a = { model: "g:neon", used: 1, tokens: 0, cached: 0, usd: 0, missing: 0 };
    assert.deepEqual([valueOf(a), valueOf({ ...a, tokens: 9 }), valueOf({ ...a, missing: 1 })], ["not counted yet", "free", "not counted"]);
  });

  const said = (n: number, who: string, model = "m"): SwarmEvent => ({ at: t(n), type: "said", who, model });
  const job = (n: number, id: string, lane: string | undefined, label: string, state: string, model = "m"): SwarmEvent => ({ at: t(n), type: "job", job: id, ...(lane && { lane }), label, state, model });
  const spent = (who: string, model: string, usd: number | null, missing = 0) => ({ who, model, usd, tokens: missing ? 0 : 1000, cached: 0, missing, context: null });
  const all: SwarmEvent[] = [
    { at: t(0), type: "start", goal: "g" },
    { at: t(1), type: "thinking", who: "Lead" },
    { at: t(1), type: "plan", lanes: [{ id: "a", title: "API" }, { id: "b", title: "Screens" }] },
    ...["Lead", "Questioner", "Referee", "Reviewer", "Judge", "Scout", "Dispatcher", "Helper 1", "Harsh test writer", "API manager", "Somebody new"].map((who, i) => said(i + 5, who)),
    ...[...Array(20)].map((_, i) => job(20, `j${i}`, i % 2 ? "a" : "b", `Job ${i}`, i === 18 ? "working" : "done")),
    job(21, "try 1.1", "council", "Attempt 1.1", "done"), job(22, "fix", "council", "Fix failing checks", "done"), job(23, "z", "old", "A stray", "done"),
  ];
  const run = reduceEvents(all), everyone = mates(run, all), groups = teamOf(run, everyone);
  it("has everybody in exactly one group, and no empty one", () => {
    const placed = groups.flatMap((g) => g.mates.map((m) => m.key));
    assert.equal(everyone.length, 11 + 23);
    assert.deepEqual(placed.toSorted(), everyone.map((m) => m.key).toSorted());
    assert.equal(new Set(placed).size, placed.length);
    assert.ok(groups.every((g) => g.mates.length));
    assert.deepEqual(groups.map((g) => [g.title, g.mates.length]), [["Decides", 1], ["Asks and checks", 4], ["Looks up", 1], ["Tries things out", 2], ["Tests", 1], ["Chores", 2], ["API", 11], ["Screens", 10], ["old", 1], ["Joins and repairs", 1]]);
    assert.equal(groups.find((g) => g.title === "API")!.mates[0]!.name, "Manager");
  });
  it("keeps those who lead, work or failed in sight when a group is folded, and leaves no hole in a row", () => {
    const screens = groups.find((g) => g.title === "Screens")!;
    assert.deepEqual(upFront(screens.mates, 3).map((m) => m.key), ["j0", "j2", "j18"]);
    assert.deepEqual(widths(groups.slice(0, 5), 4).map(({ group, wide }) => [group.title, wide]), [["Decides", 1], ["Looks up", 1], ["Tries things out", 2], ["Asks and checks", 4], ["Tests", 4]]);
  });
  it("puts the Wildcard with those who try things out", () => {
    const groupsWith = (...who: string[]) => { const events = [{ at: t(0), type: "start", goal: "g" }, ...who.map((w, i) => said(i + 1, w))] as SwarmEvent[], r = reduceEvents(events); return teamOf(r, mates(r, events)).map((g) => [g.title, g.mates.map((m) => m.key)]); };
    assert.deepEqual(groupsWith("Wildcard", "Helper 1").at(-1), ["Tries things out", ["Wildcard", "Helper 1"]]);
  });
  it("knows how long they thought", () => assert.equal(everyone.find((m) => m.key === "Lead")?.seconds, 4));
  it("remembers who was cut off when the run stopped, and who only wrote the ending", () => {
    const ended: SwarmEvent[] = [{ at: t(0), type: "start" }, { at: t(1), type: "thinking", who: "Lead", model: "m" }, job(2, "x", undefined, "Login", "working"), { at: t(3), type: "end", ok: false }, { at: t(4), type: "simple", answer: "It stopped." }];
    const r = reduceEvents(ended);
    assert.deepEqual(mates(r, ended).map((m) => [m.name, m.state]), [["Lead", "stopped"], ["Explainer", "done"], ["Login", "stopped"]]);
    assert.deepEqual(teamOf(r, mates(r, ended)).map((g) => g.title), ["Decides", "Chores", "Builds"]);
  });
  it("gives each count to the one it belongs to, also by a job's name and after another model took over", () => {
    const events: SwarmEvent[] = [{ at: t(0), type: "start" }, said(1, "Lead", "a"), job(2, "j1", "x", "Login", "done", "a"), job(2, "j2", "y", "Login", "done", "b"), job(2, "j3", "x", "Mail", "done", "a"), job(2, "j4", "y", "Mail", "done", "a")];
    const spend = tidySpend({ agents: [spent("Lead", "a", 2), spent("Lead", "b", 1), spent("Login", "a", 3), spent("Login", "b", null), spent("Mail", "a", 9), spent("Explainer", "c", 0), spent("Helper", "c", 1, 2)] })!;
    const r = reduceEvents(events), team = mates(r, events, spend), used = usedBy(spend, team);
    assert.deepEqual(team.map((m) => m.key), ["Lead", "j1", "j2", "j3", "j4", "Explainer", "Helper"]);
    assert.deepEqual([...used].map(([key, u]) => [key, u.usd, u.missing]), [["Lead", 3, 0], ["j1", 3, 0], ["j2", null, 0], ["Explainer", 0, 0], ["Helper", 1, 2]], "nobody knows which of the two called Mail it was");
    assert.equal(usedBy(null, team).size, 0);
  });
  it("gives every model a colour of its own", () => {
    const colors = colorsOf(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-4-5", "gemini-4-neon", "kimi-k3", "gpt-5.6-sol", "grok-5", null, null]);
    assert.equal(new Set(colors).size, colors.length);
  });
});

it("says when an earlier job was, short", () => {
  const now = Date.parse("2026-12-16T12:00:00");
  assert.deepEqual([when("2026-12-16T08:05:00", now), when("2026-12-12T08:05:00", now), when("2025-01-02T08:05:00", now), when(null, now), when("odd", now)], ["08:05", "12 Dec", "2 Jan 2025", "", ""]);
});

describe("the library", () => {
  const all = tidyEntries({ entries: [
    { id: "n_3", kind: "experiment", end: "failed", text: "Does the cache help the view projection?", model: "codex:gpt-5.6-sol", files: ["src/camera.ts"], from: ["n_1", "n_gone"] },
    { id: "n_2", kind: "deadend", text: "Mail inside the request", files: null },
    { id: "n_1", kind: "plan", end: "new", text: "Three parts" },
    { id: "n_0", kind: "later-kind", text: "Something" }, { kind: "plan" }, null,
  ] });
  it("mends what an older or newer server sends", () => {
    assert.deepEqual(all.map((e) => [e.id, e.end]), [["n_3", "failed"], ["n_2", "failed"], ["n_1", null], ["n_0", null]]);
    assert.deepEqual([tidyEntries(null), tidyEntries({ entries: "x" })], [[], []]);
  });
  it("sorts them into groups and leaves out the empty ones", () =>
    assert.deepEqual(groupsOf(all).map((g) => [g.name, g.entries.map((e) => e.id)]), [["What didn't", ["n_3", "n_2"]], ["Plans and decisions", ["n_1"]], ["Tests", ["n_3"]]]));
  it("finds by every word, also by file, kind and model", () => {
    const ids = (words: string) => search(all, words).map((e) => e.id);
    assert.deepEqual([ids("projection CAMERA"), ids("test gpt"), ids("projection mail")], [["n_3"], ["n_3"], []]);
  });
  it("knows where an entry came from and where it led", () => {
    assert.deepEqual(linksOf(all[0]!, all).from.map((e) => e.id), ["n_1"]);
    assert.deepEqual(linksOf(all[2]!, all).led.map((e) => e.id), ["n_3"]);
  });
  it("doesn't say the title twice", () => assert.equal(bodyOf(all[2]!, "Three parts\n\nFor: a login"), "For: a login"));
});

describe("a question", () => {
  it("is news once, when it opens on a job seen going; answered ones, old jobs and repeats are not", () => {
    const going = new Set(["r1"]), told = new Set<string>();
    const open = { type: "question", state: "open", id: "q1" };
    assert.equal(newQuestion("r1", open, going, told), "r1 q1");
    told.add("r1 q1");
    assert.equal(newQuestion("r1", open, going, told), null);
    assert.equal(newQuestion("r1", { ...open, state: "answered", id: "q2" }, going, told), null);
    assert.equal(newQuestion("old", { ...open, id: "q3" }, going, told), null);
    assert.equal(newQuestion("r1", { type: "said" }, going, told), null);
  });
  it("says who asks and where things stand, also once it is answered", () => {
    const open = { at: t(1), type: "question", id: "q1", state: "open", title: "Which look?", who: "Lead", context: "Both pages work. The look decides who feels at home." };
    const e = tidy(open), done = tidy({ at: t(2), type: "question", id: "q1", state: "answered", choice: "Calm" });
    assert.ok(e?.type === "question" && done);
    assert.deepEqual([e.who, e.context], [open.who, open.context]);
    assert.deepEqual(reduceEvents([e, done]).questions.map((q) => [q.context, q.open]), [[open.context, false]]);
  });
  it("reads logs without an asker or context, and drops what isn't text", () => {
    for (const odd of [{}, { who: 3, context: { a: 1 } }, { who: "", context: "" }]) {
      const e = tidy({ type: "question", id: "q1", title: "Which?", ...odd });
      assert.ok(e?.type === "question");
      assert.deepEqual([e.who, e.context], [undefined, undefined]);
      assert.equal(reduceEvents([e]).questions[0]?.context, null);
    }
  });
});

describe("the finish", () => {
  const start: SwarmEvent = { at: t(0), type: "start", mode: "plan", goal: "Which one?" };
  const good: SwarmEvent = { at: t(9), type: "end", ok: true, answer: { decision: "Use A.", claims: [{ text: "A is fast", state: "novel" }] } };
  const stopped: SwarmEvent = { at: t(9), type: "end", ok: false, summary: "Stopped from the command line" };
  it("is only for a job seen going on, and only once", () => {
    const going = new Set(["a"]);
    assert.deepEqual([isNewEnd("a", "end", going, []), isNewEnd("a", "end", going, ["a"]), isNewEnd("b", "end", going, []), isNewEnd("a", "said", going, [])], [true, false, false, false]);
  });
  it("cheers what went well, and says calmly what didn't", () => {
    const won = outcomeOf(reduceEvents([start, good])), lost = outcomeOf(reduceEvents([start, stopped]));
    assert.deepEqual([won.title, won.happy, lost.title, lost.happy], ["MnM: Which one?", true, "MnM: Which one?", false]);
    assert.match(won.text, /^Decided\. /);
    assert.match(lost.text, /^Stopped\. /);
  });
  it("needs no notification when the job is in front of you", () => {
    assert.deepEqual([shouldNotify(true, true, false), shouldNotify(true, true, true), shouldNotify(true, false, false), shouldNotify(false, true, false)], [true, false, false, false]);
  });
  it("throws the confetti out of the middle, mostly upwards", () => {
    let n = 0;
    const bits = burst(300, 200, ["red", "blue"], 40, () => (n = (n * 9301 + 49297) % 233280) / 233280);
    assert.equal(bits.length, 40);
    assert.ok(bits.every((b) => b.x === 150 && b.y === 100));
    assert.ok(bits.filter((b) => b.vy < 0).length > 20);
    assert.deepEqual([...new Set(bits.map((b) => b.color))], ["red", "blue"]);
  });
  it("a job that ends in front of you gets it once; an old one, a reload or switching never", () => {
    useInspectorUi.setState({ celebrated: [], open: true, selectedRun: null, finish: { confetti: true, sound: false, notify: false } });
    useInspectorData.setState({ runs: [{ id: "now", startedAt: t(0), goal: "Which one?" }, { id: "old", endedAt: t(1) }], party: null, starting: null });
    seeGoing(useInspectorData.getState().runs);
    onStreamed("old", good);
    assert.equal(useInspectorData.getState().party, null, "an old job");
    onStreamed("now", good);
    const party = useInspectorData.getState().party;
    assert.equal(party?.run, "now");
    useInspectorData.getState().setParty(null);
    onStreamed("now", good);
    assert.equal(useInspectorData.getState().party, null, "only once");
    assert.deepEqual(useInspectorUi.getState().celebrated, ["now"]);
  });
  it("remembers the last 50", () => {
    useInspectorUi.setState({ celebrated: [] });
    for (let i = 0; i < 60; i++) useInspectorUi.getState().celebrate(`r${i}`);
    assert.deepEqual([useInspectorUi.getState().celebrated.length, useInspectorUi.getState().celebrated[0]], [50, "r10"]);
  });
});

describe("a job's name", () => {
  it("is the first words of its goal, never how it stands", () => {
    const names = [
      "Fix one problem in MnM, the project in this folder. Read AGENTS.md first and keep to it.",
      "Make MnM, the project in this folder, better at its job: more correct answers, then faster",
      "Are the changes made since review 2e007c054082 (commits dc1a4c4..HEAD, see notes) free of bugs?",
      "Which one?",
      "## Plan the **next** run\nwith details",
      "",
    ].map(jobName);
    assert.deepEqual(names, ["Fix one problem in MnM…", "Make MnM better at its job", "Are the changes made since review 2e007c054082…", "Which one?", "Plan the next run", ""]);
    assert.ok(names.every((n) => n.length <= 53));
  });
  it("goes on top, and the status under it", () => {
    const ended = reduceEvents([{ at: t(0), type: "start", mode: "build", goal: "Add a dark mode to the settings. Keep it small." }, { at: t(8), type: "phase", phase: "done" }, { at: t(9), type: "end", ok: false }]);
    const top = heading(jobName(ended.goal), headline(ended, false));
    assert.equal(top.title, "Add a dark mode to the settings");
    assert.match(top.sub, /^Needs a look\. /);
    assert.deepEqual(heading("", { title: "Ready", sub: "Your team is waiting." }), { title: "Ready", sub: "Your team is waiting." });
  });
});

describe("who to expect on the stage", () => {
  const start = (mode: "plan" | "build", team: string[]): SwarmEvent => ({ at: t(0), type: "start", mode, goal: "g", team });
  const seated = (events: SwarmEvent[]) => {
    const run = reduceEvents(events), orbs = cast(run, null);
    return { orbs, scene: arrange(orbs, run.mode), state: (k: string) => orbs.find((o) => o.key === k)?.state ?? null };
  };
  const plan = ["Questioner", "Dispatcher", "Lead", "Scout", "Librarian", "Referee"];
  it("seats the whole team from the start, waiting until they work", () => {
    const { orbs, scene, state } = seated([start("plan", plan), { at: t(1), type: "thinking", who: "Questioner", model: "m1" }]);
    assert.deepEqual(orbs.map((o) => o.key).toSorted(), plan.toSorted());
    assert.deepEqual([state("Questioner"), state("Referee"), state("Scout")], ["working", "waiting", "waiting"]);
    assert.equal(scene.at.size, plan.length);
    assert.equal(word(orbs.find((o) => o.key === "Referee")!), "Waiting");
    assert.match(standing(orbs.find((o) => o.key === "Librarian")!), /turn/);
  });
  it("keeps their seat when they start", () => {
    const before = seated([start("plan", plan)]).scene.at.get("Referee");
    const after = seated([start("plan", plan), { at: t(1), type: "thinking", who: "Referee", model: "m2" }]);
    assert.equal(after.state("Referee"), "working");
    assert.deepEqual(after.scene.at.get("Referee"), before);
  });
  it("lets go of who won't come after all, and of everyone who never came once it is over", () => {
    const small = seated([start("build", ["Questioner", "Dispatcher", "Lead", "Scout", "Librarian", "Harsh test writer", "Reviewer", "Referee"]), { at: t(1), type: "phase", phase: "plan", size: "small", skip: ["Scout", "Librarian", "Referee"] }]);
    assert.deepEqual([small.state("Scout"), small.state("Referee"), small.state("Reviewer")], [null, null, "waiting"]);
    const over = seated([start("plan", plan), { at: t(1), type: "said", who: "Lead", model: "m1" }, { at: t(9), type: "end", ok: true }]);
    assert.deepEqual(over.orbs.map((o) => o.key), ["Lead"]);
  });
  it("adds nobody to a run from an older version that named no team", () => {
    assert.deepEqual(seated([{ at: t(0), type: "start", mode: "plan", goal: "g" }]).orbs, []);
  });
  it("gives every role of a full build a seat of its own next to four parts", () => {
    const lanes = ["a", "b", "c", "d"].map((id) => ({ id, title: id.toUpperCase(), tasks: [{ id: `${id}1`, title: `${id} one` }] }));
    const team = ["Questioner", "Dispatcher", "Lead", "Wildcard", "Scout", "Librarian", "Harsh test writer", "Reviewer", "Referee"];
    const { orbs, scene } = seated([start("build", team), { at: t(1), type: "plan", lanes }]);
    const bosses = orbs.filter((o) => !o.boss).map((o) => scene.at.get(o.key)!);
    assert.equal(bosses.length, team.length + 4);
    for (const a of bosses) for (const b of bosses) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.size, "no two seats on top of each other");
  });
  it("seats the Wildcard at a plan's table, next to the Questioner", () => {
    const { orbs, scene, state } = seated([start("plan", [...plan, "Wildcard"])]);
    assert.equal(state("Wildcard"), "waiting");
    assert.equal(orbs.find((o) => o.key === "Wildcard")!.doing, "Proposes a bold alternative");
    assert.equal(scene.at.size, orbs.length);
  });
});

describe("the Wildcard in Settings", () => {
  it("is a step of plans and builds, recommended, with its own switch and one line", () => {
    const part = PARTS.find((p) => p.name === "Wildcard")!;
    assert.ok(!part.onlyBuild && part.recommended && part.says);
    assert.match(part.info.text, /^Recommended\./);
    assert.deepEqual([part.set(false), part.get({ wildcard: false }), part.get({ wildcard: true })], [{ wildcard: false }, false, true]);
  });
  it("suggests Gemini Neon only when it is there, and only for the Wildcard", () => {
    const neon = [{ id: "codex:gpt-5.6-sol" }, { id: "antigravity:gemini-4-neon" }];
    assert.equal(picksNote("wildcard", neon), `MnM picks · suggests ${modelName("antigravity:gemini-4-neon")} (medium)`);
    assert.deepEqual([picksNote("wildcard", neon.slice(0, 1)), picksNote("wildcard", []), picksNote("explainer", neon)], ["MnM picks who", "MnM picks who", "MnM picks who"]);
  });
});

describe("checks and failures in plain words", () => {
  const gate = (n: number, ok: boolean, results: object[], problem?: string): SwarmEvent =>
    ({ at: t(100 + n), type: "gate", name: n ? `build${n}` : "build", ok, results, ...(problem && { problem }) }) as SwarmEvent;
  const events: SwarmEvent[] = [
    { at: t(1), type: "job", job: "a1", lane: "mail", label: "Send mail", state: "retrying", step: "a1 0", checks: [{ name: "lint", ok: true }, { name: "test", ok: false }], text: "### test failed\nThese are new since this work started:\ntest_mail_goes (tests.test_mail.TestMail.test_mail_goes)\n\n> npm test\nfail 1" },
    { at: t(2), type: "job", job: "a1", lane: "mail", label: "Send mail", state: "done", step: "a1 1", checks: [{ name: "test", ok: true }], text: "The mail now goes out **twice** at most. Then it stops." },
    gate(0, false, [
      { name: "lint", ok: true, cmd: "npm run lint" }, { name: "lint", ok: false, known: true, cmd: "ruff check ." },
      { name: "test", ok: false, cmd: "npm test", failing: ["tests.test_reset.TestReset.test_link_expires"], counts: { passed: 46, failed: 2 } },
      { name: "harsh tests", ok: false, cmd: "node --test tests/evil", failing: ["tests/evil/p3-link-reused.test.mjs"], counts: { passed: 8, failed: 1 } },
    ], "### test failed (npm test)\nThese are new since this work started:\ntest_link_expires (tests.test_reset.TestReset.test_link_expires)\n\nlog here"),
    gate(1, true, [
      { name: "lint", ok: true, reused: true, cmd: "npm run lint" }, { name: "test", ok: true, cmd: "npm test", counts: { passed: 48, failed: 0 } },
      { name: "harsh tests", ok: true, cmd: "node --test tests/evil", excused: ["tests/evil/p3-link-reused.test.mjs"], counts: { passed: 9, failed: 0 } },
    ]),
  ];

  it("turns test ids into words, and keeps where they are", () => {
    const r = (id: string) => { const x = readable(id); return [x.text, x.where]; };
    assert.deepEqual(r("tests.test_skill_files.TestSkillFiles.test_the_map_names_every_file"), ["The map names every file", "skill files tests"]);
    assert.deepEqual(r("test_link_expires (tests.test_reset.TestReset.test_link_expires)"), ["Link expires", "reset tests"]);
    assert.deepEqual(r("tests/test_a.py::TestA::test_saves_twice[big]"), ["Saves twice (big)", "tests/test_a.py"]);
    assert.deepEqual(r("tests/evil/p11-swarm-redo-drops.test.mjs"), ["Swarm redo drops", "tests/evil/p11-swarm-redo-drops.test.mjs"]);
    assert.deepEqual(r("TestLinkExpires"), ["Link expires", ""]);
    assert.deepEqual(r("src/a.ts: 'x' is never used (2)"), ["'x' is never used", "src/a.ts"]);
    assert.deepEqual(r("the plan doesn't wait for the checks"), ["The plan doesn't wait for the checks", ""]);
  });

  it("says that a mod's check could not run, and takes it neither for a pass nor for an old failure", () => {
    const p = proofOf([gate(0, true, [{ name: "test", ok: true }, { name: "quant: honest", ok: false, known: true, broken: true, said: "It printed nothing" }])]);
    assert.deepEqual(p.checks.map((c) => [c.outcome, headlineOf(c)]), [["passed", "All pass"], ["broken", "Could not run"]]);
    assert.match(p.summary, /Not all of these could: other checks/);
  });
  it("groups the checks by kind, with the latest result on the whole work and every round", () => {
    const p = proofOf(events);
    assert.deepEqual(p.checks.map((c) => [c.kind, c.outcome, c.rounds.join(" ")]), [["tests", "passed", "failed passed"], ["hidden", "passed", "failed passed"], ["lint", "passed", "known passed"]]);
    assert.deepEqual([p.rounds, p.tally], [2, [{ passed: 1, failed: 2 }, { passed: 3, failed: 0 }]]);
    assert.deepEqual(p.checks.map(headlineOf), ["All 48 tests pass", "All 9 hidden tests pass", "No problems found"]);
    assert.deepEqual(p.checks[1]!.excused.map((x) => x.text), ["Link reused"]);
    assert.match(ranLine(p.checks[2]!), /didn't run again/);
    assert.match(p.summary, /^Everything passed on the finished work\. It took 2 rounds/);
    assert.deepEqual(p.parts, [{ label: "Send mail", tries: ["failed", "passed"] }]);
    const first = proofOf(events.slice(0, 3));
    assert.deepEqual(first.checks.map(headlineOf), ["46 of 48 tests pass", "8 of 9 hidden tests pass", "Failed before this work too"]);
    assert.equal(first.summary, "2 of 3 kinds of check still fail at the end: tests and hidden tests.");
    assert.equal(proofOf([]).summary, "Nothing was checked on the whole work yet.");
  });

  it("says what a failure means first, with readable names, and keeps the log apart", () => {
    const r = recordOf(reduceEvents(events), events);
    const [part, round] = r.failures.map(explain);
    assert.deepEqual([r.failures[0]!.fixed, r.failures[1]!.fixed, r.failures[1]!.what], [true, true, "Checks on the finished work, round 1"]);
    assert.match(part!.lead, /^The first try at this part didn't pass its checks/);
    assert.deepEqual(part!.names.map((n) => n.text), ["Mail goes"]);
    assert.equal(part!.log, "Tests:\n> npm test\nfail 1");
    assert.match(round!.lead, /^Some of the project's tests failed\. The team fixed it in a later round\./);
    assert.deepEqual(round!.names.map((n) => n.text), ["Link expires", "Link reused"]);
    assert.equal(explain({ what: "x", why: "Blocked: the port is taken.", from: "part" }).text, "Blocked: the port is taken.");
    assert.deepEqual(explain({ what: "x", why: "tests/evil/p2-a-b.test.mjs: it asks too much", from: "dropped" }).names.map((n) => n.text), ["A b"]);
    assert.deepEqual(sections("no headings here"), []);
  });

  it("reads the markdown AIs write, without letting HTML through", () => {
    assert.deepEqual(blocksOf("## Done\nIt works\nnow.\n\n- one\n- two\n```\n<b>x</b>\n```"), [
      { kind: "head", text: "Done" }, { kind: "para", text: "It works now." }, { kind: "list", items: ["one", "two"], numbered: false }, { kind: "code", text: "<b>x</b>" },
    ]);
  });

  it("says in one line what each step did", () => {
    const plan: SwarmEvent = { at: t(0), type: "plan", lanes: [{ id: "mail", title: "Email", tasks: [{ id: "a1", title: "Mail goes out" }] }] };
    const all = [{ at: t(0), type: "start", goal: "g" } as SwarmEvent, plan, ...events];
    const run = reduceEvents(all), steps = milestones(run);
    const note = (label: string) => stepNote(steps.find((s) => s.label === label)!, run, all);
    assert.equal(note("Plan made"), "The Lead split the work into one part: Email.");
    assert.match(note("Mail goes out"), /built it, on try 2\. The mail now goes out twice at most\.$/);
    assert.equal(firstSentence("### Head\n- **Bold** move. More."), "Bold move.");
  });

  it("explains each kind of library entry and counts how they ended", () => {
    const all = tidyEntries({ entries: [{ id: "1", kind: "deadend", text: "a" }, { id: "2", kind: "result", end: "works", text: "b" }, { id: "3", kind: "x", end: "works", text: "c" }] });
    assert.deepEqual(endsOf(all), [{ end: "works", n: 2 }, { end: "failed", n: 1 }]);
    assert.match(kindAbout(all[0]!), /didn't work/);
  });
});

describe("a new panel comes in by itself", () => {
  const at = (still: number, more: Partial<Parameters<typeof idle>[0]> = {}) => idle({ now: 1e9, lastInput: 1e9 - still, focused: true, composing: false, pressed: false, ...more });
  it("only when nobody types, clicks or drags", () => {
    assert.equal(at(QUIET_MS - 1), false, "a pause to think is no pause");
    assert.equal(at(QUIET_MS), true);
    assert.equal(at(QUIET_MS * 5, { composing: true }), false, "halfway through a word in another script");
    assert.equal(at(QUIET_MS * 5, { pressed: true }), false, "halfway through a drag");
  });
  it("sooner while the user is in another window", () => {
    assert.equal(at(AWAY_MS, { focused: false }), true);
    assert.equal(at(AWAY_MS - 1, { focused: false }), false, "just switched away, maybe to copy something back");
  });
});

describe("the words on the stage", () => {
  it("shortens a long name at a word, and a long role to its usual name", () => {
    assert.deepEqual([shorten("Point Questioner at the stage", 14), shorten("Harsh test writer", 10), shorten("API manager", 10), shorten("Lead", 10)], ["Point…", "Tester", "API", "Lead"]);
    const title = "Hard deadline safety for two solvers";
    assert.deepEqual([tagOf(title, "part 3-deadlines", 12), tagOf("Core", "part 1-core-code", 12), tagOf("Lead", "Lead", 12)], ["Deadlines", "Core", "Lead"]);
    const run = reduceEvents([{ at: "2026-12-23T10:00:00Z", type: "cards", who: "Librarian", model: "a:b", plain: "Summed up." }] as unknown as SwarmEvent[]);
    assert.deepEqual(run.said.map((s) => [s.who, s.quiet]), [["Librarian", true]], "who only filled the library was there too");
  });
});

describe("Show & Tell", () => {
  const report = (n: number, file: string, final: boolean, title = file) => ({ at: t(n), type: "report", file, path: `/r/${file}.md`, title, final }) as SwarmEvent;
  const node = (id: string, label = id): FlowNode => ({ id, label, state: "plain" });
  const ids = (rows: FlowNode[][]) => rows.map((r) => r.map((n) => n.id).join(" "));

  it("keeps one entry for each report, and a later one takes the place of the same file", () => {
    const s = reduceEvents([report(1, "step-1-plan", false), report(2, "step-2-build", false), report(3, "step-1-plan", false, "again")]);
    assert.deepEqual(s.reports, [{ file: "step-1-plan", path: "/r/step-1-plan.md", title: "again", final: false, at: t(3) }, { file: "step-2-build", path: "/r/step-2-build.md", title: "step-2-build", final: false, at: t(2) }]);
    assert.equal(newest(s.reports)?.file, "step-1-plan", "the latest");
    assert.equal(newest(reduceEvents([report(1, "report", true), report(2, "step-1-plan", false)]).reports)?.file, "report", "the final one first");
    assert.equal(newest([]), null);
    assert.equal(tidy({ type: "report", final: true }), null, "a report needs its file");
    assert.equal(plainLine(report(1, "report", true)), "The report is ready.");
  });
  it("doesn't show plain words that were only written for the report", () => {
    const simple = { at: t(1), type: "simple", answer: "It works" } as const;
    assert.equal(reduceEvents([simple]).simple?.answer, "It works");
    assert.deepEqual([reduceEvents([{ ...simple, only: "report" }])].map((s) => [s.simple, s.simpleTries]), [[null, 0]]);
  });

  it("mends or drops odd blocks, and keeps the words on the arrows", () => {
    for (const v of [null, 3, "x", [], {}, { blocks: "no" }]) assert.equal(tidyReport(v), null);
    const r = tidyReport({
      title: "Login", ok: "yes", final: true, blocks: [
        null, { kind: "film", title: "New" }, { kind: "text", title: "Empty", items: [] }, { kind: "details", items: [{ title: "Run", lines: ["r1", null] }, { title: "None" }] },
        { kind: "flow", title: "Why", nodes: [{ id: "b", label: "Before: shut", state: "plain" }, { id: "n", label: "Now: open", state: "great" }, { label: "nobody" }, { id: "n", label: "twice" }], edges: [{ from: "b", to: "n", label: "People were locked out." }, { from: "b", to: "gone", label: "x" }, 7] },
        { kind: "bars", title: "Cost", unit: "dollars", items: [{ label: "a", value: null, say: "price unknown" }, { label: "b", value: 2 }, { label: "c", value: Infinity }, { label: "d", value: 1, of: 4, say: "1 of 4" }] },
        { kind: "table", title: "Checks", head: ["Check", "End"], rows: [["Types"], "odd", ["Tests", "ok"]] },
      ],
    })!;
    assert.deepEqual([r.ok, r.final, r.file, r.verdict], [null, true, "report", ""]);
    assert.deepEqual(r.blocks, [
      { kind: "flow", title: "Why", nodes: [{ id: "b", label: "Before: shut", state: "plain" }, { id: "n", label: "Now: open", state: "plain" }], edges: [{ from: "b", to: "n", label: "People were locked out." }] },
      { kind: "bars", title: "Cost", unit: "dollars", items: [{ label: "a", value: 0, say: "price unknown" }, { label: "b", value: 2, say: "2 dollars" }, { label: "d", value: 1, of: 4, say: "1 of 4" }] },
      { kind: "table", title: "Checks", head: ["Check", "End"], rows: [["Types", ""], ["Tests", "ok"]] },
      { kind: "details", title: "Technical details", items: [{ title: "Run", lines: ["r1"] }] },
    ]);
  });
  it("never shows a verdict with a gap as all good", () => {
    const of = (ok: boolean | null, verdict: string) => verdictState({ ok, verdict });
    assert.deepEqual([of(true, "Done, and it passed every check"), of(true, "Done, but not everything could be checked"), of(true, "Answered, but not everything is confirmed"), of(false, "Not everything works yet"), of(null, "Still working")], ["ok", "unsure", "unsure", "bad", "plain"]);
  });

  it("puts each box under the last one that leads to it, also in a circle or with an unknown edge", () => {
    const all = ["a", "b", "c", "d"].map((id) => node(id));
    assert.deepEqual(ids(layers(all, [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "b", to: "d" }, { from: "c", to: "d" }, { from: "a", to: "d" }])), ["a", "b c", "d"]);
    assert.deepEqual(ids(layers(all, [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }, { from: "c", to: "d" }, { from: "d", to: "d" }, { from: "gone", to: "a" }])), ["a", "b", "c", "d"]);
    assert.deepEqual(layers([], []), []);
  });
  it("keeps every Before with its Now, and puts boxes without arrows together", () => {
    const all = ["b1", "n1", "b2", "n2", "x", "y"].map((id) => node(id)), edges = [{ from: "b1", to: "n1", label: "Why one." }, { from: "b2", to: "n2", label: "Why two." }];
    assert.deepEqual(pictures(all, edges).map(ids), [["b1", "n1"], ["b2", "n2"], ["x y"]]);
    assert.deepEqual(wordsInto(all[1]!, [all[0]!], all, edges), ["Why one."]);
  });
  it("says where an arrow comes from when the row above doesn't show it", () => {
    const all = [node("a", "Login"), node("b", "Reset"), node("c", "Form")];
    assert.deepEqual(wordsInto(all[2]!, all.slice(0, 2), all, [{ from: "a", to: "c" }, { from: "b", to: "c" }]), []);
    assert.deepEqual(wordsInto(all[2]!, all.slice(0, 2), all, [{ from: "a", to: "c" }]), ["After Login"]);
    assert.deepEqual(wordsInto(all[2]!, all.slice(0, 2), all, [{ from: "a", to: "c", label: "It needs it." }, { from: "b", to: "c" }]), ["Login: It needs it."], "Reset is in the row above, and needs no words");
  });
});

describe("the failure mark on a seat", () => {
  it("is styled by one rule only, so nothing else can paint it green", () => {
    assert.equal(css.match(/^\.m-sign \{/gm)?.length, 1);
  });
});

describe("mods", () => {
  const of = (m: object) => tidyMods({ mods: [{ id: "a", ...m }] })[0]!;
  it("shows beside a job the mods that it used, or that an agent in a chat used just now", () => {
    const now = Date.parse("2026-01-02T12:00:00Z"), at = (h: number) => new Date(now - h * 3600000).toISOString();
    const mods = tidyMods({ mods: [{ id: "a", state: "on", used: { r1: at(30) } }, { id: "b", state: "on", used: { chat: at(0.5) } }, { id: "c", state: "on", used: { chat: at(2), r2: at(1) } }, { id: "d", state: "off", used: { r1: at(0) } }, { id: "e", state: "on", used: 3 }] });
    assert.deepEqual([inUse(mods, "r1", now), inUse(mods, null, now), inUse(mods, "r2", now), inUse(null, "r1", now)].map((l) => l.map((m) => m.id)), [["b", "a"], ["b"], ["b", "c"], []]);
    assert.deepEqual([of({ ask: { why: " x " } }).ask?.by, of({ ask: {} }).ask, of({ official: "yes" }).official], ["Your agent", null, false]);
  });
  it("mends what the server says, and leaves out what has no id", () => {
    assert.deepEqual([undefined, null, {}, { mods: "x" }, { mods: [null, {}, 3] }].map(tidyMods), [[], [], [], [], []]);
    const m = of({ runs: ["node a.mjs", 3, " "], actions: [{ id: "go" }, {}], status: { level: "odd", at: 0 } });
    assert.deepEqual([m.name, m.state, m.runs, m.actions, m.status], ["a", "waiting", ["node a.mjs"], [{ id: "go", label: "go", confirm: "" }], { level: "bad", text: "", at: "1970-01-01T00:00:00.000Z", data: null }]);
  });
  it("counts what waits for the user: a new one and an update", () => {
    assert.equal(modsWaiting(null), 0);
    const { needs } = of({ needs: [{ kind: "key", name: "A", url: "javascript:x", have: false }, { kind: "cli", name: "b", optional: true }, { kind: "odd", name: "c" }, { kind: "mcp", name: "d", have: true }, 3] });
    assert.deepEqual([needs.map((n) => [n.name, n.url]), missing(needs).map((n) => n.name), of({}).needs], [[["A", ""], ["b", ""], ["d", ""]], ["A"], []]);
    assert.equal(modsWaiting(tidyMods({ mods: [{ id: "a" }, { id: "b", state: "on" }, { id: "c", state: "on", update: { version: "2", runs: [] } }, { id: "d", state: "off" }] })), 2);
  });
  it("knows which files the user was shown, of a new one and of an update", () => {
    const m = of({ hash: "h1", from: "a", update: { version: "2", hash: "h2", from: "b", runs: ["node b.mjs"] } });
    assert.deepEqual([m.hash, m.update], ["h1", { version: "2", hash: "h2", from: "b", runs: ["node b.mjs"], needs: [] }]);
  });
  it("mends the library, and takes what it doesn't know for not there", () => {
    assert.deepEqual([null, {}, { mods: 3 }].map(tidyLibrary), [1, 2, 3].map(() => ({ mods: [], why: "" })));
    const { mods, why } = tidyLibrary({ why: " Offline. ", mods: [{}, { id: "a", hash: "h", runs: ["x", 1] }, ...["yes", "older", "other", "odd"].map((have) => ({ id: have, have }))] });
    assert.equal(why, "Offline.");
    assert.deepEqual(mods[0], { id: "a", name: "a", about: "", version: "", runs: ["x"], needs: [], hash: "h", panel: false, skill: false, have: "no" });
    assert.deepEqual(mods.map((m) => m.have), ["no", "yes", "older", "other", "no"]);
  });
  it("says how each one stands", () => {
    const stands = [{ state: "off", status: { level: "bad", text: "x" } }, { state: "waiting" }, { state: "on" }, { state: "on", status: { level: "warn", text: "$21 of $25" } }, { state: "on", status: { level: "ok" } }].map((m) => standOf(of(m)));
    assert.deepEqual(stands.map((s) => `${s.tone}: ${s.text}`), ["off: Off", "warn: Waits for you", "ok: On", "warn: $21 of $25", "ok: All good"]);
  });
  it("takes an icon only when it is an SVG, and fills the sheet only when the mod says so", () => {
    assert.deepEqual([{ icon: "<svg></svg>", app: true }, { icon: "<script>1</script>", app: "yes" }, {}].map((m) => { const { icon, app } = of(m); return [icon, app]; }), [["<svg></svg>", true], [undefined, undefined], [undefined, undefined]]);
  });
  it("offers a check only where something watches", () => {
    const actions = [{ id: "stop", label: "Stop" }];
    assert.deepEqual([{ state: "on", runs: ["w", "s"], actions }, { state: "on", runs: ["s"], actions }, { state: "off", runs: ["w"] }].map((m) => canCheck(of(m))), [true, false, false]);
  });
  it("writes out signs that would hide what a command does", () => {
    assert.equal(plainCommand("node a.mjs\u202e\u200b\r"), "node a.mjs\\u{202e}\\u{200b}\\u{d}");
    assert.equal(plainCommand('node "C:\\ü ber\\a.mjs" --x 1\nnext'), 'node "C:\\ü ber\\a.mjs" --x 1\nnext');
  });
  it("hears only what the contract has, and keeps the height within bounds", () => {
    const { actions } = of({ actions: [{ id: "stop" }] });
    assert.deepEqual([{ type: "mnm-ready" }, { type: "mnm-act", action: "stop" }].map((d) => heard(d, actions)), [{ type: "ready" }, { type: "act", action: "stop" }]);
    for (const d of [null, "mnm-ready", { type: "mnm-act", action: "rm" }, { type: "mnm-act" }, { type: "mnm-height", px: "9" }, { type: "mnm-height", px: NaN }, { type: "x" }]) assert.equal(heard(d, actions), null, JSON.stringify(d));
    assert.deepEqual([-5, 300.2, 1e9].map((px) => heard({ type: "mnm-height", px }, actions)), [LOWEST, 301, HIGHEST].map((px) => ({ type: "height", px })));
    assert.ok(FIRST > LOWEST && FIRST < HIGHEST);
  });
  it("shuts its screen in: no network, a frame in a frame, and nothing in it can break out of the attribute", () => {
    const doc = screenDoc(`<p title="x">a&quot;b</p>"></iframe><script>alert(1)</script>`, "dark");
    const [outer, inner] = doc.split('srcdoc="') as [string, string];
    assert.equal(inner.indexOf('"'), inner.length - '"></iframe>'.length, "the mod's page is one attribute");
    for (const part of [outer, inner]) assert.match(part, /default-src 'none'; script-src 'unsafe-inline'/);
    assert.ok(outer.includes('sandbox="allow-scripts"') && !doc.includes("allow-same-origin"));
    assert.ok(inner.includes("a&amp;quot;b"), "what was written as an entity stays one");
  });
});
