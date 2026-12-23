// The failure-first headline: what failed, then the lead, how strong it is and the next check; never good news alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { leadHeadline, withLead } from "../mnm/reports/outcome.mjs";

const lead = { finding: "Pages load faster on phones", scope: "slow networks", effect: "30% quicker", strength: "suggestive", verifyNext: "repeat the test with 100 phones" };
const named = { ...lead, failure: "Caching every page did not speed up loads" };
const LEAD = "a suggestive lead shows pages load faster on phones, 30% quicker, slow networks; next check: repeat the test with 100 phones.";

test("the headline is built from its fields: failure, lead, strength, next check", () => {
  assert.equal(leadHeadline("failed", named), `Caching every page did not speed up loads; however, ${LEAD}`);
  assert.equal(leadHeadline("failed", lead), `The main idea failed; however, ${LEAD}`);
  assert.equal(leadHeadline("mixed", lead), `The main idea had mixed results; however, ${LEAD}`);
});

test("a first sentence that never says what failed is not accepted, even with a comma, semicolon or dash before the lead", () => {
  for (const said of [
    "Nothing else to add, a suggestive lead shows pages load faster on phones; next check: repeat the test with 100 phones.",
    "Results so far — a suggestive lead shows pages load faster on phones; next check: repeat the test with 100 phones.",
    "We tried it; a suggestive lead shows pages load faster on phones; next check: repeat the test with 100 phones.",
  ]) {
    assert.match(withLead(said, "failed", lead, "The cache did not help overall."), /^The cache did not help overall; however, a suggestive lead/, said);
    assert.match(withLead(said, "failed", named), /^Caching every page did not speed up loads; however, a suggestive lead/, said);
  }
});

test("advice is never the failure: the repair opens with what failed and keeps the advice after", () => {
  assert.equal(withLead("Keep the present setup.", "failed", named), `Caching every page did not speed up loads; however, ${LEAD} Keep the present setup.`);
  assert.equal(withLead("Keep the present setup because the new cache is not faster.", "failed", lead),
    `The main idea failed; however, ${LEAD} Keep the present setup because the new cache is not faster.`);
  assert.equal(withLead("Keep the present setup; a suggestive lead shows pages load faster on phones.", "failed", lead, "The cache did not help overall."),
    `The cache did not help overall; however, ${LEAD} Keep the present setup.`);
});

test("a failure that shares words with the lead is not spin, and its own words are kept", () => {
  const said = "Pages did not load any faster with the cache, but a suggestive lead shows pages load faster on phones.";
  assert.equal(withLead(said, "failed", lead), `Pages did not load any faster with the cache; however, ${LEAD}`);
  const whole = "Pages did not load any faster with the cache, but a suggestive lead shows pages load faster on phones; next check: repeat the test with 100 phones.";
  assert.equal(withLead(whole, "failed", lead), whole);
  assert.equal(withLead(whole, "failed", { ...lead, failure: "Pages did not load faster with the cache" }), whole);
  assert.equal(withLead("Pages load just as slowly, the cache did not help.", "failed", lead),
    `Pages load just as slowly, the cache did not help; however, ${LEAD}`);
});

test("good news first is spin and is rewritten failure first", () => {
  for (const said of [
    "A suggestive lead shows pages load faster on phones, though the cache failed; next check: repeat the test with 100 phones.",
    "Pages load faster on phones, though the cache failed overall; a suggestive lead; next check: repeat the test with 100 phones.",
  ]) assert.match(withLead(said, "failed", named), /^Caching every page did not speed up loads; however, a suggestive lead/, said);
});

test("with the run's own failure words, a sentence that states it in other words still passes and one that drops it does not", () => {
  const ok = "Caching every page did not speed up loads, but a suggestive lead shows pages load faster on phones; next check: repeat the test with 100 phones.";
  assert.equal(withLead(ok, "failed", named), ok);
  const other = "Sales did not rise, but a suggestive lead shows pages load faster on phones; next check: repeat the test with 100 phones.";
  assert.match(withLead(other, "failed", named), /^Caching every page did not speed up loads; however/);
});
