// The Explainer: says how a run ended so that a 14-year-old gets it. A cheap model of its own, because whoever did the work can't see the jargon any more.
// Part of the workflow: it uses the globals that T3 sets. It runs at the end of a run, or alone for one that ended before.
import * as B from "./briefs.mjs";
import { look } from "./follow.mjs";
import { note } from "./runs.mjs";
import * as Shape from "./schemas.mjs";

/** What the Explainer gets to read: the outcome, without the paths and scripts behind it. */
export const outcomeOf = (end) => (end.answer ? {
  decision: end.answer.decision, why: end.answer.why,
  reasons: end.answer.claims.map((c) => ({ text: c.text, tested: c.mark ?? c.state })),
  rejected: end.answer.rejected, nobodyKnows: end.answer.unsure, next: end.answer.next, careful: end.unproven,
} : { summary: end.summary, finished: end.ok, checks: end.checks, notDone: end.unfinished, problems: end.openFindings, notChecked: end.unproven });

/** `pick(tag, not)` returns a model or null. A result nobody could put in plain words is no reason to fail the run. */
export const explain = ({ run, goal, project, outcome, code, pick }) => Effect.gen(function* () {
  const tried = [];
  for (const tag of ["explain", "explain again"]) {
    const m = yield* pick(`pick ${tag}`, tried);
    if (!m) break;
    tried.push(m.id);
    const r = yield* T3.agent.try(tag, { project, model: m.model, title: "Explainer", brief: B.ours(B.explain(goal, outcome)), returns: Shape.Simple, timeout: "5 minutes" });
    if (r.outcome !== "done") continue;
    yield* code(`log ${tag}`, async () => note(run, { type: "simple", who: "Explainer", model: m.id, thread: r.thread?.threadId, ...r.value, plain: r.value.answer }));
    return r.value;
  }
  yield* code("log no explanation", async () => note(run, { type: "simple", who: "Explainer", failed: true, plain: "Nobody could put it in plain words right now." }));
  return null;
});

/** For a run that ended before. */
export const explainLater = ({ run, project, code, pick }) => Effect.gen(function* () {
  const was = yield* code("look", async () => { const { start, end } = look(run); return { goal: start?.goal ?? "", outcome: end ? outcomeOf(end) : null }; });
  const said = was.outcome && (yield* explain({ run, project, code, pick, ...was }));
  return { branch: "", ok: !!said, summary: said?.answer ?? "", size: "", checks: [], unfinished: [], droppedTests: [], openFindings: [], notes: [], unproven: [] };
});
