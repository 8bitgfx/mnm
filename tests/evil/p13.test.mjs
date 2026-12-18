// P13: With simple and showAndTell both off, no Explainer agent is asked.
// With either or both on and an Explainer that answers, exactly one is asked in the run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { swarm } from "../../swarm/test/fake-swarm.mjs";

const explain = () => ({
  answer: "Done.", why: ["Tests passed."], sure: "Checked.",
  name: "Add numbers", changes: [{ before: "None", now: "Adder", why: "Needed" }], how: "Built it.", left: [],
});

// P13: "With simple and showAndTell both off, no Explainer agent is asked."
test("P13 both simple and showAndTell off invokes zero Explainers", async () => {
  const { t3 } = await swarm({ explain }, { "Round?": "You decide" }, { config: { simple: false, showAndTell: false } });
  assert.equal(t3.seen.filter((s) => s.name.startsWith("explain")).length, 0);
});

// P13: "With either or both on and an Explainer that answers, exactly one is asked in the run."
test("P13 simple or showAndTell or both on invokes Explainer exactly once", async () => {
  for (const cfg of [
    { simple: true, showAndTell: true },
    { simple: false, showAndTell: true },
    { simple: true, showAndTell: false },
  ]) {
    const { t3 } = await swarm({ explain }, { "Round?": "You decide" }, { config: cfg });
    const calls = t3.seen.filter((s) => s.name.startsWith("explain"));
    assert.equal(calls.length, 1, `expected exactly 1 Explainer call for ${JSON.stringify(cfg)}, got ${calls.length}`);
  }
});
