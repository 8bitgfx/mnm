// P8: report.md of a finished build starts with a # title, holds at least one mermaid block starting
// with flowchart TD and one starting with xychart-beta horizontal, has the sections What came out,
// What is different now, and why, How the team worked, Where the time went and What is left or uncertain,
// and ends with a folded details block named Technical details.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm } from "./_helper.mjs";

// P8: "report.md of a finished build starts with a # title, holds at least one mermaid block starting with flowchart TD and one starting with xychart-beta horizontal, has the sections What came out, What is different now, and why, How the team worked, Where the time went and What is left or uncertain, and ends with a folded details block named Technical details."
test("P8 markdown of a finished build has required title, mermaid charts, sections, and trailing Technical details", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const { markdown } = await loadMnm("reportmd.mjs");
  const rep = reportOf(buildEvents({
    simple: {
      answer: "Lookups are now cached.",
      why: ["Tests pass."],
      sure: "All checks passed.",
      name: "Add lookup cache",
      changes: [{ before: "Hits DB every time", now: "Uses in-memory cache", why: "Faster responses" }],
      how: "Built the cache and ran all checks.",
      left: [],
    },
  }), { run: "r1" });
  const md = markdown(rep);

  assert.match(md, /^# Add lookup cache\r?\n/, "must start with # <title>");
  assert.match(md, /\*\*.*✅.*\*\*|✅.*\*\*/, "must include bold verdict with ✅");
  assert.match(md, /```mermaid\r?\nflowchart TD\b/);
  assert.match(md, /```mermaid\r?\nxychart-beta horizontal\b/);
  for (const heading of [
    "## What came out",
    "## What is different now, and why",
    "## How the team worked",
    "## Where the time went",
    "## What is left or uncertain",
  ]) {
    assert.ok(md.includes(heading), `missing section "${heading}"`);
  }
  assert.match(md.trimEnd(), /<details>[\s\S]*<summary>Technical details<\/summary>[\s\S]*<\/details>$/);
});

// Contract: "The plain part, apart from words of the plan, the goal and the jobs, has no file paths, commands or branch names written by code."
test("P8 plain part before Technical details leaks no code-injected branch names, commands, or file paths", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const { markdown } = await loadMnm("reportmd.mjs");
  const rep = reportOf(buildEvents({
    goal: "Make lookups faster",
    gates: [{ at: "2026-01-01T00:06:00.000Z", type: "gate", name: "final", ok: true, results: [{ name: "lint", ok: true, cmd: "SECRET_LINT_CMD --strict" }] }],
    end: { branch: "mnm/secret-branch-999/main", files: ["src/internal/secret_file_path.mjs"] },
  }), { run: "r1" });
  const md = markdown(rep);
  const plainPart = md.slice(0, md.indexOf("<details>"));
  assert.doesNotMatch(plainPart, /mnm\/secret-branch-999\/main/);
  assert.doesNotMatch(plainPart, /SECRET_LINT_CMD/);
  assert.doesNotMatch(plainPart, /src\/internal\/secret_file_path\.mjs/);
  // Technical details should still keep them
  const detailsPart = md.slice(md.indexOf("<details>"));
  assert.match(detailsPart, /mnm\/secret-branch-999\/main/);
  assert.match(detailsPart, /SECRET_LINT_CMD/);
  assert.match(detailsPart, /src\/internal\/secret_file_path\.mjs/);
});
