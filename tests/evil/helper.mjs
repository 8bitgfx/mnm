// What the hidden tests share: the two-part sentence worked out a second, independent way, seeded random numbers, and a home of their own for run logs.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const LEAD = {
  finding: "caching the first page halves the wait", scope: "phones on slow networks", effect: "from 4.2 to 2.1 seconds",
  strength: "suggestive", verifyNext: "repeat it with 500 visitors",
};
export const lead = (o = {}) => ({ ...LEAD, ...o });

/** Everything up to the first . ! or ? that a space or the end follows. Walks the letters on purpose: no regular expression to share a mistake with. */
export function firstSentence(text) {
  const s = String(text).trim();
  for (let i = 0; i < s.length; i++) if (".!?".includes(s[i]) && (i + 1 === s.length || /\s/.test(s[i + 1]))) return s.slice(0, i + 1);
  return s;
}

/** The failure first, then the lead, its grade and the next check, all in the first sentence. */
export function twoParts(text, head, l = LEAD) {
  const first = firstSentence(text), at = (x) => first.toLowerCase().indexOf(x.toLowerCase());
  const found = at(l.finding), graded = first.search(new RegExp(`\\b${l.strength}\\b`, "i")), next = at(l.verifyNext);
  assert.equal(at(head), 0, `the first sentence must open with "${head}": ${text}`);
  assert.ok(found >= head.length, `the lead must come after the failure, in the first sentence: ${text}`);
  assert.ok(graded >= head.length, `the grade "${l.strength}" must be in the first sentence: ${text}`);
  assert.ok(next > found, `the next check must be in the first sentence: ${text}`);
}
export const times = (text, part) => text.toLowerCase().split(part.toLowerCase()).length - 1;

/** mulberry32: the same numbers every time. */
export function random(seed) {
  let a = seed;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { int: (n) => Math.floor(next() * n), pick: (xs) => xs[Math.floor(next() * xs.length)] };
}

export const freeze = (x) => { if (x && typeof x === "object") { Object.values(x).forEach(freeze); Object.freeze(x); } return x; };

/** For the tests that only read run logs. The ones with whole runs get theirs from fake-swarm.mjs. */
export function ownHome() {
  process.env.MNM_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-"));
  process.on("exit", () => fs.rmSync(process.env.MNM_HOME, { recursive: true, force: true }));
}
