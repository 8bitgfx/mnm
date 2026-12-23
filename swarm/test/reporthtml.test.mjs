import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlReport } from "../mnm/reports/reporthtml.mjs";

test("htmlReport renders self-contained SVG visuals, phase timeline, agent cards, spend table, and escapes HTML", () => {
  const rep = {
    title: "Add <cache> layer",
    verdict: "Done",
    ok: true,
    final: true,
    blocks: [
      { kind: "text", title: "What changed", text: "Added a bounded cache with <script>alert(1)</script> safety." },
      {
        kind: "flow",
        title: "Plan flow",
        nodes: [{ id: "a", label: "Plan", state: "ok" }, { id: "b", label: "Build", state: "ok" }],
        edges: [{ from: "a", to: "b" }],
      },
      { kind: "bars", title: "Tests passed", unit: "tests", items: [{ label: "Round 1", value: 12, of: 14, say: "12 of 14" }] },
      { kind: "table", title: "Checks", head: ["Check", "Result"], rows: [["Lint", "passed"]] },
    ],
  };
  const events = [
    { at: "2026-12-01T10:00:00.000Z", type: "start", mode: "build", goal: "Build a cache" },
    { at: "2026-12-01T10:01:00.000Z", type: "phase", phase: "plan", plain: "Sizing the job.", skip: ["Wildcard"], why: "No fork." },
    { at: "2026-12-01T10:02:00.000Z", type: "said", who: "Lead", model: "claudeAgent:claude-opus-5-5", ok: true, plain: "Drafted the plan.", text: { summary: "One small lane." } },
    { at: "2026-12-01T10:03:00.000Z", type: "debate", from: "Questioner", to: "Lead", stance: "dispute", about: "eviction", plain: "Asked about eviction.", text: "What happens when full?" },
    { at: "2026-12-01T10:04:00.000Z", type: "phase", phase: "build", plain: "Building." },
    { at: "2026-12-01T10:10:00.000Z", type: "job", label: "Cache module", model: "antigravity:gemini-4-hydrogen", state: "done", seconds: 360, why: "strong on coding", plain: "Built the cache.", text: "Added LRU." },
    { at: "2026-12-01T10:11:00.000Z", type: "gate", name: "build", ok: true, plain: "All passed.", results: [{ name: "test", ok: true }] },
    { at: "2026-12-01T10:12:00.000Z", type: "end", ok: true, plain: "Everything passed." },
  ];
  const spend = {
    total: { tokens: 120000, usd: 0.42, priced: true },
    models: [{ model: "claudeAgent:claude-opus-5-5", used: 1, tokens: 120000, cached: 60000, usd: 0.42 }],
  };
  const html = htmlReport(rep, events, spend);
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<svg class="chart"/, "includes inline SVG visuals");
  assert.match(html, /Who did what, and why/);
  assert.match(html, /Where the time went/);
  assert.match(html, /Skipped: Wildcard/);
  assert.match(html, /Questioner → Lead/);
  assert.match(html, /Why this model: strong on coding/);
  assert.match(html, /120k/);
  assert.match(html, /\$0\.42/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/, "must escape untrusted text");
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});
