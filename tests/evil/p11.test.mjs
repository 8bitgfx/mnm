// Hidden tests for P11: default run Lead effort follows Dispatcher, falls back to high, and straight build uses high.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sized, swarm } from "../../swarm/test/fake-swarm.mjs";
import { effortOf } from "./_helper.mjs";

const planLead = ({ dir }) => ({
  worktree: dir,
  decision: "Use A.",
  why: "Clear.",
  claims: [{ text: "A works", how: "checked" }],
  rejected: [],
  unsure: [],
  next: [],
});
const planReferee = () => ({ verdicts: [{ n: 1, state: "held", how: "verified" }] });

// Contract: "P11: In a run with default settings the Lead gets the level the Dispatcher picked, and high when the Dispatcher gives no answer; a straight build with default settings uses high."
test("P11 default settings: Lead gets the level the Dispatcher picked", async () => {
  for (const picked of ["low", "medium", "max"]) {
    const { out, t3 } = await swarm(
      { ...sized("small", [], picked), lead: planLead, referee: planReferee },
      {},
      { config: { mode: "plan", ask: false, council: { debate: false } } },
    );
    assert.equal(out.ok, true, JSON.stringify(out));
    const lead = t3.seen.find((s) => s.name === "lead");
    assert.ok(lead, "expected lead step");
    assert.equal(effortOf(lead), picked, `dispatcher picked ${picked}`);
  }
});

// Contract: "P11: ... and high when the Dispatcher gives no answer"
test("P11 default settings: Lead gets high when Dispatcher gives no answer", async () => {
  const { out, t3 } = await swarm(
    {
      dispatcher: () => { throw new Error("dispatcher unavailable"); },
      questioner: () => ({}),
      lead: planLead,
      referee: planReferee,
    },
    {},
    { config: { mode: "plan", ask: false, council: { debate: false } } },
  );
  assert.equal(out.ok, true, JSON.stringify(out));
  const lead = t3.seen.find((s) => s.name === "lead");
  assert.ok(lead, "expected lead step");
  assert.equal(effortOf(lead), "high");
});

// Contract: "P11: ... a straight build with default settings uses high."
test("P11 straight build with default settings uses high for Lead", async () => {
  const { out, t3 } = await swarm(
    {},
    {},
    { config: { mode: "build", straight: true } },
  );
  assert.equal(out.ok, true, JSON.stringify(out));
  const lead = t3.seen.find((s) => s.name === "lead");
  assert.ok(lead, "expected lead step");
  assert.equal(effortOf(lead), "high");
});
