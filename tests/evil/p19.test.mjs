// P19: The verdict follows the contract's order: a run with end.outcome set is Stopped before it was finished,
// a build with ok false is Not everything works yet, and a build with ok true but something unproven is
// Done, but not everything could be checked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm, planEvents } from "./_helper.mjs";

// P19: "The verdict follows the contract's order: a run with end.outcome set is Stopped before it was finished, a build with ok false is Not everything works yet, and a build with ok true but something unproven is Done, but not everything could be checked."
test("P19 build verdicts follow exact precedence order", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const cases = [
    // outcome beats idle and ok:true
    { end: { outcome: "cancelled", idle: true, ok: true, unproven: ["x"] }, verdict: "Stopped before it was finished", ok: false },
    { end: { outcome: "stopped", ok: false }, verdict: "Stopped before it was finished", ok: false },
    // idle + ok beats unproven
    { end: { idle: true, ok: true, unproven: [] }, verdict: "Nothing had to be built", ok: true },
    // ok:false beats unproven
    { end: { ok: false, unproven: ["x"] }, verdict: "Not everything works yet", ok: false },
    // ok:true + non-empty unproven
    { end: { ok: true, unproven: ["Safari untested"] }, verdict: "Done, but not everything could be checked", ok: true },
    // clean pass
    { end: { ok: true, unproven: [] }, verdict: "Done, and it passed every check", ok: true },
  ];
  for (const c of cases) {
    const rep = reportOf(buildEvents({ end: c.end }), { run: "r1" });
    assert.equal(rep.verdict, c.verdict, JSON.stringify(c.end));
    assert.equal(rep.ok, c.ok, JSON.stringify(c.end));
  }
});

// Contract: plan verdicts and interim verdict
test("P19 plan verdicts and interim verdict follow exact precedence order", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const cases = [
    { end: { outcome: "stopped", ok: true }, verdict: "Stopped before it was finished", ok: false },
    { end: { ok: false, unproven: ["x"] }, verdict: "Part of the answer did not hold", ok: false },
    { end: { ok: true, unproven: ["Latency estimate"] }, verdict: "Answered, but not everything is confirmed", ok: true },
    { end: { ok: true, unproven: [] }, verdict: "Answered, and it held when tested", ok: true },
  ];
  for (const c of cases) {
    const rep = reportOf(planEvents({ end: c.end }), { run: "p1" });
    assert.equal(rep.verdict, c.verdict, JSON.stringify(c.end));
    assert.equal(rep.ok, c.ok, JSON.stringify(c.end));
  }
  const interim = reportOf(buildEvents({ end: null }), { run: "r1", file: "step-1-plan", step: "plan" });
  assert.equal(interim.verdict, "Still working");
  assert.equal(interim.ok, null);
});
