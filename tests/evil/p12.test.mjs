// Hidden tests for P12: plan phase text says "Thinking: Light/Balanced/Deep/Deepest." only when auto, never "Reasoning level".
import assert from "node:assert/strict";
import { test } from "node:test";
import { LEVELS } from "../../swarm/mnm/config.mjs";
import { sized, swarm } from "../../swarm/test/fake-swarm.mjs";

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

const EXPECTED = [
  ["low", "Thinking: Light."],
  ["medium", "Thinking: Balanced."],
  ["high", "Thinking: Deep."],
  ["max", "Thinking: Deepest."],
];

// Contract: "P12: When the level was left to MnM, the plan phase text contains \"Thinking: Light.\", \"Thinking: Balanced.\", \"Thinking: Deep.\" or \"Thinking: Deepest.\" for low, medium, high and max, and not \"Reasoning level\"."
test("P12 auto effort emits Thinking: Light/Balanced/Deep/Deepest and never Reasoning level", async () => {
  for (const [level, want] of EXPECTED) {
    const { out, events } = await swarm(
      { ...sized("small", [], level), lead: planLead, referee: planReferee },
      {},
      { config: { mode: "plan", ask: false, council: { debate: false } } },
    );
    assert.equal(out.ok, true, JSON.stringify(out));
    const planPhase = events.find((e) => e.type === "phase" && e.phase === "plan");
    assert.ok(planPhase, `missing plan phase event for ${level}`);
    const text = `${planPhase.plain ?? ""} ${planPhase.why ?? ""}`;
    assert.ok(text.includes(want), `expected "${want}" in "${text}"`);
    assert.ok(!text.includes("Reasoning level"), `unexpected "Reasoning level" in "${text}"`);
  }
});

// Contract: "P12: ... When the user set a level, it contains neither."
test("P12 explicit user effort emits neither Thinking: nor Reasoning level", async () => {
  for (const level of ["low", "max"]) {
    const { out, events } = await swarm(
      { ...sized("small", [], "high"), lead: planLead, referee: planReferee },
      {},
      { config: { mode: "plan", ask: false, council: { debate: false }, effort: LEVELS[level] } },
    );
    assert.equal(out.ok, true, JSON.stringify(out));
    const planPhase = events.find((e) => e.type === "phase" && e.phase === "plan");
    assert.ok(planPhase, `missing plan phase event for explicit ${level}`);
    const text = `${planPhase.plain ?? ""} ${planPhase.why ?? ""}`;
    assert.ok(!text.includes("Thinking:"), `unexpected "Thinking:" in "${text}"`);
    assert.ok(!text.includes("Reasoning level"), `unexpected "Reasoning level" in "${text}"`);
  }
});
