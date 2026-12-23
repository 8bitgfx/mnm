// Tests for Show & Tell: report data, Markdown rendering, file I/O, longStep, tookOf and config setting.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { checkSettings, DEFAULTS } from "../mnm/basics/config.mjs";
import { jsonLines, readText } from "../mnm/basics/files.mjs";
import { longStep, reportOf } from "../mnm/reports/report.mjs";
import { markdown } from "../mnm/reports/reportmd.mjs";
import { note, runFile, took, tookOf } from "../mnm/run/runs.mjs";
import { finalReport, partReport, readReport, reportDir, stepReport } from "../mnm/reports/showtell.mjs";
import { withHome } from "./helpers.mjs";

const T0 = Date.parse("2026-12-18T10:00:00.000Z");
const at = (min) => new Date(T0 + min * 60000).toISOString();

function checkInvariants(rep) {
  assert.ok(rep.blocks.length >= 1, "at least details block");
  assert.equal(rep.blocks.at(-1).kind, "details", "details is last");
  assert.equal(rep.blocks.filter((b) => b.kind === "details").length, 1, "exactly one details block");
  for (const b of rep.blocks) {
    if (b.kind === "flow") {
      assert.ok(b.nodes.length > 0, `non-empty flow: ${b.title}`);
      const ids = new Set();
      for (const n of b.nodes) {
        assert.match(n.id, /^[a-z][a-z0-9]*$/);
        assert.notEqual(n.id, "end");
        assert.ok(!ids.has(n.id), `unique node id ${n.id}`);
        ids.add(n.id);
        assert.ok(["ok", "bad", "unsure", "plain"].includes(n.state));
      }
      for (const e of b.edges) {
        assert.ok(ids.has(e.from), `edge from ${e.from} exists`);
        assert.ok(ids.has(e.to), `edge to ${e.to} exists`);
      }
    }
    if (b.kind === "bars") assert.ok(b.items.length > 0, `non-empty bars: ${b.title}`);
    if (b.kind === "table") assert.ok(b.rows.length > 0, `non-empty table: ${b.title}`);
    if (b.kind === "text") assert.ok(Boolean(b.text) || (b.items?.length ?? 0) > 0, `non-empty text: ${b.title}`);
  }
}

function checkVisualRatio(rep) {
  const beforeDetails = rep.blocks.slice(0, -1);
  const visuals = beforeDetails.filter((b) => b.kind !== "text").length;
  const texts = beforeDetails.filter((b) => b.kind === "text").length;
  assert.ok(visuals >= texts, `expected visual (${visuals}) >= text (${texts})`);
}

function goodBuildEvents({ withChanges = true, multiPart = true, unproven = [] } = {}) {
  const lanes = multiPart
    ? [
        {
          id: "1-api",
          title: "Add export endpoint",
          goal: "Users can download reports as JSON and Markdown.",
          tasks: [
            { id: "shared", title: "Define format", needs: [] },
            { id: "route", title: "Wire HTTP route", needs: ["shared"] },
          ],
        },
        {
          id: "2-ui",
          title: "Add export button",
          goal: "People can open the report in one click.",
          tasks: [
            { id: "shared", title: "Build sheet view", needs: [] },
            { id: "btn", title: "Place button", needs: ["shared"] },
          ],
        },
      ]
    : [
        {
          id: "1-fix",
          title: "Install nested packages",
          goal: "Checks no longer fail because an inner folder had no packages.",
          tasks: [{ id: "t1", title: "Install inner packages", needs: [] }],
        },
      ];
  const jobs = multiPart
    ? [
        { at: at(3), type: "job", job: "1-api shared-1", lane: "1-api", label: "Define format", state: "failed", text: "Syntax error" },
        { at: at(5), type: "job", job: "1-api shared-2", lane: "1-api", label: "Define format", state: "done", text: "Defined the shared report schema. Added validation." },
        { at: at(7), type: "job", job: "1-api route", lane: "1-api", label: "Wire HTTP route", state: "done", text: "Added GET report endpoint returning JSON and Markdown." },
        { at: at(8), type: "job", job: "2-ui shared", lane: "2-ui", label: "Build sheet view", state: "done", text: "Built the sheet view for diagrams and charts." },
        { at: at(9), type: "job", job: "2-ui btn", lane: "2-ui", label: "Place button", state: "done", text: "Added the Report button beneath the run summary." },
      ]
    : [
        { at: at(4), type: "job", job: "1-fix t1", lane: "1-fix", label: "Install inner packages", state: "done", text: "Checks now install dependencies for nested package folders before running. Also logs skipped dirs." },
      ];
  const simple = withChanges
    ? {
        at: at(19),
        type: "simple",
        who: "Explainer",
        name: "Add Show & Tell reports",
        answer: "MnM now creates visual reports for every run.",
        why: ["Diagrams show what changed before text.", "Technical details stay folded away."],
        sure: "All automatic and hidden checks passed.",
        next: "Open the branch and review the report.",
        changes: [
          { before: "Runs ended with a wall of text", now: "Runs end with a visual report", why: "People see what changed at a glance" },
          { before: "No mid-run summary existed", now: "Long steps write interim reports", why: "Progress stays visible during long builds" },
        ],
        how: "Two parts ran side by side and passed every check in round two.",
        left: [],
      }
    : {
        at: at(19),
        type: "simple",
        who: "Explainer",
        answer: "Nested package folders are installed before checks run.",
        why: ["Fresh checkouts missed inner dependencies."],
        sure: "Checks passed inside the run.",
      };
  return [
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["questions", "plan", "build", "join", "test", "review"], goal: "Fix one problem in MnM.\nKeep it small and clean.", project: "/repo", branch: "mnm/good1/main", runId: "wf-good1" },
    { at: at(0), type: "phase", phase: "questions" },
    { at: at(0.5), type: "phase", phase: "plan", size: "normal" },
    { at: at(2), type: "plan", summary: "Build Show & Tell", lanes },
    { at: at(2), type: "phase", phase: "build" },
    ...jobs,
    { at: at(10), type: "phase", phase: "join" },
    { at: at(10.2), type: "phase", phase: "test" },
    {
      at: at(13),
      type: "gate",
      name: "build",
      ok: false,
      results: [
        { name: "lint", ok: true, cmd: "npm run lint" },
        { name: "test", ok: false, known: true, cmd: "npm test", counts: { passed: 40, failed: 2 }, failing: ["old.test.mjs"] },
        { name: "harsh tests", ok: false, cmd: "node --test evil", counts: { passed: 6, failed: 2 }, failing: ["evil-1", "evil-2"] },
      ],
    },
    { at: at(14), type: "job", job: "repair build1", lane: "council", label: "Fix failing checks", state: "done", text: "Fixed edge case in evil-1 and evil-2." },
    {
      at: at(16),
      type: "gate",
      name: "build1",
      ok: true,
      results: [
        { name: "lint", ok: true, cmd: "npm run lint" },
        { name: "test", ok: true, cmd: "npm test", counts: { passed: 42, failed: 0 } },
        { name: "harsh tests", ok: true, cmd: "node --test evil", counts: { passed: 8, failed: 0 } },
      ],
    },
    { at: at(16), type: "phase", phase: "review" },
    simple,
    { at: at(20), type: "phase", phase: "done" },
    {
      at: at(20),
      type: "end",
      branch: "mnm/good1/main",
      ok: true,
      summary: "Everything built and passed.",
      size: "5 files changed",
      files: ["swarm/mnm/reports/report.mjs", "swarm/mnm/reports/reportmd.mjs"],
      checks: ["lint: passed", "test: passed"],
      unfinished: [],
      droppedTests: [],
      openFindings: [],
      notes: ["All green"],
      unproven,
    },
  ];
}

test("config includes showAndTell on by default and validates booleans", () => {
  assert.equal(DEFAULTS.showAndTell, true);
  assert.doesNotThrow(() => checkSettings({ showAndTell: false }));
  assert.doesNotThrow(() => checkSettings({ showAndTell: true }));
  assert.throws(() => checkSettings({ showAndTell: "yes" }), (e) => e.status === 400);
});

test("tookOf computes phase minutes purely and took delegates to it", async () => {
  const events = [
    { at: at(0), type: "phase", phase: "questions" },
    { at: at(0.4), type: "phase", phase: "plan" },
    { at: at(3.4), type: "phase", phase: "build" },
    { at: at(10.9), type: "phase", phase: "test" },
    { at: at(12.9), type: "phase", phase: "build" },
    { at: at(14.9), type: "phase", phase: "done" },
  ];
  assert.deepEqual(tookOf(events, T0 + 20 * 60000), { questions: 0.4, plan: 3, build: 9.5, test: 2 });
  assert.deepEqual(tookOf([], T0), {});
  await withHome({}, () => {
    for (const e of events) note("r-took", e);
    assert.deepEqual(took("r-took", T0 + 20 * 60000), { questions: 0.4, plan: 3, build: 9.5, test: 2 });
  });
});

test("longStep merges consecutive same phases, ignores done, and reads MNM_LONG_STEP dynamically", () => {
  const before = process.env.MNM_LONG_STEP;
  try {
    delete process.env.MNM_LONG_STEP;
    assert.equal(longStep([], T0), null);
    const ev = [
      { at: at(0), type: "phase", phase: "build" },
      { at: at(1), type: "job", job: "j1", state: "working" },
      { at: at(2), type: "phase", phase: "build" },
    ];
    assert.equal(longStep(ev, T0 + 2.5 * 60000), null);
    assert.deepEqual(longStep(ev, T0 + 3.2 * 60000), { step: "build", minutes: 3.2 });
    assert.equal(longStep([...ev, { at: at(4), type: "phase", phase: "done" }], T0 + 10 * 60000), null);
    process.env.MNM_LONG_STEP = "0";
    assert.deepEqual(longStep([{ at: at(0), type: "phase", phase: "plan" }], T0), { step: "plan", minutes: 0 });
  } finally {
    if (before === undefined) delete process.env.MNM_LONG_STEP;
    else process.env.MNM_LONG_STEP = before;
  }
});

test("good multi-part build produces all blocks, resolves per-part task needs, spend and visual ratio", () => {
  const spend = {
    models: [
      { model: "anthropic:maker/claude-opus-5-5", used: 2, tokens: 120000, cached: 60000, usd: 2.4, missing: 0 },
      { model: "opencode:opencode/free-worker", used: 3, tokens: 80000, cached: 20000, usd: null, missing: 0 },
    ],
    total: { tokens: 200000, usd: 2.4, priced: false },
    missing: 0,
  };
  const rep = reportOf(goodBuildEvents({ withChanges: true, multiPart: true }), { run: "good1", spend, now: T0 + 20 * 60000 });
  checkInvariants(rep);
  checkVisualRatio(rep);

  assert.equal(rep.final, true);
  assert.equal(rep.ok, true);
  assert.equal(rep.title, "Add Show & Tell reports");
  assert.equal(rep.verdict, "Done, and it passed every check");

  const byTitle = (t) => rep.blocks.find((b) => b.title === t);
  // First visual block is the outcome picture
  const firstVisual = rep.blocks.find((b) => b.kind !== "text");
  assert.equal(firstVisual.title, "What is different now, and why");
  assert.equal(firstVisual.edges[0].label, "People see what changed at a glance");
  assert.ok(firstVisual.nodes.filter((n) => n.label.startsWith("Now:")).every((n) => n.state === "ok"));

  // Checks table
  const table = byTitle("Checks, before and after");
  assert.deepEqual(table.head, ["Check", "First try", "At the end"]);
  assert.deepEqual(table.rows, [
    ["Code style", "✅ passed", "✅ passed"],
    ["The project's own tests", "⚠️ failed before this work too", "✅ passed"],
    ["Hidden tests", "❌ failed", "✅ passed"],
  ]);

  // Tests bars
  const tests = byTitle("Tests passed in each round");
  assert.deepEqual(tests.items, [
    { label: "Round 1", value: 46, of: 50, say: "46 of 50" },
    { label: "Round 2", value: 50, of: 50, say: "50 of 50" },
  ]);

  // Team flow: retried job in 1-api succeeded under new id, so part 1-api is ok, checks say round 2
  const team = byTitle("How the team worked");
  assert.equal(team.nodes.find((n) => n.label === "Add export endpoint").state, "ok");
  assert.ok(team.nodes.some((n) => n.label === "Automatic checks: passed in round 2" && n.state === "ok"));
  assert.ok(team.nodes.some((n) => n.label === "Double-check by another AI"));

  // Tasks flow: duplicate task id "shared" in two parts resolved within its own part
  const fitFlow = byTitle("How the parts fit together");
  assert.equal(fitFlow.nodes.length, 4);
  assert.equal(fitFlow.edges.length, 2);
  const labelOf = (id) => fitFlow.nodes.find((n) => n.id === id).label;
  assert.deepEqual(fitFlow.edges.map((e) => [labelOf(e.from), labelOf(e.to)]), [
    ["Define format", "Wire HTTP route"],
    ["Build sheet view", "Place button"],
  ]);

  // Cost bars: bare model names, unknown price never shown as $0.00
  const cost = byTitle("What it cost");
  assert.equal(cost.unit, "dollars");
  assert.equal(cost.items[0].label, "claude-opus-5-5");
  assert.equal(cost.items[1].label, "free-worker");
  assert.equal(cost.items[1].say, "price unknown");
  assert.match(cost.note, /API prices/);
  assert.match(cost.note, /at least/);
  assert.match(cost.note, /subscription/);

  // Plain part has no literal branch name or file path written by code
  const plainMd = markdown(rep).split("<details>")[0];
  assert.ok(!plainMd.includes("mnm/good1/main"), "branch name must stay out of plain part");
  assert.ok(!plainMd.includes("swarm/mnm/reports/report.mjs"), "file paths must stay out of plain part");
  assert.match(plainMd, /^# Add Show &amp; Tell reports\n\n\*\*✅ Done, and it passed every check\*\*/);
  assert.ok(markdown(rep).includes("swarm/mnm/reports/report.mjs"), "files listed in technical details");
});

test("one-part build with and without Explainer changes, plus 0-dollar spend uses tokens", () => {
  const without = reportOf(goodBuildEvents({ withChanges: false, multiPart: false }), {
    run: "one-a",
    spend: { models: [{ model: "local:ollama/qwen3", used: 1, tokens: 45000, cached: 0, usd: 0, missing: 0 }], total: { tokens: 45000, usd: 0, priced: true }, missing: 0 },
  });
  checkInvariants(without);
  checkVisualRatio(without);
  const flowNoChanges = without.blocks.find((b) => b.title === "What is different now, and why");
  assert.ok(flowNoChanges, "code-built outcome picture exists for 1-part build");
  assert.ok(flowNoChanges.nodes[0].label.startsWith("Asked for:"));
  assert.equal(flowNoChanges.nodes[1].label, "Now: Checks now install dependencies for nested package folders before running.");
  assert.equal(flowNoChanges.edges[0].label, "Checks no longer fail because an inner folder had no packages.");
  assert.equal(without.blocks.find((b) => b.title === "What it cost").unit, "tokens");

  const withExp = reportOf(goodBuildEvents({ withChanges: true, multiPart: false }), { run: "one-b" });
  checkInvariants(withExp);
  const flowChanges = withExp.blocks.find((b) => b.title === "What is different now, and why");
  assert.ok(flowChanges.nodes[0].label.startsWith("Before:"));
  assert.ok(flowChanges.nodes[1].label.startsWith("Now:"));
});

test("build with problems differs visually from good build with same goal line and softens nothing", () => {
  const good = reportOf(goodBuildEvents({ withChanges: false, multiPart: false }), { run: "same-good" });
  const badEvents = [
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["plan", "build", "join", "test"], goal: "Fix one problem in MnM.\nSecond line about ruling.", branch: "mnm/bad1/main" },
    { at: at(0), type: "phase", phase: "plan" },
    { at: at(1), type: "plan", summary: "Fix ruling", lanes: [{ id: "1-ruling", title: "Judge text and list agree", goal: "Drop wrong tests when list is missing.", tasks: [{ id: "r1", title: "Fix ruling", needs: [] }] }] },
    { at: at(1), type: "phase", phase: "build" },
    { at: at(3), type: "job", job: "1-ruling r1", lane: "1-ruling", label: "Fix ruling", state: "failed", text: "Blocked by unrelated tests" },
    { at: at(4), type: "phase", phase: "join" },
    { at: at(4), type: "phase", phase: "test" },
    { at: at(5), type: "gate", name: "build", ok: false, results: [{ name: "harsh tests", ok: false, cmd: "node --test evil", failing: ["p11-a", "p11-b", "p11-c"] }] },
    { at: at(6), type: "job", job: "repair 1", lane: "council", label: "Fix failing checks", state: "done", text: "Tried repair 1" },
    { at: at(7), type: "gate", name: "build1", ok: false, results: [{ name: "harsh tests", ok: false, cmd: "node --test evil", failing: ["p11-a", "p11-b", "p11-c"] }] },
    { at: at(8), type: "phase", phase: "done" },
    {
      at: at(8),
      type: "end",
      branch: "mnm/bad1/main",
      ok: false,
      summary: "Hidden tests still fail.",
      unfinished: ["Fix ruling"],
      openFindings: ["p11 still broken", "ruling edge case"],
      unproven: ["Performance untested"],
      droppedTests: ["drop-me"],
      notes: ["Keep note verbatim " + "x".repeat(300)],
    },
  ];
  const bad = reportOf(badEvents, { run: "same-bad" });
  checkInvariants(bad);
  checkVisualRatio(bad);
  assert.equal(good.title, bad.title);
  assert.equal(bad.ok, false);
  assert.equal(bad.verdict, "Not everything works yet");
  // Council repair job must not create an outcome picture when the real part failed
  assert.equal(bad.blocks.find((b) => b.title === "What is different now, and why"), undefined);
  assert.ok(good.blocks.find((b) => b.title === "What is different now, and why"));

  const team = bad.blocks.find((b) => b.title === "How the team worked");
  assert.equal(team.nodes.find((n) => n.label === "Judge text and list agree").state, "bad");
  assert.ok(team.nodes.some((n) => n.label === "Automatic checks: still failing after 2 rounds" && n.state === "bad"));
  assert.equal(team.nodes.find((n) => n.label === "Double-check by another AI"), undefined);

  const left = bad.blocks.find((b) => b.title === "What is left or uncertain");
  assert.ok(left.items.includes("1 thing is not finished"));
  assert.ok(left.items.includes("2 problems are still open"));
  assert.ok(left.items.includes("1 thing could not be checked"));

  // Technical details shortens nothing
  const details = bad.blocks.at(-1);
  assert.ok(details.items.find((i) => i.title === "Notes").lines[0].includes("x".repeat(300)));
  assert.ok(details.items.find((i) => i.title === "Checks").lines.includes("  failing: p11-c"));

  const md = markdown(bad);
  assert.match(md, /\*\*❌ Not everything works yet\*\*/);
});

test("unproven build uses warning icon and unsure Now states; idle build omits outcome and how", () => {
  const unprovenRep = reportOf(goodBuildEvents({ withChanges: true, unproven: ["Cold start not measured"] }), { run: "unp" });
  checkInvariants(unprovenRep);
  assert.equal(unprovenRep.ok, true);
  assert.equal(unprovenRep.verdict, "Done, but not everything could be checked");
  assert.match(markdown(unprovenRep), /\*\*⚠️ Done, but not everything could be checked\*\*/);
  const outcome = unprovenRep.blocks.find((b) => b.title === "What is different now, and why");
  assert.ok(outcome.nodes.filter((n) => n.label.startsWith("Now:")).every((n) => n.state === "unsure"));

  const idleRep = reportOf([
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["plan", "build"], goal: "Already fixed" },
    { at: at(0), type: "phase", phase: "plan" },
    { at: at(1), type: "phase", phase: "done" },
    { at: at(1), type: "end", branch: "", ok: true, idle: true, summary: "Nothing needed changing." },
  ], { run: "idle1" });
  checkInvariants(idleRep);
  assert.equal(idleRep.verdict, "Nothing had to be built");
  assert.equal(idleRep.blocks.find((b) => b.title === "What is different now, and why"), undefined);
  assert.equal(idleRep.blocks.find((b) => b.title === "How it was done"), undefined);
});

test("plan mode builds decision flow, options table, reasons chart, and full claim details", () => {
  const events = [
    { at: at(0), type: "start", mode: "plan", showAndTell: true, steps: ["questions", "plan", "review"], goal: "Should we switch cache backend?" },
    { at: at(0), type: "phase", phase: "questions" },
    { at: at(1), type: "phase", phase: "plan" },
    { at: at(3), type: "phase", phase: "review" },
    { at: at(4), type: "gate", name: "claims 1", ok: false, results: [{ name: "bench", ok: false, cmd: "node bench.mjs" }] },
    { at: at(5), type: "phase", phase: "done" },
    {
      at: at(5),
      type: "end",
      branch: "",
      ok: false,
      summary: "Keep SQLite for now.",
      unproven: ["Cluster failover"],
      answer: {
        decision: "Keep SQLite for now",
        why: "Zero ops overhead and fast enough for current load.",
        claims: [
          { text: "Reads stay under 2ms", state: "checked", mark: "held when tested", how: "Measured 1.1ms p99" },
          { text: "Writes scale to 10k/s", state: "wrong", mark: "turned out false", how: "Locked at 900/s" },
          { text: "Failover takes under 5s", state: "unsure", mark: "only argued", how: "Not tested" },
        ],
        rejected: [{ option: "Move to Redis", why: "Adds a service to maintain" }],
        unsure: ["Multi-region writes"],
        next: ["Re-measure next quarter"],
      },
    },
  ];
  const rep = reportOf(events, { run: "plan1" });
  checkInvariants(rep);
  checkVisualRatio(rep);
  assert.equal(rep.ok, false);
  assert.equal(rep.verdict, "Part of the answer did not hold");

  const flow = rep.blocks.find((b) => b.title === "What was decided, and why");
  assert.equal(flow.nodes.find((n) => n.label === "Reads stay under 2ms").state, "ok");
  assert.equal(flow.nodes.find((n) => n.label === "Writes scale to 10k/s").state, "bad");
  assert.equal(flow.nodes.find((n) => n.label === "Failover takes under 5s").state, "unsure");
  assert.equal(flow.nodes.find((n) => n.label.startsWith("Decided:")).state, "unsure");

  const chosen = rep.blocks.find((b) => b.title === "What was chosen");
  assert.deepEqual(chosen.head, ["Option", "Chosen", "Why"]);
  assert.equal(chosen.rows[0][1], "✅ yes");
  assert.equal(chosen.rows[1][1], "no");

  const bars = rep.blocks.find((b) => b.title === "How well the reasons held");
  assert.deepEqual(bars.items.map((i) => [i.label, i.value, i.of]), [
    ["Held when tested", 1, 3],
    ["Not confirmed", 1, 3],
    ["Turned out false", 1, 3],
  ]);

  const claimsDetails = rep.blocks.at(-1).items.find((i) => i.title === "Claims");
  assert.equal(claimsDetails.lines.length, 3);
  assert.ok(claimsDetails.lines[0].includes("held when tested"));
  assert.ok(claimsDetails.lines[1].includes("Locked at 900/s"));
});

test("stopped run and empty log never throw and follow stopped wording", () => {
  const stopped = reportOf([
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["plan", "build", "test"], goal: "Big migration" },
    { at: at(0), type: "phase", phase: "plan" },
    { at: at(2), type: "phase", phase: "build" },
    { at: at(5), type: "end", outcome: "cancelled", ok: false, summary: "User cancelled the run." },
  ], { run: "stop1" });
  checkInvariants(stopped);
  checkVisualRatio(stopped);
  assert.equal(stopped.ok, false);
  assert.equal(stopped.verdict, "Stopped before it was finished");
  assert.equal(stopped.blocks[0].title, "What happened");
  assert.equal(stopped.blocks.find((b) => b.title === "How it was done"), undefined);

  const empty = reportOf([], { run: "empty1" });
  checkInvariants(empty);
  assert.equal(empty.ok, false);
  assert.doesNotThrow(() => markdown(empty));
  assert.doesNotThrow(() => reportOf(null));
  assert.doesNotThrow(() => markdown(null));
});

test("tasks graph caps at 16 task nodes with an overflow node", () => {
  const tasks = Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, title: `Task ${i}`, needs: i ? [`t${i - 1}`] : [] }));
  const rep = reportOf([
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["plan", "build"], goal: "Many tasks" },
    { at: at(1), type: "plan", summary: "Big", lanes: [{ id: "1-big", title: "Big", goal: "All", tasks }] },
    { at: at(2), type: "end", ok: true, summary: "Done" },
  ], { run: "many1" });
  checkInvariants(rep);
  const flow = rep.blocks.find((b) => b.title === "How the parts fit together");
  assert.equal(flow.nodes.length, 17);
  assert.equal(flow.nodes.at(-1).label, "and 4 more");
});

test("hostile text in prose, tables, charts, details and arrows cannot break Markdown or Mermaid", () => {
  const hostile = "# Bad\n- list\n> quote\n1. ord\n```js\nalert(1)\n```\n</details><script>x</script>|pipe|\"q\"'s'`b`\\sl[br](p){c}";
  const events = [
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["plan", "build", "test"], goal: hostile },
    { at: at(0), type: "phase", phase: "build" },
    {
      at: at(1),
      type: "simple",
      name: hostile,
      answer: hostile,
      why: [hostile],
      changes: [{ before: hostile, now: hostile, why: hostile }],
      how: hostile,
      left: [hostile],
    },
    { at: at(2), type: "gate", name: "build", ok: true, results: [{ name: hostile, ok: true, counts: { passed: 0, failed: 0 } }] },
    { at: at(3), type: "end", ok: true, summary: hostile, notes: [hostile] },
  ];
  const rep = reportOf(events, { run: "hostile1" });
  checkInvariants(rep);
  const md = markdown(rep);

  // Only one closing </details>, right at the end
  assert.equal((md.match(/<\/details>/g) ?? []).length, 1);
  assert.ok(md.trimEnd().endsWith("</details>"));
  assert.ok(!md.includes("<script>"), "no raw HTML tag");
  assert.ok(!md.includes("```js"), "no injected fenced code block");

  // Every Mermaid block has clean syntax and bounded label lengths
  const mermaidBlocks = [...md.matchAll(/```mermaid\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  assert.ok(mermaidBlocks.length >= 2);
  for (const block of mermaidBlocks) {
    assert.ok(!block.includes("`"), "no backtick in mermaid");
    assert.ok(!block.includes("\\"), "no backslash in mermaid");
    if (block.startsWith("flowchart TD")) {
      for (const m of block.matchAll(/\["([^"]*)"\]/g)) {
        assert.ok(m[1].length <= 120, `node text too long: ${m[1].length}`);
        assert.ok(!/[[\](){}|`\\]/.test(m[1]), `unsafe node chars: ${m[1]}`);
      }
      for (const m of block.matchAll(/-->\|"([^"]*)"\|/g)) {
        assert.ok(m[1].length <= 120, `edge text too long: ${m[1].length}`);
        assert.ok(!/[[\](){}|`\\]/.test(m[1]), `unsafe edge chars: ${m[1]}`);
      }
    }
    if (block.startsWith("xychart-beta horizontal")) {
      const yAxis = /y-axis "[^"]*" 0 --> ([0-9.]+)/.exec(block);
      assert.ok(yAxis && Number(yAxis[1]) > 0, "y-axis upper bound > 0");
      const xAxis = /x-axis \[(.*)\]/.exec(block);
      for (const m of xAxis[1].matchAll(/"([^"]*)"/g)) {
        assert.ok(m[1].length <= 60, `chart label too long: ${m[1].length}`);
      }
    }
  }
});

test("interim reports cover phase and part cases without claiming an outcome", () => {
  const events = [
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["questions", "plan", "build", "join", "test"], goal: "Build dashboard" },
    { at: at(0), type: "phase", phase: "plan" },
    { at: at(2), type: "plan", summary: "Two parts", lanes: [
      { id: "1-data", title: "Data layer", goal: "Loads metrics cleanly.", tasks: [{ id: "a", title: "Load", needs: [] }] },
      { id: "2-view", title: "View layer", goal: "Draws charts.", tasks: [{ id: "b", title: "Draw", needs: [] }] },
    ] },
    { at: at(4), type: "phase", phase: "build" },
    { at: at(5), type: "job", job: "1-data a", lane: "1-data", label: "Load", state: "done", text: "Loaded metrics from store.", plain: "Loaded metrics." },
  ];

  const byPhase = reportOf(events, { run: "int1", file: "step-1-plan", step: "plan", now: T0 + 4 * 60000 });
  checkInvariants(byPhase);
  assert.equal(byPhase.final, false);
  assert.equal(byPhase.ok, null);
  assert.equal(byPhase.title, "So far: Planning is done");
  assert.equal(byPhase.verdict, "Still working");
  assert.equal(byPhase.blocks[0].title, "What just happened");
  assert.equal(byPhase.blocks.find((b) => b.title === "What comes next").text, "Next up: Building.");
  assert.match(markdown(byPhase), /\*\*⏳ Still working\*\*/);

  const byPart = reportOf(events, { run: "int1", file: "step-2-1-data", step: "part 1-data", label: "Data layer", now: T0 + 9 * 60000 });
  checkInvariants(byPart);
  assert.equal(byPart.title, "So far: Data layer is done");
  assert.equal(byPart.verdict, "Still working");
  const doneSoFar = byPart.blocks.find((b) => b.title === "What is done so far");
  assert.ok(doneSoFar, "shows done work so far");
  assert.ok(doneSoFar.nodes.filter((n) => n.label.startsWith("Now:")).every((n) => n.state === "unsure"));
  assert.equal(byPart.blocks.find((b) => b.title === "What comes next").text, "Next up: Putting it together.");
});

test("showtell writes interim and final reports atomically, numbers steps, reads back and validates names", async () => {
  const before = process.env.MNM_LONG_STEP;
  try {
    process.env.MNM_LONG_STEP = "3";
    await withHome({}, async () => {
      const run = "run-io";
      note(run, { type: "start", mode: "build", showAndTell: true, steps: ["plan", "build", "join", "test"], goal: "Add report files" });
      note(run, { at: at(0), type: "phase", phase: "plan" });
      note(run, { at: at(2), type: "plan", summary: "One part", lanes: [{ id: "1-core", title: "Core", goal: "Write reports.", tasks: [{ id: "t1", title: "Write", needs: [] }] }] });

      // Too short for stepReport
      assert.equal(await stepReport(run, T0 + 2 * 60000), null);
      // Long enough for stepReport -> step-1-plan
      const s1 = await stepReport(run, T0 + 4 * 60000);
      assert.ok(s1);
      assert.equal(s1.file, "step-1-plan");
      assert.equal(s1.final, false);
      assert.equal(s1.step, "plan");
      assert.equal(s1.plain, "A report on the work so far is ready.");
      assert.ok(path.isAbsolute(s1.path) && fs.existsSync(s1.path));

      // partReport too short -> null; long enough -> step-2-1-core
      note(run, { at: at(4), type: "phase", phase: "build" });
      note(run, { at: at(5), type: "job", job: "1-core t1", lane: "1-core", label: "Write", state: "done", text: "Wrote files." });
      assert.equal(await partReport(run, { id: "1-core", title: "Core", since: T0 + 4 * 60000 }, T0 + 5 * 60000), null);
      const s2 = await partReport(run, { id: "1-core", title: "Core", since: T0 + 4 * 60000 }, T0 + 8 * 60000);
      assert.ok(s2);
      assert.equal(s2.file, "step-2-1-core");
      assert.equal(s2.step, "part 1-core");

      // Without final report, readReport returns newest interim (step-2)
      const latestInterim = readReport(run);
      assert.equal(latestInterim.file, "step-2-1-core");
      assert.equal(latestInterim.report.final, false);

      // finalReport without end in log and without arg -> null
      assert.equal(await finalReport(run), null);

      // finalReport with end arg (about to be logged)
      const fin = await finalReport(run, { ok: true, branch: "mnm/run-io/main", summary: "All good." });
      assert.ok(fin);
      assert.equal(fin.file, "report");
      assert.equal(fin.final, true);
      assert.equal(fin.step, undefined);
      assert.equal(fin.plain, "The report is ready.");

      // readReport now prefers final, can still read explicit interim, rejects bad names
      assert.equal(readReport(run).file, "report");
      assert.equal(readReport(run, "step-1-plan").file, "step-1-plan");
      assert.equal(readReport(run, ""), null);
      assert.equal(readReport(run, "../report"), null);
      assert.equal(readReport(run, "REPORT"), null);
      assert.equal(readReport(run, "a".repeat(81)), null);
      assert.equal(readReport(run, "missing-file"), null);

      // Logged report events match
      const logged = jsonLines(readText(runFile(run))).filter((e) => e.type === "report");
      assert.deepEqual(logged.map((e) => e.file), ["step-1-plan", "step-2-1-core", "report"]);

      // finalReport reading end from log when omitted
      note(run, { type: "end", ok: true, branch: "mnm/run-io/main", summary: "Done from log." });
      const fin2 = await finalReport(run);
      assert.equal(fin2.file, "report");
    });
  } finally {
    if (before === undefined) delete process.env.MNM_LONG_STEP;
    else process.env.MNM_LONG_STEP = before;
  }
});

test("showtell writes nothing when showAndTell is off or when target folder cannot be written", async () => {
  const before = process.env.MNM_LONG_STEP;
  try {
    process.env.MNM_LONG_STEP = "0";
    await withHome({}, async () => {
      // Setting off (start lacks showAndTell: true)
      note("off-run", { type: "start", mode: "build", steps: ["plan"], goal: "Off" });
      note("off-run", { at: at(0), type: "phase", phase: "plan" });
      note("off-run", { at: at(5), type: "end", ok: true, summary: "Done" });
      assert.equal(await stepReport("off-run", T0 + 5 * 60000), null);
      assert.equal(await partReport("off-run", { id: "p1", title: "P1", since: T0 }, T0 + 5 * 60000), null);
      assert.equal(await finalReport("off-run"), null);
      assert.equal(fs.existsSync(reportDir("off-run")), false);
      assert.equal(readReport("off-run"), null);

      // Unwritable folder: block reportDir with a regular file
      note("blocked-run", { type: "start", mode: "build", showAndTell: true, steps: ["plan"], goal: "Blocked" });
      note("blocked-run", { at: at(0), type: "phase", phase: "plan" });
      fs.writeFileSync(reportDir("blocked-run"), "not a directory");
      assert.equal(await stepReport("blocked-run", T0 + 5 * 60000), null);
      assert.equal(await partReport("blocked-run", { id: "p1", title: "P1", since: T0 }, T0 + 5 * 60000), null);
      assert.equal(await finalReport("blocked-run", { ok: true, summary: "Done" }), null);
      const logged = jsonLines(readText(runFile("blocked-run"))).filter((e) => e.type === "report");
      assert.equal(logged.length, 0);
    });
  } finally {
    if (before === undefined) delete process.env.MNM_LONG_STEP;
    else process.env.MNM_LONG_STEP = before;
  }
});

test("failed build without checks keeps visual >= text and pictures what failed", () => {
  const rep = reportOf([
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["plan", "build", "join", "test"], goal: "Build feature X" },
    { at: at(0), type: "phase", phase: "plan" },
    { at: at(1), type: "plan", summary: "One part", lanes: [{ id: "1-core", title: "Core", goal: "Implement X.", tasks: [{ id: "t1", title: "Write X", needs: [] }] }] },
    { at: at(1), type: "phase", phase: "build" },
    { at: at(3), type: "job", job: "1-core t1", lane: "1-core", label: "Write X", state: "failed", text: "Builder crashed." },
    { at: at(4), type: "phase", phase: "done" },
    { at: at(4), type: "simple", who: "Explainer", answer: "Nothing was built because the builder failed.", why: ["Builder crashed."], sure: "Not working.", changes: [], how: "One builder tried and failed.", left: ["Fix builder."] },
    { at: at(4), type: "end", ok: false, summary: "All builders failed." },
  ], { run: "fail-no-gates" });
  checkInvariants(rep);
  checkVisualRatio(rep);
  assert.equal(rep.blocks.find((b) => b.title === "What is different now, and why"), undefined);
  const pic = rep.blocks.find((b) => b.title === "What was asked for, and what happened");
  assert.ok(pic && pic.kind === "flow");
  assert.ok(pic.nodes.some((n) => n.label.startsWith("Asked for:")));
  assert.ok(pic.nodes.some((n) => n.label === "Failed: Builder crashed." && n.state === "bad"));

  // Even without lanes, jobs or checks, visual >= text holds
  const bare = reportOf([
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["plan", "build"], goal: "Build Y" },
    { at: at(0), type: "phase", phase: "plan" },
    { at: at(1), type: "phase", phase: "done" },
    { at: at(1), type: "end", ok: false, summary: "Planning failed." },
  ], { run: "fail-bare" });
  checkInvariants(bare);
  checkVisualRatio(bare);
});

test("costBars keeps high-token unpriced model when >6 models and notes omitted models", () => {
  const spend = {
    models: [
      { model: "m-unknown", used: 1, tokens: 80000, cached: 0, usd: null, missing: 0 },
      { model: "m-cheap", used: 1, tokens: 10000, cached: 0, usd: 0.12, missing: 0 },
      { model: "m-dear", used: 2, tokens: 50000, cached: 0, usd: 3.45, missing: 0 },
      { model: "m-4", used: 1, tokens: 10000, cached: 0, usd: 0.5, missing: 0 },
      { model: "m-5", used: 1, tokens: 10000, cached: 0, usd: 0.4, missing: 0 },
      { model: "m-6", used: 1, tokens: 10000, cached: 0, usd: 0.3, missing: 0 },
      { model: "m-7", used: 1, tokens: 10000, cached: 0, usd: 0.01, missing: 0 },
    ],
    total: { tokens: 180000, usd: 4.78, priced: false },
    missing: 0,
  };
  const rep = reportOf([
    { at: at(0), type: "start", mode: "build", showAndTell: true, steps: ["plan", "build"], goal: "Many models" },
    { at: at(0), type: "phase", phase: "build" },
    { at: at(2), type: "end", ok: true, summary: "Done." },
  ], { run: "cost-cap", spend });
  const cost = rep.blocks.find((b) => b.kind === "bars" && b.title === "What it cost");
  assert.ok(cost);
  assert.equal(cost.items.length, 6);
  assert.equal(cost.items[0].label, "m-dear");
  assert.equal(cost.items.at(-1).label, "m-unknown");
  assert.equal(cost.items.at(-1).say, "price unknown");
  assert.match(cost.note, /6 of 7 models.*left out/);
});
