// Shared helpers for tests/evil: deterministic timestamps, event builders, seeded PRNG, and module loaders.
import path from "node:path";
import { pathToFileURL } from "node:url";

export const ROOT = path.resolve(import.meta.dirname, "../..");

/** Deterministic ISO timestamp at `min` minutes after 2026-01-01T00:00:00.000Z. */
export const t = (min) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + min * 60000).toISOString();

/** Deterministic PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Dynamically imports a swarm/mnm module by filename (e.g. "report.mjs"). */
export const loadMnm = (file) => import(pathToFileURL(path.join(ROOT, "swarm/mnm", file)).href);

/** Dynamically imports a swarm/panel/src module by filename (e.g. "report.ts"). */
export const loadPanel = (file) => import(pathToFileURL(path.join(ROOT, "swarm/panel/src", file)).href);

/** Minimal realistic build event list; callers override or append as needed. */
export function buildEvents({
  goal = "Add caching for user lookups",
  showAndTell = true,
  lanes = [{ id: "cache", title: "Cache layer", goal: "Avoid repeated lookups. Keep memory bounded.", tasks: [{ id: "t1", title: "Add LRU cache", needs: [], difficulty: "easy" }] }],
  jobs = [{ at: t(4), type: "job", job: "t1", lane: "cache", label: "Add LRU cache", model: "open:deepseek-flash-free", difficulty: "easy", state: "done", text: "Added an in-memory LRU cache for user lookups. Also cleaned up imports." }],
  gates = [{ at: t(6), type: "gate", name: "final", ok: true, results: [{ name: "lint", ok: true, cmd: "npm run lint" }, { name: "test", ok: true, cmd: "npm test", counts: { passed: 12, failed: 0 } }] }],
  simple = null,
  end = {},
  steps = ["plan", "build", "join", "test", "review"],
  phases = [
    { at: t(0), type: "phase", phase: "plan" },
    { at: t(2), type: "phase", phase: "build" },
    { at: t(5), type: "phase", phase: "test" },
    { at: t(7), type: "phase", phase: "done" },
  ],
} = {}) {
  const start = { at: t(0), type: "start", mode: "build", goal, project: "/repo/app", branch: "mnm/r1/main", runId: "r1", steps, ...(showAndTell ? { showAndTell: true } : {}) };
  const plan = lanes ? [{ at: t(1), type: "plan", summary: "One part", lanes }] : [];
  const s = simple ? [{ at: t(7), type: "simple", who: "Explainer", ...simple }] : [];
  const ended = end === null ? [] : [{
    at: t(8), type: "end", ok: true, summary: "Built LRU cache and all checks passed.",
    branch: "mnm/r1/main", size: "small", checks: ["lint: ok", "test: ok"],
    unfinished: [], openFindings: [], unproven: [], droppedTests: [], notes: [], files: ["src/cache.js"],
    ...end,
  }];
  return [start, ...phases, ...plan, ...jobs, ...gates, ...s, ...ended];
}

/** Minimal realistic plan-mode event list. */
export function planEvents({
  goal = "Should we switch from SQLite to Postgres?",
  showAndTell = true,
  claims = [
    { text: "SQLite handles our 50 writes/sec", state: "checked", mark: "held when tested", how: "Benchmarked 200 writes/sec" },
    { text: "Postgres doubles ops cost", state: "unsure", mark: "only argued, not tested", how: "Estimated from pricing page" },
    { text: "SQLite locks readers during writes", state: "wrong", mark: "turned out false", how: "WAL mode allows concurrent readers" },
  ],
  rejected = [{ option: "Postgres", why: "More operational overhead than needed today" }],
  simple = null,
  end = {},
} = {}) {
  const start = { at: t(0), type: "start", mode: "plan", goal, project: "/repo/app", runId: "p1", steps: ["questions", "plan", "test"], ...(showAndTell ? { showAndTell: true } : {}) };
  const phases = [
    { at: t(0), type: "phase", phase: "questions" },
    { at: t(1), type: "phase", phase: "plan" },
    { at: t(4), type: "phase", phase: "test" },
    { at: t(6), type: "phase", phase: "done" },
  ];
  const s = simple ? [{ at: t(6), type: "simple", who: "Explainer", ...simple }] : [];
  const ended = {
    at: t(7), type: "end", ok: true, summary: "Keep SQLite with WAL mode.",
    unfinished: [], openFindings: [], unproven: [], droppedTests: [], notes: [],
    answer: { decision: "Keep SQLite with WAL mode", why: "It meets throughput needs with zero ops.", claims, rejected, unsure: ["Multi-region writes"], next: ["Enable WAL mode"] },
    ...end,
  };
  return [start, ...phases, ...s, ended];
}

/** Checks that all flow node ids are valid and every edge connects existing nodes. */
export function assertValidFlow(assert, block) {
  assert.equal(block.kind, "flow");
  const ids = new Set();
  for (const n of block.nodes) {
    assert.match(n.id, /^[a-z][a-z0-9]*$/, `invalid node id: ${n.id}`);
    assert.notEqual(n.id, "end", "node id must never be 'end'");
    assert.ok(!ids.has(n.id), `duplicate node id: ${n.id}`);
    ids.add(n.id);
    assert.ok(["ok", "bad", "unsure", "plain"].includes(n.state), `invalid state: ${n.state}`);
  }
  for (const e of block.edges) {
    assert.ok(ids.has(e.from), `edge.from missing node: ${e.from}`);
    assert.ok(ids.has(e.to), `edge.to missing node: ${e.to}`);
  }
}
