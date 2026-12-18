// P8: the Wildcard's one job, and a Questioner nobody touched.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import * as B from "../../swarm/mnm/briefs.mjs";
import { part, roleOf, strayed } from "../../swarm/mnm/roles.mjs";
import { read } from "./help.mjs";

test("P8 the Wildcard has a short part of its own and may write code", () => {
  // "roleOf('Wildcard') === 'Wildcard', and strayed('Wildcard', ['src/a.js']) is empty"
  assert.equal(roleOf("Wildcard"), "Wildcard");
  assert.deepEqual([strayed("Wildcard", ["src/a.js", "x.py"]), strayed("Wildcard", ["src/a.js"], true)], [[], []]);
  // "defines Wildcard in PARTS with a concise single job (under 900 chars)"
  for (const plan of [false, true]) {
    const text = part("Wildcard", plan);
    assert.ok(text.length < 900, `${text.length} characters`);
    assert.match(text, /You only propose and try one bold alternative/); assert.match(text, /Not yours: judging who won/);
  }
  assert.ok(strayed("Lead", ["src/a.js"]).length && strayed("Scout", ["src/a.js"]).length, "the others still keep their hands off");
});

test("P8 the Questioner says word for word what he said before", () => {
  // "the Questioner's Socratic prompt and functions in briefs.mjs remain completely unchanged"
  const out = [
    B.questioner("G", true), B.questioner("G", false), ...[0, 1, 2, 3].map((i) => B.why({ answer: "A", last: !!(i & 1), taps: !!(i & 2) })),
    ...[...Array(8).keys()].map((i) => B.examine({ goal: "G", draft: { d: 1 }, plan: !!(i & 1), fresh: !!(i & 2), open: !!(i & 4) })),
    B.answerHim("Q"), B.answerHim("Q", "W"), B.sayShorter({ question: "Is a.mjs it?" }), B.sayShorter({ question: "w ".repeat(41) }), B.sayShorter({ question: "Why?" }),
  ];
  assert.equal(crypto.createHash("sha256").update(JSON.stringify(out)).digest("hex"), "bf22c00227d0e812eca757bd55e053cc4e336a77cc1beaf87d28e96acdd6bd19");
  // "Never touch the Questioner's Socratic method (`SOCRATES`, ..., `TURNS`, `Shape.Ask`)"
  assert.match(read("swarm/mnm-swarm.ts"), /^const TURNS = \{ user: 5, lead: 8 \};$/m);
  assert.ok(read("swarm/mnm/schemas.mjs").includes("export const Ask = talk({ tests: maybe(Text), question: maybe(Text), where: maybe(Text), choices: maybe(list(Text)), weak: maybe(Text) });"));
});
