// P11: With several rounds of checks, the checks in How the team worked say in which round they passed,
// or that they still fail and after how many rounds.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm, t } from "./_helper.mjs";

// P11: "With several rounds of checks, the checks in How the team worked say in which round they passed, or that they still fail and after how many rounds."
test("P11 How the team worked names passing round after multiple gate rounds and ignores claims gates", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const rep = reportOf(buildEvents({
    gates: [
      { at: t(4), type: "gate", name: "claims", ok: true, results: [] },
      { at: t(5), type: "gate", name: "round 1", ok: false, results: [{ name: "test", ok: false }] },
      { at: t(6), type: "gate", name: "round 2", ok: false, results: [{ name: "test", ok: false }] },
      { at: t(7), type: "gate", name: "round 3", ok: true, results: [{ name: "test", ok: true }] },
    ],
  }), { run: "r1" });
  const flow = rep.blocks.find((b) => b.kind === "flow" && b.title === "How the team worked");
  assert.ok(flow, "expected 'How the team worked' flow");
  const checksNode = flow.nodes.find((n) => /Automatic checks/i.test(n.label));
  assert.ok(checksNode, "expected Automatic checks node");
  assert.match(checksNode.label, /passed.*round 3|round 3.*passed/i);
  assert.equal(checksNode.state, "ok");
});

// P11: "...or that they still fail and after how many rounds."
test("P11 How the team worked states still failing and round count when all rounds fail", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const rep = reportOf(buildEvents({
    gates: [
      { at: t(5), type: "gate", name: "round 1", ok: false, results: [{ name: "test", ok: false }] },
      { at: t(6), type: "gate", name: "round 2", ok: false, results: [{ name: "test", ok: false }] },
      { at: t(7), type: "gate", name: "round 3", ok: false, results: [{ name: "test", ok: false }] },
    ],
    end: { ok: false },
  }), { run: "r1" });
  const flow = rep.blocks.find((b) => b.kind === "flow" && b.title === "How the team worked");
  assert.ok(flow);
  const checksNode = flow.nodes.find((n) => /Automatic checks/i.test(n.label));
  assert.ok(checksNode);
  assert.match(checksNode.label, /fail.*3 rounds/i);
  assert.equal(checksNode.state, "bad");
});
