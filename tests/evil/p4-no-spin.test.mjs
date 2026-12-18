import assert from "node:assert/strict";
import { test } from "node:test";
import { lead } from "./helper.mjs";

const { finalizeSimple, withLead } = await import("../../swarm/mnm/outcome.mjs");
const CASES = [["failed", lead({ strength: "thin" })], ["mixed", lead({ strength: "thin" })], ["supported", lead()], ["supported", lead({ strength: "established" })], [undefined, lead({ strength: "established" })], ["failed", undefined], ["mixed", null]];

// "When bestLead.strength is 'thin', askedStatus is 'supported', or bestLead is omitted, withLead and finalizeSimple leave the answer sentence unchanged"
test("P4 a thin lead, a main idea that held or no lead at all changes not one letter of the answer", () => {
  for (const [status, l] of CASES) {
    for (const text of ["Use A.", "  Spaces stay. Also these  ", "It failed? Yes!\n\nReally...", "", "A thin lead shows more"]) {
      assert.equal(withLead(text, status, l, "Something else."), text);
      assert.equal(finalizeSimple({ answer: text, why: [], sure: "s" }, { decision: "Something else.", ...(status && { askedStatus: status }), ...(l && { bestLead: l }) }).answer, text);
    }
  }
  assert.equal(withLead(null, "supported", lead()), ""); assert.equal(withLead(undefined, undefined, undefined), "");
});

// "while finalizeSimple still preserves askedStatus and bestLead fields when present"; contract: value's own come before the outcome's, and absent ones add no key
test("P4 a thin lead still stays in the data, and nothing is made up where there was none", () => {
  const said = { answer: "It failed.", why: ["w"], sure: "s" }, thin = lead({ strength: "thin" });
  assert.deepEqual(finalizeSimple(said, { decision: "d", askedStatus: "failed", bestLead: thin }), { ...said, askedStatus: "failed", bestLead: thin });
  assert.deepEqual(finalizeSimple({ ...said, askedStatus: "failed", bestLead: thin }, { decision: "d", askedStatus: "mixed", bestLead: lead() }), { ...said, askedStatus: "failed", bestLead: thin });
  for (const none of [{ decision: "d" }, undefined, null]) assert.deepEqual(finalizeSimple(said, none), said);
});
