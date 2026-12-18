// P27: If the report can't be written, for example because a file stands where its folder should be,
// the run still ends with the same result and no report event is logged.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { note } from "../../swarm/mnm/runs.mjs";
import { swarm } from "../../swarm/test/fake-swarm.mjs";
import { loadMnm } from "./_helper.mjs";

// P27: "If the report can't be written, for example because a file stands where its folder should be, the run still ends with the same result and no report event is logged."
test("P27 file blocking report directory does not fail the build and logs no report event", async () => {
  const { out, events } = await swarm(
    {},
    { "Round?": "You decide" },
    {
      config: { showAndTell: true, simple: false },
      before: (run) => {
        const runsDir = path.join(process.env.MNM_HOME, "runs");
        fs.mkdirSync(runsDir, { recursive: true });
        fs.writeFileSync(path.join(runsDir, run), "blocking file where folder should be");
      },
    },
  );
  assert.equal(out.ok, true, "build result must stay ok even when report cannot be written");
  assert.equal(events.filter((e) => e.type === "report").length, 0, "no report event may be logged on write failure");
  assert.equal(events.at(-1)?.type, "end", "end event must still be logged");
});

// Contract: "They never throw and never fail or stop a run: any error gives null."
test("P27 finalReport returns null without throwing when reportDir is blocked by a file", async () => {
  const { finalReport, reportDir } = await loadMnm("showtell.mjs");
  const run = `p27-blocked-${Date.now()}`;
  note(run, { type: "start", mode: "build", goal: "Test", project: "/p", runId: run, showAndTell: true });
  note(run, { type: "end", ok: true, summary: "Done." });
  fs.writeFileSync(reportDir(run), "not a directory");

  const ev = await finalReport(run);
  assert.equal(ev, null);
});
