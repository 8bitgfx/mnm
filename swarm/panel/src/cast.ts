// Who is on stage, where they stand, and what the panel says. Pure.
import { endedEarly } from "./ended";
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
  /** Being finished is not being right: whether what it made passed a check by something or someone else. */
  readonly verdict: "passed" | "wrong" | null;
  /** Its T3 thread, to see what it is doing. */
  readonly thread: string | null;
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
  Scout: "Finds what already exists: your own work, open source, papers and proven maths",
  Lead: "Makes the plan and settles it",
  Reviewer: "Looks for bugs",
  Referee: "Catches what is false",
  Judge: "Decides whether the code or the test is wrong",
  "Harsh test writer": "Writes tough tests to catch mistakes",
};
export const roleOf = (who: string) => ROLE[who] ?? (/^Helper \d/.test(who) ? "Tries one thing out for the Lead" : null) ?? "Leads this part and checks its work";
const shortName = (who: string) =>
  who === "Harsh test writer" ? "Tester" : who.replace(/\s+manager$/i, "");
const isManager = (who: string) => /\smanager$/i.test(who);
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

const makes = (who: string) => who === "Lead" || isManager(who);
/**
 * The Lead's and the managers' work counts as checked once the whole passed. The others ask or judge, so there is
 * nothing of theirs to check.
 */
function verdictOf(who: string, run: RunState): Orb["verdict"] {
  if (!makes(who) || !run.finished) return null;
  if (run.mode === "build") {
    const last = run.gates.at(-1);
    return run.ok && last?.ok && last.results.length ? "passed" : null;
  }
  const claims = run.end?.answer?.claims ?? [];
  if (claims.some((c) => c.state === "wrong")) return "wrong";
  return claims.length && claims.every((c) => c.state === "checked") ? "passed" : null;
}

/** Where somebody's work stands, in words. */
export function standing(o: Orb): string {
  if (o.state === "working") return "Working";
  if (o.state === "retrying") return "Fixing what the checks found";
  if (o.state === "failed") return "Could not finish";
  if (o.verdict === "passed") return "Finished, and its work passed the checks";
  if (o.verdict === "wrong") return "Finished, but part of its work didn't hold";
  return !o.big || makes(o.key) ? "Finished. Its work isn't confirmed" : "Finished";
}

export interface Talk {
  readonly from: string;
  readonly to: string;
}
/** The Questioner and the Lead go back and forth about the draft. Who just spoke, and who is thinking about it. */
export function talking(run: RunState): Talk | null {
  if (run.endedAt) return null;
  if (run.thinking.some((t) => t.who === "Lead" && /^answer \d/.test(t.step ?? ""))) return { from: "Questioner", to: "Lead" };
  return run.thinking.some((t) => t.who === "Questioner" && /^examine \d/.test(t.step ?? "")) ? { from: "Lead", to: "Questioner" } : null;
}

/** Everyone who has spoken or is thinking, newest word each. */
export function speakers(run: RunState): Draft[] {
  const all = new Map<string, Draft>();
  for (const s of run.said) {
    all.set(s.who, {
      key: s.who,
      name: shortName(s.who),
      to: s.who,
      model: s.model ?? null,
      big: true,
      state: s.ok === false ? "failed" : "done",
      verdict: s.ok === false ? null : verdictOf(s.who, run),
      thread: s.thread ?? null,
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
      verdict: null,
      thread: t.thread ?? (t.step ? run.threads[t.step] : undefined) ?? null,
      doing: roleOf(t.who),
      said: old?.said ?? null,
      why: null,
      seconds: null,
    });
  }
  return [...all.values()];
}

const RANK: Record<OrbState, number> = { working: 0, retrying: 0, failed: 1, done: 2, ghost: 3 };
/** At most `n`, in the order they came: whoever is at work first, then the latest to finish, and only then what is still to come. */
function most(all: ReadonlyArray<Draft>, n: number): Draft[] {
  if (all.length <= n) return [...all];
  const place = new Map(all.map((d, i) => [d, d.state === "ghost" ? i : -i]));
  const keep = new Set(all.toSorted((a, b) => RANK[a.state] - RANK[b.state] || place.get(a)! - place.get(b)!).slice(0, n));
  return all.filter((d) => keep.has(d));
}

/** Only those who matter now: the council while thinking, the builders while building. */
export function cast(run: RunState, models: ModelsResponse | null): Orb[] {
  if (!run.startedAt) return team(models);
  const building = run.phase === "build" || run.phase === "join";
  const inner = most(speakers(run).filter((s) => (building ? isManager(s.key) || s.state === "working" : !isManager(s.key))), 6);

  const outer: Draft[] = run.jobs
    .filter((j) => building || (!run.endedAt && (j.status === "working" || j.status === "retrying")))
    .map((j): Draft => ({
      key: j.id,
      lane: j.lane,
      name: j.label,
      to: j.label,
      model: j.model,
      big: false,
      state: j.status,
      verdict: j.status === "done" && j.passed ? "passed" : null,
      thread: j.thread ?? (j.step ? run.threads[j.step] : undefined) ?? null,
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
          verdict: null,
          thread: null,
          doing: title,
          said: null,
          why: null,
          seconds: null,
        });
      }
    }
  }
  // One circle, each builder right after its manager, so nobody overlaps.
  const left = most(outer, 14);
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
        verdict: null,
        thread: null,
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

const TITLE: Record<string, string> = {
  questions: "Thinking",
  plan: "Planning",
  build: "Building",
  join: "Joining",
  test: "Testing",
  review: "Checking",
};

const DECIDING: Record<string, string> = { questions: "Thinking", plan: "Working it out", review: "Testing the answer" };

export function headline(run: RunState, down: boolean, waking = false, starting = false): { title: string; sub: string } {
  if (down && waking) return { title: "Waking up", sub: "MnM is starting." };
  if (down) return { title: "Asleep", sub: "MnM isn't running." };
  if (!run.startedAt && starting) return { title: "Starting", sub: "Your team gets ready." };
  if (!run.startedAt) return { title: "Ready", sub: "Your team is waiting." };
  const early = endedEarly(run);
  if (early) return { title: "Stopped", sub: run.mode === "plan" ? "There is no answer." : "It isn't finished." };
  const gaps = Array.isArray(run.end?.unproven) && run.end.unproven.length > 0;
  if (run.endedAt && run.mode === "plan") {
    if (!run.end?.answer) return { title: "Stopped", sub: "There is no answer." };
    if (!run.ok) return { title: "Be careful", sub: "Part of the answer didn't hold." };
    return { title: "Decided", sub: run.end.answer.claims?.some((c) => c.state === "wrong") ? "It stands, though one of its reasons fell." : gaps ? "Not everything is confirmed yet." : "It held when others tested it." };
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
  if (run.still) {
    return run.still.state === "gave up" ? { title: "Standing still", sub: "It couldn't go on by itself." } : { title: "Waiting", sub: run.still.plain ?? "It goes on by itself." };
  }
  const n = run.thinking.length + jobCounts(run).working;
  const checks = run.checking?.checks ?? [], nth = checks.findIndex((x) => x.state === "now") + 1;
  if (checks.length && !n) return { title: "Testing", sub: nth ? `Check ${nth} of ${checks.length} is running.` : "The checks are done." };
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
