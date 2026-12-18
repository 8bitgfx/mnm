import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import * as B from "../../swarm/mnm/briefs.mjs";

const hash = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);
// Everything he is told, in each of its forms, as it was before this work began.
const said = {
  questioner: [B.questioner("GOAL", true), B.questioner("GOAL", false)],
  why: [B.why({ answer: "ANSWER", last: true }), B.why({ answer: "ANSWER", taps: true }), B.why({ answer: "ANSWER" })],
  examine: [true, false].flatMap((plan) => [{ fresh: true }, { open: true }, {}].map((o) => B.examine({ goal: "GOAL", draft: { decision: "d" }, plan, ...o }))),
  answerHim: [B.answerHim("QUESTION?", "src/a.js:3"), B.answerHim("QUESTION?")],
  sayShorter: ["Is src/a.js quick?", "One? Two?", "word ".repeat(41), "word ".repeat(39), "Is it quick?", ""].map((question) => String(B.sayShorter({ question }))),
};
const BEFORE = { questioner: "3addc93c784b30af", why: "04fa2b267a304664", examine: "a41a7a2d0bc2c6ae", answerHim: "840c7408cdbb8e38", sayShorter: "1177a7270dfe48f7" };

// "The Questioner's Socratic prompts and method in swarm/mnm/briefs.mjs are unchanged"
test("P11 the Questioner is told exactly what he was told before", () => {
  for (const [name, texts] of Object.entries(said)) assert.equal(hash(texts.join("\n---\n")), BEFORE[name], `${name} changed`);
});
