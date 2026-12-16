// Standing rules: what the user said once and wants kept in every run of a project. In their own words, and only theirs.
// They live in the project's notebook as notes of the kind "rule". Code decides what is a rule, so it costs nothing.
import * as N from "./notes.mjs";

/** Every agent reads every rule, so the list stays short. */
export const MAX_RULES = 15, MAX_LENGTH = 240;
export const USER = "The user";

const START = /^(?:(?:please|also|and|but|so|ok|okay|hey|yes|no)[,:]?\s+)*(?:always|never|from now on|every time|don['’]?t ever|do not ever|in (?:the )?future|in every run|next time)\b/i;
const INSIDE = /\b(?:from now on|in every run|for every run|(?:you|they|it|everyone|everybody) (?:must|should) (?:always|never)|make sure (?:to|you) (?:always|never)|(?:must|should) (?:always|never))\b/i;
const NOT = /\?$|^(?:please\s+)?never ?mind\b/i;

/** The sentences in what somebody said that are plainly meant for next time too. */
export const findRules = (text) => String(text ?? "").split(/(?<=[.!?])\s+|[\r\n]+/).map((s) => s.trim().replace(/^[-*]\s+/, ""))
  .filter((s) => s.split(/\s+/).length >= 3 && !NOT.test(s) && (START.test(s) || INSIDE.test(s)));

/** Oldest first, so a newer rule stands below the one it overrules. Only from this computer: a repo can bring notes, but never orders. */
export const rules = (root) => N.own(root).filter((n) => n.kind === "rule");

const refuse = (message) => { throw Object.assign(new Error(message), { status: 400 }); };

/** A rule as the agents read it. Said as an answer, it may mean nothing without the question. */
export const spoken = (r) => (r.why ? `${r.text} (${r.why})` : r.text);

/** Adds one rule and returns it. Says no when it is too long or the list is full, so that none is dropped unseen. `asked`: the question it answers. */
export function addRule(root, said, asked) {
  const text = N.flat(said, 5000);
  if (!text) refuse("Say what the rule is");
  if (text.length > MAX_LENGTH) refuse(`A rule can be ${MAX_LENGTH} characters long, and this has ${text.length}. Say it shorter`);
  const now = rules(root), same = now.find((r) => r.text.toLowerCase() === text.toLowerCase());
  if (same) return same;
  if (now.length >= MAX_RULES) refuse(`There are already ${MAX_RULES} rules for this project. Remove one first`);
  const id = N.write(root, { kind: "rule", text, why: asked && `said when asked: ${asked}`, by: "the user", proven: true });
  return rules(root).find((r) => r.id === id);
}

export function removeRule(root, id) {
  if (!rules(root).some((r) => r.id === id)) throw Object.assign(new Error(`No rule ${id}`), { status: 404 });
  N.forget(root, id, "the user removed it");
}

/**
 * Keeps what the user just said, if it is a rule. `always`: they said that all of it is one, so a problem is an error.
 * Otherwise only the sentences that plainly are, and one that doesn't fit is left out. Returns what was kept.
 */
export function remember(root, text, always = false, asked = "") {
  if (always) return [addRule(root, text, asked)];
  return findRules(text).flatMap((s) => { try { return [addRule(root, s)]; } catch { return []; } });
}
