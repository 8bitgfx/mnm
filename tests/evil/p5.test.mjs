// P5: the plain code that has the last word on what a person gets to read.
import assert from "node:assert/strict";
import { test } from "node:test";
import { B, pref, random } from "./helper.mjs";

const check = (more) => B.checkUserQuestion({ ...pref("Which look do you like better?"), ...more });
const words = (n) => Array.from({ length: n }, (_, i) => ["we", "made", "the", "page", "calm", "for", "you"][i % 7]).join(" ");
const refused = (more, about) => { const r = check(more); assert.ok(typeof r === "string" && r.trim().length > 0, `${about ?? JSON.stringify(more)} gave ${JSON.stringify(r)}`); };
const fine = (more, about) => assert.equal(check(more), null, about ?? JSON.stringify(more));

// "returns null for a valid plain preference/feedback question with 1–2 sentences of plain context"
test("P5 plain preferences and requests for feedback pass, also when they only look like an interrogation", () => {
  fine({});
  for (const question of ["What do you prefer, calm or bold?", "How do you want the page to feel?", "What does your brand look like?", "Is this what you had in mind?", "How do you like this first version?", "Which one fits better, and/or neither?", "Is 3.5 seconds fast enough for you?"]) fine({ question });
  fine({ context: "Das Bild ist fertig. Es fällt den Gästen zuerst auf.", question: "Gefällt dir Grün oder Blau besser? 🎨" }, "any language");
  fine({ choices: undefined }, "choices are extra");
});

// "fewer than 5 words or more than 60 words"; "exceeds WORDS (40) words"; "more than 3 sentence breaks"
test("P5 the limits are exactly where they were promised", () => {
  refused({ context: words(4) }, "4 words"); fine({ context: words(5) }, "5 words"); fine({ context: words(60) }, "60 words"); refused({ context: words(61) }, "61 words");
  fine({ question: `${words(40)}?` }, "40 words"); refused({ question: `${words(41)}?` }, "41 words");
  refused({ context: "One is here. Two is here. Three is here. Four is here. Five is here. Six is here." }, "six sentences");
  const next = random(5);
  for (let i = 0; i < 400; i++) {
    const c = Math.floor(next() * 70), q = 1 + Math.floor(next() * 50);
    const got = check({ context: words(c), question: `${words(q)}?` }), ok = c >= 5 && c <= 60 && q <= 40;
    assert.equal(got === null, ok, `${c} words of context, ${q} in the question: ${got}`);
  }
});

// "when context is missing/too short/too long/contains code jargon (CODE_TALK), or when question contains code jargon ... asks multiple questions (? > 1)"
test("P5 nothing missing, and nothing a person would have to look up", () => {
  for (const key of ["context", "question"]) for (const blank of [undefined, "", "   ", "\n\t "]) refused({ [key]: blank });
  for (const odd of ["page.tsx", "max_size", "x >= 3", "render()", "src/panel/Stage", "config.json"]) {
    refused({ context: `The team changed ${odd} and that decides how the page looks.` });
    refused({ question: `Do you like ${odd} better?` });
  }
  refused({ question: "Calm or bold? Big or small?" }); refused({ question: "Really??" });
});

// "uses Socratic interrogation openers (Why..., How do you know..., What do you believe..., Suppose...)", with the pattern in the contract
test("P5 nobody is asked to defend what they want", () => {
  for (const question of ["Why?", "Why do you want this?", "WHY calm and not bold?", "why this one?", "How do you know that people wait?", "How do you know?", "What do you mean by fast?", "What do you believe visitors want?", "What do you think is faster?", "What does the plan rest on?", "What makes you think so?", "Suppose nobody comes, what then?", "suppose it grows, is that fine?"]) refused({ question });
});
