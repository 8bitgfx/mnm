// Made-up runs with any number of AIs, for the tests and for looking at the stage: CROWD=25 node swarm/panel/dev/mock-server.mjs
const O = "claudeAgent:claude-opus-5-5", G = "antigravity:gemini-4-neon", S = "claudeAgent:claude-sonnet-5-5", D = "opencode:opencode/deepseek-v4.1-flash-free", A = "codex:gpt-5.6-sol", K = "opencode:opencode/kimi-k3";
const CHEAP = [D, K, S, A, "opencode:opencode/qwen3.5-coder", "opencode:opencode/glm-5"];
const PARTS = ["Backend", "Checkout screens", "Email", "Search and filters"];

/** The events of a run with `n` AIs. Up to 7 plan, more build. `late` is when the others check it, `over` when it has ended. */
export function crowd(n, stage = "build") {
  const at = (s) => new Date(Date.parse("2026-12-15T09:00:00Z") + s * 1000).toISOString();
  const said = (s, who, model) => ({ at: at(s), type: "said", who, role: "council", model, ok: true, plain: "Done with my part." });
  const thinking = (s, who, model, step = "x") => ({ at: at(s), type: "thinking", who, model, step });
  const end = { at: at(900), type: "end", ok: true, branch: "mnm/shop", summary: "Done", unfinished: [], openFindings: [], plain: "All done." };
  if (n <= 7) {
    const all = [said(8, "Questioner", G), said(20, "Lead", O), thinking(30, "Referee", A), said(9, "Dispatcher", S), ...[1, 2, 3].map((i) => (i === 1 ? said(40, "Helper 1", D) : thinking(40 + i, `Helper ${i}`, CHEAP[i])))];
    return [{ at: at(0), type: "start", mode: "plan", goal: "Which cache should we use?", project: "/code/shop" }, { at: at(1), type: "phase", phase: "review" }, ...all.slice(0, n).map((e) => (stage === "over" ? said(50, e.who, e.model) : e)), ...(stage === "over" ? [{ ...end, branch: null }] : [])];
  }
  const parts = n > 30 ? 4 : n > 16 ? 3 : 2, council = 5 + (stage === "build" ? 0 : 2), builders = n - council - parts;
  const lanes = PARTS.slice(0, parts).map((title, i) => ({ id: `${i + 1}-part`, title, tasks: [] }));
  for (let i = 0; i < builders + (stage === "build" ? 3 : 0); i++) lanes[i % parts].tasks.push({ id: `t${i}`, title: `Job ${i + 1}` });
  const jobs = [...Array(builders).keys()].map((i) => ({ at: at(60 + i), type: "job", job: `t${i}`, lane: lanes[i % parts].id, label: `Job ${i + 1}`, model: CHEAP[i % CHEAP.length], difficulty: "easy",
    state: i % 11 === 4 ? "failed" : stage !== "build" || i < builders / 2 ? "done" : "working", plain: "Working on it.", seconds: 40, ...(i % 2 && { checks: [{ name: "test", ok: true }] }) }));
  return [
    { at: at(0), type: "start", mode: "build", goal: "Build a web shop", project: "/code/shop", branch: "mnm/shop" },
    { at: at(1), type: "phase", phase: "plan" }, said(2, "Questioner", G), said(3, "Dispatcher", S), said(4, "Scout", D), said(5, "Lead", O),
    { at: at(6), type: "plan", summary: "The parts.", lanes }, { at: at(7), type: "phase", phase: "build" },
    ...lanes.map((l, i) => said(8, `${l.title} manager`, [S, G, O, A][i])), ...jobs, ...(stage === "build" ? [thinking(200, `${PARTS[0]} manager`, S), thinking(201, "Harsh test writer", A)] : [said(201, "Harsh test writer", A)]),
    ...(stage === "build" ? [] : [{ at: at(300), type: "phase", phase: "review" }, thinking(301, "Reviewer", O), thinking(302, "Referee", G)]),
    ...(stage === "over" ? [said(400, "Reviewer", O), said(401, "Referee", G), { at: at(500), type: "gate", name: "final", ok: true, results: [{ name: "tests", ok: true }] }, { at: at(800), type: "phase", phase: "done" }, end] : []),
  ];
}
