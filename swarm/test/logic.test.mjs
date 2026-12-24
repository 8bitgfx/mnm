// Aristotle: reasoning that doesn't hold is found although every fact is true, and nobody is bothered with gaps that aren't there.
import assert from "node:assert/strict";
import { test } from "node:test";
import { badSteps, clashes, contradictions } from "../mnm/checks/logic.mjs";
import { aristotle } from "../mnm/agents/briefs.mjs";
import { PATTERNS } from "../mnm/agents/patterns.mjs";
import { argued, fitting, planGaps } from "../mnm/run/reasoned.mjs";
import { script, sized, swarm } from "./fake-swarm.mjs";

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

const pick = (what, why, more) => ({ what, over: "the other way", why, wrongIf: "it gets slower", ...more });
test("a build's plan gets a look only when enough hangs on its reasons", () => {
  const two = [pick("Use a cache", "each page is faster with it"), pick("One big part", "they share a file")], look = (chose, size, level) => !!argued({ chose, summary: "s" }, { size, level });
  assert.deepEqual([look(two, "normal", "medium"), look(two, "large", "low"), look(two, "small", "max")], [true, true, false]);
  assert.deepEqual([look(two.slice(1), "normal", "medium"), look(two.slice(1), "normal", "high"), look([], "large", "max"), look(undefined, "large", "max")], [false, true, false, false]);
  assert.equal(look([two[0], pick("Two workers", "A guess: no numbers")], "normal", "medium"), false, "a guess claims nothing");
  const a = argued({ chose: two, summary: "A faster site." }, { size: "normal", level: "medium" }), g = { from: [1], step: "Use a cache, not the other way", flaw: "f", unless: "the cache throws out what others need" };
  assert.match(planGaps([g], a)[0].text, /^"Use a cache, not the other way" doesn't follow, even if every fact/, "the Lead never saw the numbers");
  assert.deepEqual([planGaps([{ ...g, from: [9] }], a), planGaps([{ ...g, step: "Use three caches" }], a), planGaps(undefined, a)], [[], [], []]);
});

test("the patterns that fit are his whatever their field, few, and none that is only advice", () => {
  const ids = (text) => fitting(text).map((p) => p.id), all = ids("Cheaper tokens per call: each worker uses fewer tokens, so usage and cost per run fall. More efficient.");
  assert.ok(all.includes("jevons-paradox"), all.join());
  assert.ok(fitting("each every all after most top because metric score cost time cheaper stage option worker agent average compare").length <= 3);
  assert.ok(PATTERNS.filter((p) => p.kind === "leverage").every((p) => !fitting(p.tags.join(" ")).includes(p)));
  assert.deepEqual(ids("zzz"), []);
  const brief = aristotle({ goal: "g", decision: "d", why: "w", claims: [{ text: "c" }], patterns: fitting("cheaper tokens") });
  assert.match(brief, /Jevons paradox \([^)]*Only if: Demand grows/); assert.match(brief, /Most sound arguments have no gap: return none/); assert.match(brief, /undo its own aim/);
});

test("in a normal build he looks at the plan next to the Questioner, and the Lead rules on the gap", async () => {
  const { questions: _, ...plan } = script()({ name: "lead" }), chose = [pick("Use a cache", "each page is faster with it"), pick("One part", "they share a file")];
  const found = { from: [1], step: "Use a cache", flaw: "true of each isn't true of all", unless: "the cache throws out pages that the others need" };
  let ruled = "";
  const agents = { lead: () => ({ ...plan, chose }), aristotle: () => ({ gaps: [found] }), settle: ({ brief }) => { ruled = brief; return { ...plan, rulings: [{ n: Number(/(\d+)\. Aristotle/.exec(brief)?.[1]), stance: "refine", text: "Right." }] }; } };
  const r = await swarm({ ...sized("normal", [], "medium"), ...agents }, {}, { replay: true });
  assert.equal(r.out.ok, true, JSON.stringify(r.out));
  assert.equal(r.names.filter((n) => n === "aristotle").length, 1);
  assert.match(ruled, /Aristotle \(dispute\)[^\n]*"Use a cache" doesn't follow, even if every fact is true/);
  assert.ok(r.names.indexOf("aristotle") < r.names.indexOf("settle"));
  assert.ok(r.events.some((e) => e.type === "debate" && e.from === "Lead" && e.to === "Aristotle"));
  const read = r.t3.seen.find((s) => s.name === "aristotle").brief;
  assert.match(read, /# The reasons, all taken as true\n1\. each page is faster with it\n2\./); assert.match(read, /1\. Use a cache, not the other way\. Wrong if: it gets slower/);
  const none = await swarm({ ...sized("normal", [], "medium"), ...agents, lead: () => ({ ...plan, chose: chose.slice(1) }) }, {}, {});
  assert.ok(!none.names.includes("aristotle"), "one decision and no hard thinking");
});
