// What a run's own log says about its time.
import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeRun } from "../mnm/reports/bench.mjs";
import { asleep, tookOf } from "../mnm/run/runs.mjs";

const at = (minutes) => new Date(Date.parse("2026-12-01T00:00:00Z") + minutes * 60000).toISOString();

test("a night in which the computer was off counts for nobody", () => {
  const events = [
    { at: at(0), type: "start", mode: "build" }, { at: at(0), type: "phase", phase: "build" }, { at: at(30), type: "phase", phase: "review" },
    { at: at(35), type: "thinking", who: "Checker" }, { at: at(35 + 41 * 60), type: "said", who: "MnM", plain: "Goes on where it was cut off." },
    { at: at(45 + 41 * 60), type: "phase", phase: "done" }, { at: at(45 + 41 * 60), type: "end", ok: true },
  ];
  assert.equal(asleep(events).length, 1);
  assert.deepEqual(tookOf(events), { build: 30, review: 15 });
  assert.ok(summarizeRun("r", events).minutes <= 46, `${summarizeRun("r", events).minutes} minutes`);
  const short = events.map((e, i) => (i === 4 ? { ...e, at: at(36) } : e));
  assert.deepEqual(asleep(short), [], "a restart of a minute is part of the work");
});
