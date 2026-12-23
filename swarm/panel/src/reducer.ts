// Turns a run's event list into display state. Pure: no store, no network.
import type {
  AskedStatus,
  BestLead,
  CheckStep,
  DebateEvent,
  EndEvent,
  GateResult,
  JobEvent,
  Mode,
  PlanLane,
  SaidEvent,
  SwarmEvent,
  ThinkingEvent,
  WaitEvent,
} from "./types";

export type JobStatus = "working" | "retrying" | "done" | "failed";

export interface Question {
  readonly id: string;
  readonly wait: string | null;
  readonly title: string;
  /** Where things stand, said before the question. Null when the asker gave none. */
  readonly context: string | null;
  readonly choices: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly open: boolean;
  readonly choice: string | null;
  /** How long it waits for an answer. */
  readonly timeout: string | null;
  readonly at: string;
}

export interface Job {
  readonly id: string;
  readonly lane: string;
  readonly label: string;
  readonly model: string | null;
  readonly difficulty: string | null;
  readonly status: JobStatus;
  readonly text: unknown;
  readonly seconds: number | null;
  readonly thread: string | null;
  /** The T3 step it runs in now. */
  readonly step: string | null;
  /** How many checks passed on this part. */
  readonly passed: number;
  readonly why: string | null;
  readonly plain: string | null;
  readonly firstAt: string;
  readonly lastAt: string;
}

export interface Gate {
  readonly name: string;
  readonly ok: boolean;
  readonly results: ReadonlyArray<GateResult>;
  readonly at: string;
}

/** One Show & Tell report of the run. */
export interface ReportFile {
  readonly file: string;
  /** Where the Markdown file is, on the computer the run was on. */
  readonly path: string | null;
  readonly title: string | null;
  readonly final: boolean;
  readonly at: string;
}

export interface RunState {
  readonly mode: Mode;
  readonly goal: string | null;
  readonly project: string | null;
  readonly branch: string | null;
  readonly t3RunId: string | null;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly phase: string | null;
  /** The stage it is in, or was in when it ended. */
  readonly stage: string | null;
  /** The stages this run goes through. Empty in logs of older versions. */
  readonly steps: ReadonlyArray<string>;
  /** The roles that will take part, less those that won't come after all. Empty in logs of older versions. */
  readonly team: ReadonlyArray<string>;
  /** It went through every stage. A run that was stopped didn't. */
  readonly finished: boolean;
  /** T3 thread per step. */
  readonly threads: Readonly<Record<string, string>>;
  readonly ok: boolean | null;
  readonly questions: ReadonlyArray<Question>;
  readonly planSummary: string | null;
  readonly lanes: ReadonlyArray<PlanLane>;
  readonly plannedTasks: number;
  readonly jobs: ReadonlyArray<Job>;
  readonly said: ReadonlyArray<SaidEvent>;
  /** AIs at work that have not reported yet. */
  readonly thinking: ReadonlyArray<ThinkingEvent>;
  readonly debates: ReadonlyArray<DebateEvent>;
  /** What was said to one of them (`who`, or "all") and what they answered. */
  readonly talk: ReadonlyArray<{ readonly who: string; readonly from: string; readonly text: string; readonly mine: boolean; readonly asked?: boolean }>;
  readonly gates: ReadonlyArray<Gate>;
  /** The checks that code runs right now, and since when. Null when none do. */
  readonly checking: { readonly since: string; readonly checks: ReadonlyArray<CheckStep> } | null;
  /** Why it stands still right now, or null. */
  readonly still: WaitEvent | null;
  /** The outcome in plain words, and how often somebody tried to write it. */
  readonly simple: { readonly answer: string; readonly why: ReadonlyArray<string>; readonly sure: string; readonly next: string | null; readonly askedStatus?: AskedStatus; readonly bestLead?: BestLead } | null;
  readonly simpleTries: number;
  readonly reports: ReadonlyArray<ReportFile>;
  readonly end: EndEvent | null;
  readonly lastAt: string | null;
}

export const emptyRun: RunState = {
  mode: "build",
  goal: null,
  project: null,
  branch: null,
  t3RunId: null,
  startedAt: null,
  endedAt: null,
  phase: null,
  stage: null,
  steps: [],
  team: [],
  finished: false,
  threads: {},
  ok: null,
  questions: [],
  planSummary: null,
  lanes: [],
  plannedTasks: 0,
  jobs: [],
  said: [],
  thinking: [],
  debates: [],
  talk: [],
  gates: [],
  checking: null,
  still: null,
  simple: null,
  simpleTries: 0,
  reports: [],
  end: null,
  lastAt: null,
};

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

function normalizeChoices(raw: ReadonlyArray<unknown> | undefined): Question["choices"] {
  const out: { value: string; label: string }[] = [];
  for (const c of raw ?? []) {
    if (typeof c === "string") out.push({ value: c, label: c });
    else if (c && typeof c === "object") {
      const o = c as Record<string, unknown>;
      const value = str(o.value) ?? str(o.id) ?? str(o.choice) ?? str(o.label);
      const label = str(o.label) ?? str(o.title) ?? value;
      if (value && label) out.push({ value, label });
    }
  }
  return out;
}

function jobStatus(state: unknown): JobStatus {
  return state === "done" || state === "failed" || state === "retrying" ? state : "working";
}

function upsert<T>(list: ReadonlyArray<T>, match: (item: T) => boolean, make: (old: T | null) => T) {
  const i = list.findIndex(match);
  if (i < 0) return [...list, make(null)];
  const next = list.slice();
  next[i] = make(list[i] as T);
  return next;
}

export function reduceEvent(s: RunState, e: SwarmEvent): RunState {
  const at = typeof e.at === "string" ? e.at : "";
  // A paused run that does something again isn't paused. One that waits for a limit says itself when that is over.
  const moves = e.type === "said" || e.type === "job" || e.type === "checks" || e.type === "gate" || e.type === "phase" || e.type === "resumed" || e.type === "end";
  const still = moves && (s.still?.why !== "limit" || e.type === "end" || e.type === "resumed") ? null : s.still;
  const base = { ...s, still, lastAt: at || s.lastAt };
  switch (e.type) {
    case "start":
      return {
        ...base,
        mode: e.mode === "plan" ? "plan" : "build",
        steps: e.steps ?? s.steps,
        team: Array.isArray(e.team) ? e.team.filter((x): x is string => typeof x === "string") : s.team,
        goal: str(e.goal) ?? s.goal,
        project: str(e.project) ?? s.project,
        branch: str(e.branch) ?? s.branch,
        t3RunId: str(e.runId) ?? s.t3RunId,
        startedAt: s.startedAt ?? at,
      };
    case "phase":
      return {
        ...base,
        phase: str(e.phase) ?? s.phase,
        team: Array.isArray(e.skip) ? s.team.filter((x) => !e.skip!.includes(x)) : s.team,
        stage: e.phase === "done" ? s.stage : (str(e.phase) ?? s.stage),
        finished: s.finished || e.phase === "done",
        startedAt: s.startedAt ?? at,
      };
    case "thread":
      return { ...base, threads: { ...s.threads, [e.step]: e.thread } };
    case "said":
      return {
        ...base,
        said: [...s.said, e],
        thinking: s.thinking.filter((t) => t.who !== e.who),
        startedAt: s.startedAt ?? at,
      };
    // The Librarian says nothing in the talk, but has been at work.
    case "cards":
      return e.who ? { ...base, said: [...s.said, { ...e, type: "said", who: e.who, ok: true, quiet: true }] } : base;
    case "thinking":
      return { ...base, thinking: [...s.thinking.filter((t) => t.who !== e.who), e] };
    case "wait":
      return { ...base, still: e.state === "over" ? null : e };
    case "debate":
      return { ...base, debates: [...s.debates, e] };
    case "steer":
      return { ...base, talk: [...s.talk, { who: e.to, from: e.from, text: e.text, mine: true, asked: e.reply === true }] };
    case "simple":
      if (e.only === "report") return base;
      return {
        ...base,
        simpleTries: s.simpleTries + 1,
        simple: e.failed || !str(e.answer) ? s.simple : { answer: e.answer!, why: e.why ?? [], sure: e.sure ?? "", next: str(e.next), ...(e.askedStatus && { askedStatus: e.askedStatus }), ...(e.bestLead && { bestLead: e.bestLead }) },
      };
    case "report":
      return { ...base, reports: upsert(s.reports, (r) => r.file === e.file, () => ({ file: e.file, path: str(e.path), title: str(e.title), final: e.final === true, at })) };
    case "reply":
      return { ...base, talk: [...s.talk, { who: e.who, from: e.who, text: e.text, mine: false }] };
    case "question": {
      if (typeof e.id !== "string") return base;
      const questions = upsert(
        s.questions,
        (q) => q.id === e.id,
        (old) => {
          const choices = normalizeChoices(e.choices);
          const answered = e.state === "answered" || (e.state == null && e.choice != null);
          return {
            id: e.id,
            wait: str(e.wait) ?? old?.wait ?? null,
            title: str(e.title) ?? old?.title ?? "A question",
            context: str(e.context) ?? old?.context ?? null,
            choices: choices.length > 0 ? choices : (old?.choices ?? []),
            open: !answered,
            choice: str(e.choice) ?? old?.choice ?? null,
            timeout: str(e.timeout) ?? old?.timeout ?? null,
            at: old?.at ?? at,
          };
        },
      );
      return { ...base, questions };
    }
    case "plan": {
      const lanes = Array.isArray(e.lanes) ? e.lanes : s.lanes;
      const plannedTasks = lanes.reduce((n, l) => n + (l.tasks?.length ?? 0), 0);
      return { ...base, planSummary: str(e.summary) ?? s.planSummary, lanes, plannedTasks };
    }
    case "job": {
      const j: JobEvent = e;
      if (typeof j.job !== "string") return base;
      const jobs = upsert(
        s.jobs,
        (x) => x.id === j.job,
        (old) => ({
          id: j.job,
          lane: str(j.lane) ?? old?.lane ?? "council",
          label: str(j.label) ?? old?.label ?? j.job,
          model: str(j.model) ?? old?.model ?? null,
          difficulty: str(j.difficulty) ?? old?.difficulty ?? null,
          status: jobStatus(j.state),
          text: j.text ?? old?.text ?? null,
          seconds: typeof j.seconds === "number" ? j.seconds : (old?.seconds ?? null),
          // A try by another model is another step, in another thread.
          thread: str(j.thread) ?? (j.step && j.step !== old?.step ? null : (old?.thread ?? null)),
          step: str(j.step) ?? old?.step ?? null,
          passed: j.checks?.filter((c) => c.ok).length ?? 0,
          why: str(j.why) ?? old?.why ?? null,
          plain: str(j.plain) ?? old?.plain ?? null,
          firstAt: old?.firstAt ?? at,
          lastAt: at,
        }),
      );
      return { ...base, jobs, startedAt: s.startedAt ?? at };
    }
    case "checks":
      return { ...base, checking: { since: s.checking?.since ?? at, checks: Array.isArray(e.checks) ? e.checks : [] } };
    case "gate": {
      if (typeof e.name !== "string") return base;
      const gates = upsert(
        s.gates,
        (g) => g.name === e.name,
        () => ({ name: e.name, ok: e.ok === true, results: e.results ?? [], at }),
      );
      return { ...base, gates, checking: null };
    }
    case "end":
      return {
        ...base,
        end: e,
        checking: null,
        thinking: [],
        // Never without a time, or it would look as if it went on.
        endedAt: at || s.endedAt || s.lastAt || s.startedAt,
        ok: e.ok === true,
        phase: "done",
        branch: e.idle ? null : str(e.branch) ?? s.branch, // nothing was built, so there is nothing on it
      };
    default:
      return base;
  }
}

export function reduceEvents(events: ReadonlyArray<SwarmEvent>): RunState {
  let s = emptyRun;
  for (const e of events) s = reduceEvent(s, e);
  return s;
}

export function jobCounts(s: RunState) {
  const total = Math.max(s.jobs.length, s.plannedTasks);
  const done = s.jobs.filter((j) => j.status === "done").length;
  const failed = s.jobs.filter((j) => j.status === "failed").length;
  const working = s.jobs.filter((j) => j.status === "working" || j.status === "retrying").length;
  return { total, done, failed, working };
}

export function openQuestions(s: RunState): ReadonlyArray<Question> {
  return s.questions.filter((q) => q.open);
}

export function isRunning(s: RunState): boolean {
  return s.startedAt !== null && s.endedAt === null;
}

export function elapsedSeconds(s: RunState, nowMs: number): number {
  if (!s.startedAt) return 0;
  const start = Date.parse(s.startedAt);
  const end = s.endedAt ? Date.parse(s.endedAt) : nowMs;
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, (end - start) / 1000) : 0;
}
