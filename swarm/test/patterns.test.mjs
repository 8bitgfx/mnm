import assert from "node:assert/strict";
import { test } from "node:test";
import * as B from "../mnm/briefs.mjs";
import { formatFindings, PATTERNS, retrievePatterns, validateFindings } from "../mnm/patterns.mjs";
import { roleOf, strayed } from "../mnm/roles.mjs";
import { expected } from "../mnm/team.mjs";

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

test("Aristotle has its own role, team seat in plan mode, and leaves Socrates untouched", () => {
  assert.equal(roleOf("Aristotle"), "Aristotle");
  assert.deepEqual(strayed("Aristotle", ["src/app.ts"]), ["src/app.ts"]);
  const planTeam = expected({ mode: "plan", size: "normal", council: { debate: true }, wildcard: true });
  assert.ok(planTeam.includes("Questioner"));
  assert.ok(planTeam.includes("Aristotle"));
  const buildTeam = expected({ mode: "build", size: "normal", council: { debate: true }, wildcard: true, harshTests: true, review: true });
  assert.ok(buildTeam.includes("Questioner"));
  assert.ok(!buildTeam.includes("Aristotle"), "in build mode Aristotle only wakes when repairs stall");

  const socratesPrompt = B.examine({ goal: "g", draft: { a: 1 }, plan: true });
  assert.match(socratesPrompt, /You work like Socrates\./);
  assert.doesNotMatch(socratesPrompt, /Aristotle/);

  const aristotlePrompt = B.aristotle({ goal: "g", stage: "draft answer", draft: { a: 1 }, candidates: retrievePatterns("metric loop", { limit: 3 }) });
  assert.match(aristotlePrompt, /1\. Abstract/);
  assert.match(aristotlePrompt, /7\. Synthesize/);
  assert.match(aristotlePrompt, /Never assume the current approach is flawed/);
});
