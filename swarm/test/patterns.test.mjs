import assert from "node:assert/strict";
import { test } from "node:test";
import * as B from "../mnm/agents/briefs.mjs";
import { PATTERNS, retrievePatterns } from "../mnm/agents/patterns.mjs";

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

test("the Questioner gets the patterns next to his own method, which stays whole", () => {
  const patterns = retrievePatterns("metric loop", { limit: 3 });
  const plain = B.examine({ goal: "g", draft: { a: 1 }, plan: true }), full = B.examine({ goal: "g", draft: { a: 1 }, plan: true, patterns });
  const socrates = plain.slice(plain.indexOf("You work like Socrates."));
  assert.ok(socrates.length > 1500);
  for (const line of socrates.split("\n").filter((l) => l.length > 40)) assert.ok(full.includes(line), line);
  for (const x of patterns) assert.ok(full.includes(x.name), x.name);
  for (const text of [full, B.stuck({ goal: "g", what: "a test fails", tried: ["x"], patterns, fresh: true })]) {
    assert.match(text, /You work like Socrates\./); assert.match(text, /# To think with \(never to report\)/);
    assert.doesNotMatch(text, /findings|conditionsHold|counter \(/, "he asks, and fills in no form about a pattern");
  }
});
