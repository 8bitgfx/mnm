import assert from "node:assert/strict";
import { test } from "node:test";
import { firstSentence, freeze, lead, random, times, twoParts } from "./helper.mjs";

const { finalizeSimple, formatLead, needsLeadHeadline, withLead } = await import("../../swarm/mnm/outcome.mjs");
const SAID = "a suggestive lead shows caching the first page halves the wait, from 4.2 to 2.1 seconds, phones on slow networks; next check: repeat it with 500 visitors";

// Contract, withLead: "Returns `${head}; however, ${formatLead(bestLead)}.${rest ? ` ${rest}` : ""}`", "never splitting decimals like 0.35 or 5.2%"
test("P3 an answer that forgot the lead gets it in its first sentence, and decimals don't cut that sentence in two", () => {
  assert.equal(withLead("The new index did not help: 0.35 against 5.2%. Keep the old one! Why? It works.", "failed", freeze(lead())),
    `The new index did not help: 0.35 against 5.2%; however, ${SAID}. Keep the old one! Why? It works.`);
  assert.equal(withLead("It helped only half of the time", "mixed", lead()), `It helped only half of the time; however, ${SAID}.`);
});

// Contract, formatLead: strips trailing [.!?]+, inner sentence ends become ";", effect and scope only "when non-empty and not already contained (case-insensitively) inside finding"
test("P3 punctuation inside the lead never ends the sentence, and nothing is said twice", () => {
  const messy = lead({ finding: "  Reads got quicker. Writes too! By 3.5x on Big Files?! ", effect: "by 3.5X", scope: "big files", verifyNext: "Try it on disk. Then in memory..." });
  const text = withLead("The main plan failed.", "failed", messy);
  assert.equal(text, "The main plan failed; however, a suggestive lead shows Reads got quicker; Writes too; By 3.5x on Big Files; next check: Try it on disk; Then in memory.");
  assert.equal(firstSentence(text), text);
  assert.equal(formatLead(lead({ effect: " ", scope: "" })), "a suggestive lead shows caching the first page halves the wait; next check: repeat it with 500 visitors");
});

// "repairing omitted leads, missing grades/next checks, and spun lead-first phrasing into one first sentence"
test("P3 a sentence that names the lead but not its grade, or not the next check, or only later, is repaired", () => {
  const half = [
    "The new index failed, but caching the first page halves the wait, so repeat it with 500 visitors.", // no grade
    "The new index failed, but a suggestive lead shows caching the first page halves the wait.", // no next check
    `The new index failed. However, ${SAID}.`, // all there, but not in the first sentence
  ];
  for (const t of half) twoParts(withLead(t, "failed", lead()), "The new index failed");
});

// Contract: "leads with the lead/strength (spin), uses the first sentence of primary ... if non-empty and non-spun, else 'The main idea failed' / 'The main idea had mixed results'"
test("P3 good news first is turned around: the failure opens, from the decision or in plain words", () => {
  const byGrade = "A suggestive lead shows caching the first page halves the wait, next check: repeat it with 500 visitors, though the new index failed. More later.";
  const byFinding = "Caching the first page halves the wait, a suggestive result to repeat with 500 visitors, although the new index failed.";
  for (const spun of [byGrade, byFinding]) {
    twoParts(withLead(spun, "failed", lead(), "The new index brought nothing. Drop it."), "The new index brought nothing;");
    twoParts(withLead(spun, "failed", lead()), "The main idea failed;");
    twoParts(withLead(spun, "mixed", lead(), byGrade), "The main idea had mixed results;");
  }
  assert.ok(withLead(byGrade, "failed", lead()).endsWith(". More later."), "what came after is kept");
  for (const none of ["", "  ", null, undefined]) twoParts(withLead(none, "failed", lead(), ""), "The main idea failed;");
});

// Contract: "If first already complies, returns String(text) unchanged"
test("P3 a sentence that already says both is left alone, however often it passes through, in any language", () => {
  const good = "The new index failed, but a suggestive lead shows caching the first page halves the wait; next, repeat it with 500 visitors. Keep the old one.";
  assert.equal(withLead(good, "failed", lead()), good);
  for (const l of [lead(), lead({ strength: "established" }), lead({ finding: "кэш первой страницы вдвое сокращает ожидание", effect: "", scope: "", verifyNext: "повторить проверку на телефонах" }), lead({ finding: "המטמון מקצר את ההמתנה", effect: "", scope: "", verifyNext: "לחזור על הבדיקה בטלפונים" })]) {
    const once = withLead("The new index did not help. Keep the old one.", "failed", l);
    twoParts(once, "The new index did not help", l);
    assert.equal(withLead(once, "failed", l), once);
    assert.equal(finalizeSimple({ answer: once, why: [], sure: "s" }, { decision: "No.", askedStatus: "failed", bestLead: l }).answer, once);
  }
});

// Contract, needsLeadHeadline: "true iff" failed or mixed, suggestive or established, and a finding and a next check that aren't blank
test("P3 exactly the promised cases ask for the two-part sentence", () => {
  for (const status of ["failed", "mixed", "supported", undefined, "FAILED"]) {
    for (const strength of ["suggestive", "established", "thin", undefined]) {
      const want = ["failed", "mixed"].includes(status) && ["suggestive", "established"].includes(strength);
      assert.equal(needsLeadHeadline(status, lead({ strength })) === true, want, `${status} ${strength}`);
    }
  }
  for (const no of [undefined, null, "a lead", lead({ finding: " \n" }), lead({ verifyNext: "\t" }), lead({ finding: undefined }), lead({ verifyNext: null })]) assert.notEqual(needsLeadHeadline("failed", no), true);
});

// Contract, finalizeSimple: value ?? outcome; primary = outcome.decision ?? outcome.summary
test("P3 the final plain version takes status and lead from the outcome when the Explainer left them out, and keeps the rest", () => {
  const said = freeze({ answer: "The new index did not help.", why: ["w"], sure: "Nobody checked.", next: "n" });
  const out = finalizeSimple(said, freeze({ decision: "d", askedStatus: "failed", bestLead: lead() }));
  assert.deepEqual(out, { ...said, answer: `The new index did not help; however, ${SAID}.`, askedStatus: "failed", bestLead: lead() });
  const spun = { answer: "A suggestive lead shows caching the first page halves the wait.", why: [], sure: "s", askedStatus: "mixed", bestLead: lead() };
  twoParts(finalizeSimple(spun, { summary: "The index was built, but it is slower. See below." }).answer, "The index was built, but it is slower;");
});

// The whole rule, for many leads: "all within the FIRST sentence (no sentence-breaking ., !, or ? before the end of that sentence)"
test("P3 holds for 1500 generated answers, also with signs that a replace would swallow", () => {
  const r = random(20261218), words = ["quick", "0.35", "5.2%", "$&", "$1", "a+b", "(sic)", "[x]", "naïve", "缓存", "v2.1", "\\d", "3x", "reads", "`disk`", "e.g."], ends = ["", ".", "!", "?", "...", "?!"];
  const say = (mark) => { const n = 2 + r.int(5); return `${mark} ${Array.from({ length: n }, () => r.pick(words) + (r.int(5) ? "" : r.pick(ends))).join(" ")} word${r.pick(ends)}`; };
  // The same cleaning, done letter by letter.
  const clean = (s) => {
    let t = s.trim(), out = "";
    while (t && ".!?".includes(t.at(-1))) t = t.slice(0, -1);
    for (let i = 0; i < t.length;) {
      let j = i; while (j < t.length && ".!?".includes(t[j])) j++;
      if (j > i) { out += /\s/.test(t[j] ?? "x") ? ";" : t.slice(i, j); i = j; } else out += t[i++];
    }
    return out;
  };
  for (let i = 0; i < 1500; i++) {
    const l = { finding: say("finding"), effect: say("effect"), scope: say("scope"), strength: "suggestive", verifyNext: say("verify") };
    const status = r.pick(["failed", "mixed"]), rest = r.pick(["", "Stay with the old one.", "Why? See 0.35 below."]);
    const text = withLead(`The plan number ${i} broke at 1.${i}${r.pick([".", "!", "?"])}${rest && ` ${rest}`}`, status, l);
    const first = `The plan number ${i} broke at 1.${i}; however, a suggestive lead shows ${clean(l.finding)}, ${clean(l.effect)}, ${clean(l.scope)}; next check: ${clean(l.verifyNext)}.`;
    assert.equal(text, first + (rest && ` ${rest}`));
    assert.equal(firstSentence(text), first);
    assert.equal(times(text, "next check:"), 1);
  }
});
