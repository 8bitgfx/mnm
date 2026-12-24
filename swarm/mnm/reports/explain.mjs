// The Explainer: says how a run ended in everyday words. A cheap model of its own, because whoever did the work can't see the jargon any more.
// Part of the workflow: it uses the globals that T3 sets. It runs at the end of a run whose outcome isn't plain already,
// or alone for one that ended before, when somebody asks.
import * as B from "../agents/briefs.mjs";
import { look } from "../contact/follow.mjs";
import { note } from "../run/runs.mjs";
import { finalReport, readReport } from "./showtell.mjs";

/** The plan's parts and the last state of every finished or failed job, for the Explainer to tell what changed and why. */
export function workOf(events) {
  const plan = events.findLast((e) => e.type === "plan"), last = new Map();
  for (const e of events) if (e.type === "job") last.set(e.job, e);
  return {
    parts: (plan?.lanes ?? []).map(({ title, goal }) => ({ title, goal })),
    jobs: [...last.values()].filter((j) => ["done", "failed"].includes(j.state)).slice(0, 20).map((j) => ({ label: j.label, ok: j.state === "done", said: String(j.text ?? "").slice(0, 600) })),
  };
}

import { finalizeSimple, formatLead, needsLeadHeadline, outcomeOf, withLead } from "./outcome.mjs";
import { undressed } from "../run/repo.mjs";

const WORDS = 60, SENTENCE = 25; // of the whole text, and of one sentence
/**
 * What only somebody from the trade reads easily: code in backticks, a name of a file or a path, a name out of code, an option, an abbreviation other than the few
 * everybody knows, a figure with decimals.
 */
const TRADE = [/`/, /\b[\w-]{2,}\.(?!com\b)[a-z][a-z\d]{0,5}\b/i, /\b(?!and\/or\b)\w+[\\/]\w|(?:^|\s)[~.]?[\\/]\w/, /\b[a-z]+[A-Z]\w*|\w_\w|\w\(\)/, /(?:^|\s)--?[a-z]/, /\b(?!(?:AI|OK|PC|TV|PDF|USB|US|UK|EU)s?\b)[A-Z][A-Z\d]+s?\b/, /\d[.,]\d/];
/**
 * Is this outcome plain already, so that the Explainer would only say it again? Short, in short sentences, without words of the trade, nothing went wrong
 * and no score came out, which the summary doesn't tell. `end`: how the run ended.
 */
export function isPlain(end) {
  const a = end.answer, text = a ? `${a.decision} ${a.why}` : end.summary ?? "", count = (s) => s.split(/\s+/).filter(Boolean).length;
  if (!text.trim() || !end.ok || end.score || ["failed", "mixed"].includes(a?.askedStatus ?? end.askedStatus) || end.unfinished?.length || end.openFindings?.length) return false;
  return count(text) <= WORDS && text.split(/[.!?:;]+(?:\s|$)/).every((s) => count(s) <= SENTENCE) && !TRADE.some((r) => r.test(text));
}

export { finalizeSimple, formatLead, needsLeadHeadline, outcomeOf, withLead };

/** `pick(tag, not)` returns a model or null. `report`: ask for what the Show & Tell report needs, too. `only`: the words are for that report alone. A result nobody could put in plain words is no reason to fail the run. */
export const explain = ({ run, goal, project, outcome, code, pick, hire, report = false, only = false }) => Effect.gen(function* () {
  const Shape = yield* Effect.promise(() => import("../agents/schemas.mjs"));
  const tried = [];
  for (const tag of ["explain", "explain again"]) {
    const m = yield* pick(`pick ${tag}`, tried);
    if (!m) break;
    tried.push(m.id);
    const r = yield* hire(tag, { project, model: m.model, title: "Explainer", brief: B.ours(B.explain(goal, outcome, report)), returns: Shape.Simple, timeout: "5 minutes" });
    if (r.outcome !== "done") continue;
    const final = finalizeSimple(r.value, outcome);
    yield* code(`log ${tag}`, async () => note(run, { type: "simple", who: "Explainer", model: m.id, thread: r.thread?.threadId, ...final, ...(only && { only: "report" }), plain: final.answer }));
    return final;
  }
  yield* code("log no explanation", async () => note(run, { type: "simple", who: "Explainer", failed: true, ...(only && { only: "report" }), plain: "Nobody could put it in plain words right now." }));
  return null;
});

/** For a run that ended before. */
export const explainLater = ({ run, project, code, pick, hire }) => Effect.gen(function* () {
  const was = yield* code("look", async () => {
    const { start, end, events } = look(run), report = !!readReport(run, "report");
    return { goal: start?.goal ?? "", outcome: end ? outcomeOf(end, report && workOf(events)) : null, report };
  });
  const said = was.outcome && (yield* explain({ run, project, code, pick, hire, ...was }));
  yield* code("put away", () => undressed(project, run));
  if (said && was.report) yield* code("report again", () => finalReport(run));
  return { branch: "", ok: !!said, summary: said?.answer ?? "", size: "", checks: [], unfinished: [], droppedTests: [], openFindings: [], notes: [], unproven: [] };
});
