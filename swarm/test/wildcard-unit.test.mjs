// The Wildcard's parts without a run: its prompt, how its idea reaches the Lead, and its settings.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { lacking } from "../mnm/models/able.mjs";
import { DEFAULTS, checkSettings, merge } from "../mnm/basics/config.mjs";
import { WILDCARD_PROMPT, fellThrough, formatPoint, hasIdea, isFresh } from "../mnm/agents/wildcard.mjs";
import { model } from "./helpers.mjs";

test("the prompt is short and says what makes a bold idea worth a try", () => {
  const text = fs.readFileSync(new URL("../mnm/agents/wildcard.md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(Buffer.byteLength(text) < 3600, `${Buffer.byteLength(text)} bytes`);
  assert.equal(WILDCARD_PROMPT, text.trim());
  for (const must of ["`idea`", "`whyBetter`", "`disprove`", "`cheapTest`", "Never disagree just to be different", "don't argue"]) assert.ok(WILDCARD_PROMPT.includes(must), must);
  for (const must of ["right problem", "is left out", "another field", "buy time", "leave it to the Lead"]) assert.ok(WILDCARD_PROMPT.includes(must), `${must}: the approach, not its details`);
});

test("an idea is text, and what it leaves out doesn't show", () => {
  assert.deepEqual([null, undefined, {}, { idea: " \n" }, { idea: 3 }, { idea: "x" }].map(hasIdea), [false, false, false, false, false, true]);
  const p = formatPoint({ idea: " Drop the cache ", whyBetter: "half the code", disprove: "", cheapTest: "time it" });
  assert.deepEqual({ ...p, text: "" }, { from: "Wildcard", stance: "refine", about: "a bold alternative", text: "" });
  assert.equal(p.text, "Drop the cache\nWhy it could be much better: half the code\nThe cheapest test: time it");
  assert.match(formatPoint({ idea: "x", disprove: "a slower run" }).text, /wrong: a slower run/);
  assert.equal(formatPoint(null).text, "");
});

test("what a helper's test showed goes with the idea, and only a big enough test ends it", () => {
  const idea = { idea: "x", cheapTest: "time it" };
  assert.match(formatPoint(idea, { result: "less", found: "46 ms, not 30" }).text, /A helper tested it: it holds, but falls short[^]*46 ms, not 30/);
  assert.match(formatPoint(idea, { result: "against", weight: "thin", found: "slower" }).text, /it doesn't hold in a test too small to be sure/);
  assert.match(formatPoint(idea, { result: "unclear", found: "" }).text, /did not finish in time/);
  assert.deepEqual([null, { result: "for" }, { result: "against", weight: "thin" }, { result: "against" }].map(fellThrough), [false, false, false, true]);
});

test("a later idea counts only when it is new and there is a way to show that it can work", () => {
  const had = ["Drop the cache and index every record directly"], v = (idea, shown) => ({ idea, shown });
  assert.equal(isFresh(v("Sort the records once and search by halves", "10 ms for a million"), had), true);
  assert.equal(isFresh(v("Index every record directly, drop the cache", "10 ms"), had), false, "the same in other words");
  assert.equal(isFresh({ idea: "Sort the records once and search by halves", cheapTest: "time it" }, had), true, "a helper can find out");
  for (const shown of [undefined, "", " "]) assert.equal(isFresh(v("Sort the records once and search by halves", shown), had), false, "a guess");
  assert.equal(isFresh({}, had), false);
});

test("the Wildcard is on, thinks at medium and has nobody picked; the panel may change that", () => {
  assert.deepEqual([DEFAULTS.wildcard, DEFAULTS.roles.wildcard, DEFAULTS.council.effort], [true, [], { quick: "medium", wildcard: "medium" }]);
  checkSettings({ wildcard: false, roles: { wildcard: ["gemini-4-neon"] } });
  for (const wrong of [{ wildcard: "no" }, { roles: { wildcard: "gemini-4-neon" } }, { roles: { wildcard: [1] } }]) assert.throws(() => checkSettings(wrong), /Wrong value for/);
});

test("a run only needs an AI for the Wildcard when the user picked one that will be asked", () => {
  const models = [model("c:claude-opus-5-5"), model("c:claude-sonnet-5-5")];
  const say = (over) => lacking({ config: merge(DEFAULTS, { mode: "build", ...over }), models, all: models });
  const gone = { roles: { wildcard: ["gone"] } };
  assert.equal(say({}), null);
  assert.match(say(gone), /^No AI for the Wildcard is switched on/);
  for (const off of [{ ...gone, wildcard: false }, { ...gone, straight: true }, { roles: { wildcard: ["claude-opus-5-5"] } }]) assert.equal(say(off), null);
});
