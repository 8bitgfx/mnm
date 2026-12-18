// P3: the Questioner's part says in so many words what is his and what isn't.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Roles, source } from "./helper.mjs";

// "part('Questioner') explicitly defines the Questioner's one job as Socratic questioning of the team's goal, plan, and claims, and explicitly
// forbids asking the user directly, giving advice, proposing fixes, planning, and writing code"
test("P3 his part names his one job and everything he leaves alone", () => {
  for (const plan of [false, true]) {
    const text = Roles.part("Questioner", plan), [mine, not] = text.split("Not yours:");
    assert.ok(not, "he has a part of his own, and a list of what isn't his");
    for (const word of [/You only question/, /team/, /goal/, /plan/, /claims/, /Socratic/]) assert.match(mine, word);
    for (const word of [/asking the user/i, /advice/i, /fixes/i, /planning/i, /writing code/i]) assert.match(not, word);
  }
});

// "Deduplicate ROLES so Questioner appears once"; "Keep "Questioner" in HANDS_OFF"
test("P3 he is still one role, and code he writes is still noticed", () => {
  assert.equal(Roles.roleOf("Questioner"), "Questioner");
  assert.equal(Roles.roleOf("Explainer"), "Explainer");
  for (const plan of [false, true]) assert.deepEqual(Roles.strayed("Questioner", ["a.mjs", "a.mjs", "notes.md"], plan), ["a.mjs"]);
  const list = /const ROLES = \[([^]*?)\];/.exec(source("swarm/mnm/roles.mjs"))?.[1] ?? "";
  assert.doesNotMatch(list, /^\s*"Questioner"\s*,/, "PARTS has him now, so he would be in it twice");
});
