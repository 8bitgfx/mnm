// Who is on stage, where they stand, and what the panel says. Pure.
import { jobCounts, openQuestions, type JobStatus, type RunState } from "./reducer";
import type { ModelsResponse } from "./types";

export type OrbState = "ghost" | JobStatus;
export interface Orb {
  readonly key: string;
  readonly name: string;
  /** What to call them in a message. Null when there is nobody to talk to. */
  readonly to: string | null;
  readonly model: string | null;
  readonly state: OrbState;
  readonly big: boolean;
  readonly doing: string;
  readonly said: string | null;
  readonly why: string | null;
  readonly seconds: number | null;
  /** Percent of the stage. */
  readonly x: number;
  readonly y: number;
}
type Draft = Omit<Orb, "x" | "y"> & { readonly lane?: string };

const at = (d: Draft, turn: number, r: number): Orb => ({
  ...d,
  x: 50 + r * Math.sin(turn * 2 * Math.PI),
  y: 50 - r * Math.cos(turn * 2 * Math.PI),
});

const ROLE: Record<string, string> = {
  Questioner: "Asks if this is the right question",
  Dispatcher: "Sizes up the job",
  Scout: "Looks for things that already exist",
  Lead: "Makes the plan and settles it",
  Reviewer: "Looks for bugs",
  Referee: "Tries to prove the result wrong",
  Judge: "Decides whether the code or the test is wrong",
  "Harsh test writer": "Writes tough tests to catch mistakes",
};
const roleOf = (who: string) => ROLE[who] ?? "Leads this part and checks its work";
const shortName = (who: string) =>
  who === "Harsh test writer" ? "Tester" : who.replace(/\s+manager$/i, "");
const isManager = (who: string) => /\smanager$/i.test(who);
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Everyone who has spoken or is thinking, newest word each. */
function speakers(run: RunState): Draft[] {
  const all = new Map<string, Draft>();
  for (const s of run.said) {
    all.set(s.who, {
      key: s.who,
      name: shortName(s.who),
      to: s.who,
      model: s.model ?? null,
      big: true,
      state: s.ok === false ? "failed" : "done",
      doing: roleOf(s.who),
      said: text(s.plain),
      why: null,
      seconds: null,
    });
  }
  for (const t of run.thinking) {
    const old = all.get(t.who);
    all.set(t.who, {
      key: t.who,
      name: shortName(t.who),
      to: t.who,
      model: t.model ?? old?.model ?? null,
      big: true,
      state: "working",
      doing: roleOf(t.who),
      said: old?.said ?? null,
      why: null,
      seconds: null,
    });
  }
  return [...all.values()];
}

/** Only those who matter now: the council while thinking, the builders while building. */
export function cast(run: RunState, models: ModelsResponse | null): Orb[] {
  if (!run.startedAt) return team(models);
  const building = run.phase === "build" || run.phase === "join";
  const inner = speakers(run)
    .filter((s) => (building ? isManager(s.key) || s.state === "working" : !isManager(s.key)))
    .slice(-6);

  const outer: Draft[] = run.jobs
    .filter((j) => building || (!run.endedAt && (j.status === "working" || j.status === "retrying")))
    .map((j) => ({
      key: j.id,
      lane: j.lane,
      name: j.label,
      to: j.label,
      model: j.model,
      big: false,
      state: j.status,
      doing: j.label,
      said: text(j.plain),
      why: j.why,
      seconds: j.seconds,
    }));
  if (building) {
    const started = new Set(run.jobs.flatMap((j) => [`${j.lane} ${j.label}`, j.id]));
    for (const lane of run.lanes) {
      for (const t of lane.tasks ?? []) {
        const title = t.title ?? t.id ?? "A job";
        if (started.has(`${lane.id} ${title}`) || (t.id && started.has(t.id))) continue;
        outer.push({
          key: `${lane.id} ${title}`,
          lane: lane.id,
          name: title,
          to: null,
          model: null,
          big: false,
          state: "ghost",
          doing: title,
          said: null,
          why: null,
          seconds: null,
        });
      }
    }
  }
  // One circle, each builder right after its manager, so nobody overlaps.
  const left = outer.slice(-14);
  const circle: Draft[] = [];
  for (const boss of inner) {
    const lane = laneOf(boss.key, run);
    circle.push(boss);
    for (let i = 0; i < left.length; ) {
      if (lane && left[i]!.lane === lane) circle.push(left.splice(i, 1)[0]!);
      else i++;
    }
  }
  circle.push(...left);
  return circle.map((d, i) => at(d, i / circle.length, circle.length > 7 ? 41 : 37));
}

const laneOf = (who: string, run: RunState) => {
  const name = shortName(who).toLowerCase();
  return run.lanes.find((l) => l.id.toLowerCase() === name || l.title?.toLowerCase() === name)?.id;
};

/** Before the first run: the models that would be picked. */
function team(models: ModelsResponse | null): Orb[] {
  const picks = models?.picks ?? {};
  const roles = ["council", "manager", "easy", "hard"] as const;
  const ids = [
    ...new Set(roles.flatMap((r) => (picks[r] ?? []).slice(0, 3).map((p) => p.id))),
  ].slice(0, 7);
  return ids.map((id, i) =>
    at(
      {
        key: id,
        name: "",
        to: null,
        model: id,
        big: true,
        state: "done",
        doing: "Ready to work",
        said: null,
        why: null,
        seconds: null,
      },
      i / ids.length,
      36,
    ),
  );
}

export interface Progress {
  readonly plan: number;
  /** Null when nothing gets built: plan mode. */
  readonly build: number | null;
  readonly check: number;
}
export function progress(run: RunState): Progress {
  if (run.mode === "plan") {
    if (run.endedAt) return { plan: 1, build: null, check: 1 };
    const [plan, check] = { questions: [0.3, 0], plan: [0.7, 0], review: [1, 0.5] }[run.phase ?? ""] ?? [0, 0];
    return { plan: plan!, build: null, check: check! };
  }
  if (run.endedAt && run.ok) return { plan: 1, build: 1, check: 1 };
  const { done, total } = jobCounts(run);
  const built = total ? Math.min(1, done / total) : 0;
  switch (run.phase) {
    case "questions":
      return { plan: 0.3, build: 0, check: 0 };
    case "plan":
      return { plan: 0.7, build: 0, check: 0 };
    case "build":
      return { plan: 1, build: built, check: 0 };
    case "join":
      return { plan: 1, build: built, check: 0.1 };
    case "test":
      return { plan: 1, build: built, check: 0.4 };
    case "review":
      return { plan: 1, build: built, check: 0.75 };
    default:
      return { plan: run.lanes.length ? 1 : 0, build: built, check: 0 };
  }
}

const TITLE: Record<string, string> = {
  questions: "Thinking",
  plan: "Planning",
  build: "Building",
  join: "Joining",
  test: "Testing",
  review: "Checking",
};

const DECIDING: Record<string, string> = { questions: "Thinking", plan: "Working it out", review: "Testing the answer" };

export function headline(run: RunState, down: boolean, waking = false): { title: string; sub: string } {
  if (down && waking) return { title: "Waking up", sub: "MnM is starting." };
  if (down) return { title: "Asleep", sub: "MnM isn't running." };
  if (!run.startedAt) return { title: "Ready", sub: "Your team is waiting." };
  const gaps = Array.isArray(run.end?.unproven) && run.end.unproven.length > 0;
  if (run.endedAt && run.mode === "plan") {
    if (!run.end?.answer) return { title: "Stopped", sub: "There is no answer." };
    if (!run.ok) return { title: "Be careful", sub: "Part of the answer didn't hold." };
    return { title: "Decided", sub: gaps ? "Not all of it could be shown." : "It held when others tested it." };
  }
  if (run.endedAt) {
    return run.ok
      ? { title: "Done", sub: gaps ? "Not everything could be checked." : "Everything passed." }
      : { title: "Needs a look", sub: "Some things didn't work." };
  }
  const open = openQuestions(run).length;
  if (open) {
    return { title: "Your turn", sub: open === 1 ? "One quick question." : `${open} quick questions.` };
  }
  const n = run.thinking.length + jobCounts(run).working;
  return {
    title: (run.mode === "plan" ? DECIDING : TITLE)[run.phase ?? ""] ?? "Starting",
    sub: n ? `${n} ${n === 1 ? "AI" : "AIs"} working` : "One moment.",
  };
}

/** Jobs per model, for the result chart. */
export function workByModel(run: RunState) {
  const by = new Map<string, { model: string; done: number; failed: number }>();
  for (const j of run.jobs) {
    if (!j.model) continue;
    const row = by.get(j.model) ?? { model: j.model, done: 0, failed: 0 };
    if (j.status === "done") row.done++;
    else if (j.status === "failed") row.failed++;
    by.set(j.model, row);
  }
  return [...by.values()].filter((r) => r.done + r.failed > 0).sort((a, b) => b.done - a.done);
}
