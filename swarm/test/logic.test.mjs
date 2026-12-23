// Aristotle: reasoning that doesn't hold is found although every fact is true, and nobody is bothered with gaps that aren't there.
import assert from "node:assert/strict";
import { test } from "node:test";
import { badSteps, clashes, contradictions } from "../mnm/checks/logic.mjs";
import { sized, swarm } from "./fake-swarm.mjs";

test("statements that deny each other or give other numbers are found, near misses are not", () => {
  const pair = (...xs) => contradictions(xs).length;
  assert.deepEqual([pair("The API returns null", "The API never returns null"), pair("The limit is 10 seconds", "The limit is 20 seconds"), pair("Users can't delete files.", "Users can delete files")], [1, 1, 1]);
  for (const xs of [["add(2, 3) is 5", "add(2, 4) is 6"], ["It returns 5 when empty", "It returns 6 when empty"], ["The API returns null", "The API returns a list"], ["It works", "It works"], ["Rows are not lost", "Rows are not lost"], ["", ""]]) assert.equal(pair(...xs), 0, xs.join(" | "));
  assert.match(clashes(["The API returns null", "The API never returns null"])[0].text, /one denies the other/);
});

const answer = { decision: "Use the cache for all pages.", why: "Each page is faster with it, so the whole site is faster." }, claims = [{ text: "Page A is faster", state: "checked" }, { text: "Page B is faster", state: "wrong" }];
const gap = { from: [1], step: "so the whole site is faster", flaw: "true of each isn't true of all", unless: "the cache evicts pages the others need, so the site slows down" };
test("a gap needs words that are there, claims that stand and a case that shows it", () => {
  const n = (g) => badSteps([{ ...gap, ...g }], answer, claims).length;
  assert.deepEqual([n({}), n({ step: "the site is cheaper now" }), n({ from: [2] }), n({ from: [7] }), n({ unless: "maybe" }), n({ step: "is" })], [1, 0, 0, 0, 0, 0]);
  assert.deepEqual(badSteps(undefined, answer, claims), []);
});

test("in a run the Lead has to answer a gap, and a small question has no Aristotle", async () => {
  const lead = ({ dir }) => ({ ...answer, claims: ["Page A is faster", "Page B is faster"].map((text) => ({ text, how: "measured" })), rejected: [], unsure: [], next: [], worktree: dir });
  const agents = { lead, check: () => ({ verdicts: [1, 2].map((n) => ({ n, state: "held", how: "ran it" })) }), aristotle: () => ({ gaps: [gap] }), settle: ({ dir }) => ({ ...lead({ dir }), decision: "Use it for A and B only.", rulings: [{ n: 1, stance: "refine", text: "Right." }] }) };
  const big = await swarm({ ...sized("normal"), ...agents }, {}, { config: { mode: "plan" }, replay: true });
  assert.equal(big.out.summary, "Use it for A and B only.", JSON.stringify(big.out));
  assert.match(big.t3.seen.find((s) => s.name === "settle").brief, /doesn't follow from claim 1, even if every fact is true/);
  const read = big.t3.seen.find((s) => s.name === "aristotle").brief;
  assert.match(read, /Take every claim below as true/); assert.ok(!/measured/.test(read), "how it was shown is none of his business");
  assert.ok(!(await swarm({ ...sized("small"), ...agents }, {}, { config: { mode: "plan" } })).names.includes("aristotle"));
});
