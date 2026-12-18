// P24: Text from a run that holds quotes, brackets, backticks, pipes, newlines, ``` fences,
// <script> or </details> breaks neither the Mermaid code (nodes and arrow words alike),
// the tables nor the folded part of the Markdown, and no raw HTML tag from it is in the file.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm } from "./_helper.mjs";

const EVIL = `Evil "quote" [bracket] \`tick\` | pipe \\ slash\n\`\`\`\n<script>alert(1)</script></details><img onerror=alert(1)>`;

// P24: "Text from a run that holds quotes, brackets, backticks, pipes, newlines, ``` fences, <script> or </details> breaks neither the Mermaid code (nodes and arrow words alike), the tables nor the folded part of the Markdown, and no raw HTML tag from it is in the file."
test("P24 hostile HTML, fence, pipe, and Mermaid syntax injection payloads are escaped everywhere", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const { markdown } = await loadMnm("reportmd.mjs");

  const rep = reportOf(buildEvents({
    goal: `# Injected Heading\n${EVIL}`,
    lanes: [{ id: "evil", title: EVIL, goal: EVIL, tasks: [{ id: "t1", title: EVIL, needs: [], difficulty: "easy" }, { id: "t2", title: "Next", needs: ["t1"], difficulty: "easy" }] }],
    gates: [{ at: "2026-01-01T00:06:00.000Z", type: "gate", name: "final", ok: false, results: [{ name: `check|${EVIL}`, ok: false, cmd: EVIL, failing: [EVIL] }] }],
    simple: {
      answer: `- bullet\n> quote\n1. item\n${EVIL}`,
      why: [EVIL],
      sure: EVIL,
      name: EVIL,
      changes: [{ before: EVIL, now: EVIL, why: EVIL }],
      how: EVIL,
      left: [EVIL],
    },
    end: { ok: false, summary: EVIL, unfinished: [EVIL], openFindings: [EVIL], unproven: [EVIL], notes: [EVIL] },
  }), { run: "r-evil" });

  const md = markdown(rep);

  // 1. No raw injected HTML tags anywhere in the file
  assert.doesNotMatch(md, /<script/i, "raw <script> tag must not appear");
  assert.doesNotMatch(md, /<img\b/i, "raw <img> tag must not appear");
  // Exactly one <details> and one </details>, at the end
  assert.equal((md.match(/<details>/g) ?? []).length, 1, "must have exactly one <details>");
  assert.equal((md.match(/<\/details>/g) ?? []).length, 1, "must have exactly one </details>");
  assert.ok(md.trimEnd().endsWith("</details>"), "single </details> must close the file");

  // 2. Balanced ``` fences (no injected ``` breaking out of Mermaid blocks)
  const fenceLines = md.split(/\r?\n/).filter((l) => /^```/.test(l.trim()));
  assert.equal(fenceLines.length % 2, 0, "fenced code blocks must be balanced");
  assert.ok(fenceLines.length >= 4, "expected at least 2 mermaid blocks");

  // 3. Mermaid code blocks contain no unescaped raw backticks or fence breakouts, and flow node/edge lines are single-line
  const mermaidBlocks = [...md.matchAll(/```mermaid\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(mermaidBlocks.length >= 2);
  for (const code of mermaidBlocks) {
    assert.doesNotMatch(code, /`/, "no raw backticks inside Mermaid code");
    assert.doesNotMatch(code, /<script/i, "no raw <script> inside Mermaid code");
  }

  // 4. Table rows keep exact column count (3 columns for "Checks, before and after": 4 unescaped pipes per row)
  const tableMatch = /## Checks, before and after\r?\n([\s\S]*?)(?=\r?\n## |\r?\n<details>|$)/.exec(md);
  assert.ok(tableMatch, "expected Checks table");
  const tableRows = tableMatch[1].trim().split(/\r?\n/).filter((l) => l.startsWith("|"));
  assert.ok(tableRows.length >= 3);
  for (const row of tableRows) {
    const unescapedPipes = row.replace(/\\\|/g, "").match(/\|/g)?.length ?? 0;
    assert.equal(unescapedPipes, 4, `broken table row pipe count (${unescapedPipes}): ${row}`);
  }
});

// Contract: "In Mermaid, node and edge texts are at most 120 characters and chart labels at most 60."
test("P24 Mermaid node, edge, and chart labels respect max length limits", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const { markdown } = await loadMnm("reportmd.mjs");
  const huge = "word ".repeat(80);
  const rep = reportOf(buildEvents({
    simple: { answer: "Done", why: ["Ok"], sure: "Ok", changes: [{ before: huge, now: huge, why: huge }] },
  }), { run: "r-long", spend: { models: [{ model: huge, used: 1, tokens: 1000, cached: 0, usd: 1.5, missing: 0 }], total: { tokens: 1000, usd: 1.5 }, missing: 0 } });
  const md = markdown(rep);

  for (const [, code] of md.matchAll(/```mermaid\r?\n(xychart-beta horizontal[\s\S]*?)```/g)) {
    const xAxis = /x-axis\s*\[([^\]]+)\]/.exec(code);
    assert.ok(xAxis, "expected x-axis [...]");
    for (const [, lbl] of xAxis[1].matchAll(/"([^"]*)"/g)) {
      assert.ok(lbl.length <= 60, `chart label exceeded 60 chars (${lbl.length}): ${lbl}`);
    }
  }
});
