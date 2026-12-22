// How far a run is, counted in things that really happened. Nothing here guesses how long something takes. Pure.
import type { RunState } from "./reducer";

export interface Milestone {
  readonly part: "plan" | "build" | "check";
  readonly label: string;
  readonly state: "todo" | "now" | "done" | "failed";
}

const BUILD = ["questions", "plan", "build", "join", "test", "review"];

export function milestones(run: RunState): Milestone[] {
  if (!run.startedAt) return [];
  const answered = (who: string) => run.said.some((s) => s.who === who && s.ok !== false);
  const busy = (who: string) => run.thinking.some((t) => t.who === who);
  const step = (part: Milestone["part"], label: string, done: boolean, now: boolean): Milestone => ({
    part,
    label,
    state: done ? "done" : now && !run.endedAt ? "now" : "todo",
  });
  const by = (part: Milestone["part"], label: string, who: string) => step(part, label, answered(who), busy(who));
  // Runs from before 0.3.16 called the Checker a Referee, and a Helper who looks things up a Scout.
  const named = (now: string, before: string) => (answered(before) || busy(before) ? before : now);
  if (run.mode === "plan") {
    const helper = named("Helper", "Scout"), checker = named("Checker", "Referee");
    return [
      // With the debate off he never speaks, and the run still has to reach its last step.
      ...(!run.steps.length || run.steps.includes("questions") || answered("Questioner") || busy("Questioner") ? [by("plan", "Question examined", "Questioner")] : []),
      ...(answered(helper) || busy(helper) ? [by("plan", "Existing work looked up", helper)] : []),
      by("plan", "Answer written", "Lead"),
      by("check", "Tested by another AI", checker),
      step("check", "Answer settled", run.finished, run.phase === "review" && answered(checker)),
    ];
  }
  const order = run.steps.length ? run.steps : BUILD;
  const at = order.indexOf(run.stage ?? "");
  const stage = (part: Milestone["part"], label: string, name: string) => {
    const i = order.indexOf(name);
    return i < 0 ? [] : [step(part, label, run.finished || at > i, at === i)];
  };
  const work = run.lanes.flatMap((lane) => {
    const left = new Set(run.jobs.filter((j) => j.lane === lane.id));
    const planned = (lane.tasks ?? []).map((t) => {
      const label = t.title ?? t.id ?? "A task";
      const job = [...left].find((j) => j.label === label || j.id === t.id);
      if (job) left.delete(job);
      return { label, job };
    });
    return [...planned, ...[...left].map((job) => ({ label: job.label, job }))].map(
      ({ label, job }): Milestone => ({
        part: "build",
        label,
        state: !job ? "todo" : job.status === "done" ? "done" : job.status === "failed" ? "failed" : run.endedAt ? "todo" : "now",
      }),
    );
  });
  const debated = (i: number) => i < order.indexOf("plan") || !(run.finished || at > i) || run.said.some((s) => s.who === "Questioner") || busy("Questioner");
  return [
    ...(debated(order.indexOf("questions")) ? stage("plan", "Plan questioned", "questions") : []),
    step("plan", "Plan made", run.lanes.length > 0, run.phase === "plan"),
    ...work,
    ...stage("check", "Parts joined", "join"),
    ...stage("check", "All checks run on the whole", "test"),
    ...stage("check", "Reviewed by someone else", "review"),
  ];
}

/** Share of each part that is done. `build` is null when nothing gets built. */
export interface Progress {
  readonly plan: number;
  readonly build: number | null;
  readonly check: number;
  readonly done: number;
  /** Null while the work has no plan yet, so nobody can know how much there is. */
  readonly total: number | null;
}
export function progress(run: RunState): Progress {
  const all = milestones(run);
  const share = (part: Milestone["part"]) => {
    const mine = all.filter((m) => m.part === part);
    return mine.length ? mine.filter((m) => m.state === "done").length / mine.length : 0;
  };
  const checks = run.checking?.checks ?? [];
  // The ring also moves while the checks run, by what they say themselves.
  const part = checks.length ? checks.reduce((n, c) => n + (c.state === "ok" || c.state === "bad" ? 1 : (c.percent ?? 0) / 100), 0) / checks.length : 0;
  const known = run.mode === "plan" || run.lanes.length > 0;
  return {
    plan: share("plan"),
    build: run.mode === "plan" ? null : share("build"),
    check: share("check") + part / Math.max(1, all.filter((m) => m.part === "check").length),
    done: all.filter((m) => m.state === "done").length,
    total: known && all.length ? all.length : null,
  };
}
