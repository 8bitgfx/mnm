import assert from "node:assert/strict";
import { test } from "node:test";
import * as B from "../mnm/agents/briefs.mjs";
import { formatFindings, PATTERNS, retrievePatterns, validateFindings } from "../mnm/agents/patterns.mjs";

test("retrievePatterns pulls diverse cross-disciplinary candidates across domains", () => {
  const text = "Why is our texture model outperforming the baseline by 11x? Should we train more or improve the pipeline metric and refiner bottleneck?";
  const found = retrievePatterns(text, { limit: 6 });
  assert.equal(found.length, 6);
  const domains = new Set(found.map((p) => p.domain));
  assert.ok(domains.size >= 4, `expected diverse domains, got ${[...domains].join(", ")}`);
  const names = found.map((p) => p.name);
  assert.ok(names.some((n) => /Goodhart|Amdahl|diminishing|Pareto|Confounding/i.test(n)), `got: ${names.join(", ")}`);
  assert.ok(PATTERNS.some((p) => p.id === "braess-paradox"));
  assert.ok(PATTERNS.some((p) => p.id === "brooks-law"));
});

test("validateFindings enforces evidence, counterargument, falsifiable test, and rigor", () => {
  const valid = {
    name: "Goodhart's law",
    domain: "optimization",
    kind: "law",
    rigor: "empirical",
    structure: "Proxy metric diverges from perceptual quality once optimized directly.",
    conditionsHold: "Delta-E is optimized directly while human rating is the actual goal.",
    counter: "For large color shifts Delta-E still correlates strongly with visual quality.",
    test: "Run a blind side-by-side preference check on 30 pairs where Delta-E differs by 2.",
    action: "Hold out perceptual rating as the acceptance gate.",
  };
  const vague = { name: "Confirmation bias", domain: "psychology", kind: "failure", rigor: "heuristic", structure: "Maybe biased." };
  const badRigor = { ...valid, name: "Fake law", rigor: "vibes" };
  const { kept, rejected } = validateFindings([valid, vague, badRigor]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].name, "Goodhart's law");
  assert.equal(rejected.length, 2);
  assert.match(formatFindings(kept), /Conditions:.*Counter:.*Test:/);
});

test("the Questioner gets the patterns next to his own method, which stays whole", () => {
  const patterns = retrievePatterns("metric loop", { limit: 3 });
  const plain = B.examine({ goal: "g", draft: { a: 1 }, plan: true }), full = B.examine({ goal: "g", draft: { a: 1 }, plan: true, patterns });
  const socrates = plain.slice(plain.indexOf("You work like Socrates."));
  assert.ok(socrates.length > 1500);
  for (const line of socrates.split("\n").filter((l) => l.length > 40)) assert.ok(full.includes(line), line);
  for (const x of patterns) assert.ok(full.includes(x.name), x.name);
  for (const text of [full, B.stuck({ goal: "g", what: "a test fails", tried: ["x"], patterns, fresh: true })]) {
    assert.match(text, /You work like Socrates\./); assert.match(text, /1\. Abstract/); assert.match(text, /6\. Test/);
  }
});
