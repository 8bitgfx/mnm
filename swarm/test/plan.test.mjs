import assert from "node:assert/strict";
import { test } from "node:test";
import { contractOf, order, runName, sameFinding, short } from "../mnm/plan.mjs";

const task = (id, ...needs) => ({ id, needs });

test("jobs come after what they need, double names get their own key, and a circle doesn't block", () => {
  const keys = (...tasks) => order(tasks).map((t) => [t.key, t.needs]);
  assert.deepEqual(keys(task("b", "a"), task("a")), [["a", []], ["b", ["a"]]]);
  assert.deepEqual(keys(task("A b"), task("a-b")).map(([k]) => k), ["a-b", "a-b-x"]);
  assert.deepEqual(keys(task("a", "b"), task("b", "a")), [["a", []], ["b", ["a"]]]);
  assert.deepEqual(keys(task("a", "nobody")), [["a", []]]);
});

test("what came after the plan joins the contract, with who wins", () => {
  assert.equal(contractOf({ contract: "C" }, [], []), "C");
  assert.match(contractOf({ contract: "C" }, ["blue"], ["round"]), /^C\n\nThe user decided .*\n- blue\n\nDetails from the council .*\n- round$/);
  assert.equal(runName("WF_0123456789-abc"), "23456789-abc");
  const at = (line, o) => ({ file: "a.js", line, ...o });
  assert.ok(sameFinding(at(1), at(4)) && !sameFinding(at(1), at(5)) && !sameFinding(at(0, { missing: true }), at(0)));
});

test("what people read ends after a whole sentence or word, never in the middle of one", () => {
  assert.equal(short("Fits."), "Fits.");
  assert.equal(short("Run it once. Then look at version 2.5 of the file again", 40), "Run it once.");
  assert.equal(short("judged blind on real pictures", 23), "judged blind on real …");
});
