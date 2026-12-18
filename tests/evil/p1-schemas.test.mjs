import assert from "node:assert/strict";
import { test } from "node:test";
import { install } from "../../swarm/test/fake-t3.mjs";
import { lead } from "./helper.mjs";

install({ agents: () => ({}) }); // sets the global Schema, as T3 does
const Shape = await import("../../swarm/mnm/schemas.mjs");
const read = (name, v) => globalThis.Schema.decodeUnknownSync(Shape[name])(v);

const decision = { decision: "d", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: "/x" };
const { worktree, ...answer } = decision;
const base = { Decision: decision, Final: { ...decision, rulings: [] }, Answer: answer, Simple: { answer: "a", why: [], sure: "s" } };
const result = { branch: "", ok: true, summary: "s", size: "", checks: [], unfinished: [], droppedTests: [], openFindings: [], notes: [], unproven: [] };
const miss = { name: "try 1.2", model: "m", angle: "a", idea: "i", score: 1.5, spread: 0 };

// "Decision, Final, Answer, and Simple accept optional askedStatus ... and optional bestLead ..., and remain backwards compatible when omitted"
test("P1 all four shapes keep askedStatus and bestLead, every grade of them, and still read what has neither", () => {
  for (const [name, v] of Object.entries(base)) {
    assert.deepEqual(read(name, v), v, `${name} without the new fields`);
    for (const askedStatus of ["supported", "mixed", "failed"]) {
      for (const strength of ["established", "suggestive", "thin"]) {
        const full = { ...v, askedStatus, bestLead: lead({ strength }) };
        assert.deepEqual(read(name, full), full, `${name} lost a field`);
      }
    }
    assert.deepEqual(read(name, { ...v, askedStatus: "mixed" }), { ...v, askedStatus: "mixed" }, `${name}: each is optional by itself`);
  }
});

// "reject invalid enum values or missing bestLead fields when provided"
test("P1 a wrong status, a wrong grade or a lead with a hole is refused by all four shapes", () => {
  for (const [name, v] of Object.entries(base)) {
    for (const askedStatus of ["Failed", "unclear", "", 1]) assert.throws(() => read(name, { ...v, askedStatus }), `${name} took askedStatus ${askedStatus}`);
    for (const strength of ["strong", "Suggestive", ""]) assert.throws(() => read(name, { ...v, bestLead: lead({ strength }) }), `${name} took strength ${strength}`);
    for (const key of Object.keys(lead())) {
      const { [key]: _, ...hole } = lead();
      assert.throws(() => read(name, { ...v, bestLead: hole }), `${name} took a lead without ${key}`);
    }
  }
});

// "Result.score accepts optional archive entries"; contract: NearMiss has name, model, angle, idea, score, spread and an optional note; Result has both fields too
test("P1 a result keeps its near misses, its status and its lead, and refuses a near miss without a score", () => {
  const score = { before: null, after: 2, tries: 3 };
  assert.deepEqual(read("Result", { ...result, score }), { ...result, score });
  const full = { ...result, score: { ...score, archive: [miss, { ...miss, note: "n" }] }, askedStatus: "failed", bestLead: lead() };
  assert.deepEqual(read("Result", full), full);
  for (const key of ["name", "model", "angle", "idea", "score", "spread"]) {
    const { [key]: _, ...hole } = miss;
    assert.throws(() => read("Result", { ...result, score: { ...score, archive: [hole] } }), `took a near miss without ${key}`);
  }
});

// Contract: "Export: AskedStatus, LeadStrength, BestLead"
test("P1 the three new shapes are exported and work alone", () => {
  assert.equal(read("AskedStatus", "failed"), "failed"); assert.throws(() => read("AskedStatus", "thin"));
  assert.equal(read("LeadStrength", "thin"), "thin"); assert.throws(() => read("LeadStrength", "failed"));
  assert.deepEqual(read("BestLead", lead()), lead());
});
