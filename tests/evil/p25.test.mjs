// P25: reportOf and markdown do not throw on an empty event list or on events with missing fields.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadMnm } from "./_helper.mjs";

// P25: "reportOf and markdown do not throw on an empty event list or on events with missing fields."
test("P25 reportOf and markdown survive empty and nullish event lists", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const { markdown } = await loadMnm("reportmd.mjs");

  for (const input of [[], [null, undefined, {}, { type: "unknown" }]]) {
    const rep = reportOf(input, { run: "empty" });
    assert.ok(rep && typeof rep === "object");
    assert.ok(Array.isArray(rep.blocks));
    assert.equal(rep.blocks.at(-1)?.kind, "details");
    const md = markdown(rep);
    assert.equal(typeof md, "string");
    assert.ok(md.length > 0);
  }
});

// P25: "...or on events with missing fields."
test("P25 reportOf and markdown survive events with missing or wrong-typed fields", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const { markdown } = await loadMnm("reportmd.mjs");

  const weirdEvents = [
    { type: "start" },
    { type: "phase" },
    { type: "phase", phase: "build", at: "not-a-date" },
    { type: "plan" },
    { type: "plan", lanes: [null, {}, { id: 123, tasks: [null, {}] }] },
    { type: "job" },
    { type: "job", state: "done", lane: "x", text: 42 },
    { type: "gate" },
    { type: "gate", name: "g", results: [null, {}, { name: "test", counts: { passed: NaN, failed: -1 } }] },
    { type: "simple" },
    { type: "simple", changes: [null, {}], why: "not-an-array", left: "not-an-array" },
    { type: "end" },
    { type: "end", answer: {} },
  ];
  const rep = reportOf(weirdEvents, { run: "weird", spend: { models: [null, {}] } });
  assert.ok(rep && Array.isArray(rep.blocks));
  assert.equal(rep.blocks.at(-1)?.kind, "details");
  const md = markdown(rep);
  assert.equal(typeof md, "string");
  assert.ok(md.startsWith("# "));
});
