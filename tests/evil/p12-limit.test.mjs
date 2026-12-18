// P12: a Wildcard who breaks down, also at a limit, is let go: nobody takes over and nobody waits.
import assert from "node:assert/strict";
import { test } from "node:test";
import { swarm } from "../../swarm/test/fake-swarm.mjs";
import { turns } from "./help.mjs";

test("P12 no retry and no second model when the Wildcard fails or reaches its limit, and the run ends well without it", async () => {
  // "Cost cap: Wildcard runs at most 1 AI turn per plan or build run (no retries, no second-model escalation)."
  const answer = ({ dir }) => ({ worktree: dir, decision: "Use A.", why: "Fast.", claims: [{ text: "A is fast", how: "ran it" }], rejected: [], unsure: [], next: [] });
  const council = { lead: answer, referee: () => ({ verdicts: [{ n: 1, state: "held", how: "tried it" }] }) };
  // The limit comes last: a model that reached it is left alone for a while, also by the next run.
  for (const reason of ["boom", "Claude usage limit reached"]) {
    const broken = () => { throw new Error(reason); };
    for (const [mode, over] of [["build", {}], ["plan", council]]) {
      const { out, names } = await swarm({ ...over, wildcard: broken }, { "Round?": "No" }, { config: { mode } }), about = `${mode}, ${reason}`;
      assert.equal(out.ok, true, `${about}: ${JSON.stringify(out)}`);
      assert.deepEqual(turns(names), ["wildcard"], about);
    }
  }
});
