// The Explainer: says how a run ended in everyday words. A cheap model of its own, because whoever did the work can't see the jargon any more.
// Part of the workflow: it uses the globals that T3 sets. It runs at the end of a run, or alone for one that ended before.
import * as B from "./briefs.mjs";
import { look } from "./follow.mjs";
import { note } from "./runs.mjs";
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

/** What the Explainer gets to read: the outcome, without the paths and scripts behind it. */
export const outcomeOf = (end, work) => (end.answer ? {
  decision: end.answer.decision, why: end.answer.why,
  reasons: end.answer.claims.map((c) => ({ text: c.text, tested: c.mark ?? c.state })),
  rejected: end.answer.rejected, nobodyKnows: end.answer.unsure, next: end.answer.next, careful: end.unproven,
} : { summary: end.summary, finished: end.ok, checks: end.checks, notDone: end.unfinished, problems: end.openFindings, notChecked: end.unproven, ...(work && { work }) });

/** `pick(tag, not)` returns a model or null. `report`: ask for what the Show & Tell report needs, too. `only`: the words are for that report alone. A result nobody could put in plain words is no reason to fail the run. */
export const explain = ({ run, goal, project, outcome, code, pick, report = false, only = false }) => Effect.gen(function* () {
  const Shape = yield* Effect.promise(() => import("./schemas.mjs"));
  const tried = [];
  for (const tag of ["explain", "explain again"]) {
    const m = yield* pick(`pick ${tag}`, tried);
    if (!m) break;
    tried.push(m.id);
    const r = yield* T3.agent.try(tag, { project, model: m.model, title: "Explainer", brief: B.ours(B.explain(goal, outcome, report)), returns: Shape.Simple, timeout: "5 minutes" });
    if (r.outcome !== "done") continue;
    yield* code(`log ${tag}`, async () => note(run, { type: "simple", who: "Explainer", model: m.id, thread: r.thread?.threadId, ...r.value, ...(only && { only: "report" }), plain: r.value.answer }));
    return r.value;
  }
  yield* code("log no explanation", async () => note(run, { type: "simple", who: "Explainer", failed: true, ...(only && { only: "report" }), plain: "Nobody could put it in plain words right now." }));
  return null;
});

/** For a run that ended before. */
export const explainLater = ({ run, project, code, pick }) => Effect.gen(function* () {
  const was = yield* code("look", async () => {
    const { start, end, events } = look(run), report = !!readReport(run, "report");
    return { goal: start?.goal ?? "", outcome: end ? outcomeOf(end, report && workOf(events)) : null, report };
  });
  const said = was.outcome && (yield* explain({ run, project, code, pick, ...was }));
  if (said && was.report) yield* code("report again", () => finalReport(run));
  return { branch: "", ok: !!said, summary: said?.answer ?? "", size: "", checks: [], unfinished: [], droppedTests: [], openFindings: [], notes: [], unproven: [] };
});
