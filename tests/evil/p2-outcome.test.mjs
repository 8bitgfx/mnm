import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { freeze, lead } from "./helper.mjs";

const url = new URL("../../swarm/mnm/outcome.mjs", import.meta.url).href;
const FIVE = ["outcomeOf", "needsLeadHeadline", "formatLead", "withLead", "finalizeSimple"];

// "Importing swarm/mnm/outcome.mjs in plain Node 22 works without global Schema"
test("P2 outcome.mjs loads in a plain Node without T3's globals", () => {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(url)}); console.log(typeof globalThis.Schema, ${JSON.stringify(FIVE)}.every((f) => typeof m[f] === "function"));`], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "undefined true");
});

// Contract: the exact object for end.answer; "preserves notes, askedStatus, and bestLead for plan-mode ends"
test("P2 a plan's outcome keeps its notes, status and lead, also a thin one, and invents no keys for an old run", async () => {
  const { outcomeOf } = await import(url);
  const answer = {
    decision: "d", why: "w", claims: [{ text: "A", state: "checked", mark: "held when tested", how: "h" }, { text: "B", state: "unsure", how: "h" }],
    rejected: [{ option: "o", why: "y" }], unsure: ["u"], next: ["n"],
  };
  const old = { decision: "d", why: "w", reasons: [{ text: "A", tested: "held when tested" }, { text: "B", tested: "unsure" }], rejected: answer.rejected, nobodyKnows: ["u"], next: ["n"], careful: [], notes: [] };
  assert.deepEqual(outcomeOf(freeze({ ok: true, answer })), old);
  const bestLead = lead({ strength: "thin" });
  assert.deepEqual(
    outcomeOf(freeze({ ok: true, unproven: ["c"], notes: ["less than hoped: 8%"], answer: { ...answer, askedStatus: "supported", bestLead } })),
    { ...old, careful: ["c"], notes: ["less than hoped: 8%"], askedStatus: "supported", bestLead },
  );
});

// Contract: the exact object without end.answer; "preserves notes, score (including archive), askedStatus, and bestLead for build-mode ends"
test("P2 a build's outcome keeps its notes, score with near misses, status and lead, and an old log without the lists still works", async () => {
  const { outcomeOf } = await import(url);
  assert.deepEqual(outcomeOf({ ok: false, summary: "s" }), { summary: "s", finished: false, checks: [], notDone: [], problems: [], notChecked: [], notes: [] });
  const score = { before: 5, after: 40, tries: 4, archive: [{ name: "try 1.2", model: "m", angle: "a", idea: "i", score: 39, spread: 0 }] };
  assert.deepEqual(
    outcomeOf(freeze({ ok: true, summary: "s", checks: ["test: passed"], unfinished: ["x"], openFindings: ["y"], unproven: ["z"], notes: ["n"], score, askedStatus: "failed", bestLead: lead() })),
    { summary: "s", finished: true, checks: ["test: passed"], notDone: ["x"], problems: ["y"], notChecked: ["z"], notes: ["n"], score, askedStatus: "failed", bestLead: lead() },
  );
});

// Contract: "re-export all five from swarm/mnm/explain.mjs"
test("P2 explain.mjs hands on the very same five functions", async () => {
  const mine = await import(url);
  const { install } = await import("../../swarm/test/fake-t3.mjs");
  install({ agents: () => ({}) }); // explain.mjs is part of the workflow, so it may need the globals
  const theirs = await import("../../swarm/mnm/explain.mjs");
  for (const f of FIVE) { assert.equal(typeof mine[f], "function", f); assert.equal(theirs[f], mine[f], f); }
});
