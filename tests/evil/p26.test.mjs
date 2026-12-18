// P26: A run that is stopped or cancelled with showAndTell on gets a final report
// with the verdict Stopped before it was finished, without an AI call.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { install } from "../../swarm/test/fake-t3.mjs";
import { project, script } from "../../swarm/test/fake-swarm.mjs";
import { loadMnm } from "./_helper.mjs";

// P26: "A run that is stopped or cancelled with showAndTell on gets a final report with the verdict Stopped before it was finished, without an AI call."
// Contract: "For a stopped run the title is 'What happened' and the text is end.summary. ... Interim reports and reports of stopped runs use no AI."
test("P26 cancelled run writes final report with Stopped verdict, What happened block, and zero Explainer calls", async () => {
  const { readReport } = await loadMnm("showtell.mjs");
  fs.mkdirSync(process.env.MNM_HOME, { recursive: true });
  fs.writeFileSync(path.join(process.env.MNM_HOME, "swarm.json"), JSON.stringify({ mode: "build", simple: true, showAndTell: true }));

  let cancelRun;
  const agents = script({
    work: () => new Promise(() => { cancelRun("user hit stop"); }),
    explain: () => ({ answer: "Should never be called", why: [], sure: "No" }),
  });
  const t3 = install({ agents, answers: { "Round?": "You decide" } });
  cancelRun = t3.cancel;

  await import(`../../swarm/mnm-swarm.ts?p26cancel=${Date.now()}`);
  const runId = `p26-cancel-${Date.now()}`;
  const out = await t3.run({ project: project(), goal: "Build something big" }, runId);
  assert.equal(out, null, "cancelled run returns null");

  assert.equal(t3.seen.filter((s) => s.name.startsWith("explain")).length, 0, "stopped/cancelled run must make zero Explainer calls");

  const got = readReport(runId);
  assert.ok(got, "cancelled run with showAndTell on must still write a final report");
  assert.equal(got.report.final, true);
  assert.equal(got.report.ok, false);
  assert.equal(got.report.verdict, "Stopped before it was finished");
  assert.ok(got.report.blocks.some((b) => b.kind === "text" && b.title === "What happened"), "expected 'What happened' block");
});
