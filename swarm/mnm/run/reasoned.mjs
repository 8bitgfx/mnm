// Aristotle's look at the reasoning, in plan mode (decide.mjs) and at the decisions of a build's plan (mnm-swarm.ts): when it is worth a turn,
// what he gets to see, and which of his gaps the Lead has to answer.
import * as B from "../agents/briefs.mjs";
import { badSteps } from "../checks/logic.mjs";
import { retrievePatterns } from "../agents/patterns.mjs";

const MOST = 3;
/** The few patterns that fit these words, from any field. One that only says how to do better is no flaw, so it isn't his. */
export const fitting = (text) => retrievePatterns(text, { limit: 12, maxPerDomain: 12 }).filter((p) => p.kind !== "leverage").slice(0, MOST);

/** One turn, next to the others. `read` is the run's own; without an answer it is null, and nobody misses it. */
export const reasoning = ({ read, lead, returns, goal, plan = false, ...argument }) => read("aristotle", "manager", "Aristotle",
  B.aristotle({ goal, plan, ...argument, patterns: fitting([argument.decision, argument.why, ...argument.claims.map((c) => c.text)].join("\n")) }), returns, {
    need: "council", weigh: { focus: ["reasoning"] }, avoid: [lead.m.family], effort: "medium", bare: true, optional: true, now: true, once: true, timeout: "8 minutes",
    say: (v) => (v.gaps.length ? v.gaps.map((g) => g.flaw).join(" ") : `The ${plan ? "plan's decisions follow from their reasons" : "decision follows from the claims"}.`),
  });

/**
 * A plan's decisions as an argument: the reasons are the claims. Null when a look isn't worth it: for a small job, and for fewer than two decisions
 * with a reason, or none when the job needs hard thinking. One that says itself that it is a guess claims nothing to look at.
 */
export function argued({ chose, summary = "" }, { size, level }) {
  const said = (chose ?? []).filter((c) => c.why?.trim() && !/^\W*(?:just |only )?a guess\b/i.test(c.why));
  if (size === "small" || said.length < (["high", "max"].includes(level) ? 1 : 2)) return null;
  return { decision: said.map((c, i) => `${i + 1}. ${c.what}, not ${c.over}. Wrong if: ${c.wrongIf}`).join("\n"), why: summary, claims: said.map((c) => ({ text: c.why })) };
}

/** His gaps in a plan as points for the Lead, who never saw the reasons numbered. */
export const planGaps = (gaps, argument) => badSteps((gaps ?? []).filter((g) => (g.from ?? []).every((n) => argument.claims[n - 1])).map(({ from, ...g }) => g), argument, argument.claims)
  .map(({ claim, ...p }) => ({ ...p, about: "whether a decision of the plan follows from its reason" }));
