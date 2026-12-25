// Test results that come in after their helper had to stop, or after the whole run.
import assert from "node:assert/strict";
import fs from "node:fs";
import { after, test } from "node:test";
import { project, tmp } from "./fake-swarm.mjs";
import { result } from "../mnm/contact/follow.mjs";
import { afterEnd, landed, lateFile, latePoints, stillOut } from "../mnm/run/late.mjs";
import { note } from "../mnm/run/runs.mjs";

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("only a finished test goes to the Lead, once, and a long log keeps its end", () => {
  const t = { ask: "Is half size as good?", file: lateFile("r-late", "try 1"), told: false };
  assert.equal(landed(t.file), null); assert.deepEqual(latePoints([t]), []);
  assert.match(stillOut([t])[0], /Is half size as good\?.*lands in .*try-1\.txt/);
  fs.writeFileSync(t.file, `distance\n${"x\n".repeat(3000)}DONE 50 cases: 0.040`);
  const [p] = latePoints([t]);
  assert.match(p.text, /DONE 50 cases: 0\.040$/); assert.ok(p.text.length < 1600);
  t.told = true; assert.deepEqual([latePoints([t]), stillOut([t])], [[], []]);
});

test("what comes in after the run is shown with its outcome, and what came before isn't shown again", () => {
  const run = "r-after", before = lateFile(run, "before");
  note(run, { type: "start", goal: "g", project: project() });
  fs.writeFileSync(before, "DONE 3 cases: fine"); fs.utimesSync(before, 1e9, 1e9);
  note(run, { type: "end", ok: true, summary: "Use A.", answer: { decision: "Use A.", why: "It holds.", claims: [], rejected: [], unsure: [], next: [] } });
  assert.doesNotMatch(result(run), /after the end/);
  const file = lateFile(run, "slow"); fs.writeFileSync(file, "DONE 50 cases: worse"); fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  assert.match(result(run), /Came in after the end[^]*DONE 50 cases: worse/); assert.doesNotMatch(result(run), /3 cases/);
  assert.deepEqual(afterEnd("r-none", "2026-01-01"), []);
});
