// Who is on stage, who works for whom, and what the panel says. Pure. Where they sit: seats.ts.
import { endedEarly } from "./ended";
import { jobCounts, openQuestions, type JobStatus, type RunState } from "./reducer";
import { PARTS } from "./seats";
import type { ModelsResponse } from "./types";

/**
 * "stopped" was still at work when the run ended. A "ghost" is a planned job nobody has started, a "part" a piece of the build (only runs
 * from before 0.3.16 had a manager who led one), and "waiting" somebody with a role who will take part but hasn't started.
 */
export type OrbState = "ghost" | "part" | "waiting" | "stopped" | JobStatus;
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
  /** The key of the one they work for, or null for somebody with a role of their own. */
  readonly boss: string | null;
  /** Their number among those who work for the same one. It never changes during a run. */
  readonly nth: number;
  /** Which part of the build they lead. */
  readonly lane: number | null;
  /** Finished, and others are at work now. */
  readonly quiet: boolean;
}
export const ALONE = { boss: null, nth: 0, lane: null, quiet: false } as const;

const ROLE: Record<string, string> = {
  Questioner: "Asks what the plan rests on, and comes back when repairs go in circles",
  Dispatcher: "Sizes up the job",
  Helper: "Finds what already exists: your own work, open source, papers and proven maths",
  Lead: "Makes the plan and settles it",
  Wildcard: "Proposes a bold alternative",
  Checker: "Built none of it. Writes the hidden tests and reviews the result",
  Judge: "Decides whether the code or the test is wrong",
  Librarian: "Sums up long files, so nobody has to read them again",
  // From here on: names that only runs from before 0.3.16 have.
  Scout: "Finds what already exists: your own work, open source, papers and proven maths",
  Aristotle: "Looks for the pattern behind a claim",
  Reviewer: "Looks for bugs",
  Referee: "Catches what is false",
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
  if (o.state === "stopped") return "Stopped before it was finished";
  if (o.state === "ghost") return "Not started yet";
  if (o.state === "waiting") return "Joins when their turn comes";
  if (o.verdict === "passed") return "Finished, and its work passed the checks";
  if (o.verdict === "wrong") return "Finished, but part of its work didn't hold";
  return !o.big || makes(o.key) ? "Finished. Its work isn't confirmed" : "Finished";
}

export interface Talk {
  readonly from: string;
  readonly to: string;
}
/** The Questioner talks with the Lead about the draft, and with the Judge or the Checker when repairs go in circles. Who just spoke, and who is thinking about it. */
export function talking(run: RunState): Talk | null {
  if (run.endedAt) return null;
  const at = (who: string, step: RegExp) => run.thinking.some((t) => t.who === who && step.test(t.step ?? ""));
  if (at("Lead", /^(?:kept )?answer \d/)) return { from: "Questioner", to: "Lead" };
  for (const to of ["Judge", "Checker"]) if (at(to, /^stuck answer /)) return { from: "Questioner", to };
  if (at("Questioner", /^(?:examine|kept) \d/)) return { from: "Lead", to: "Questioner" };
  if (at("Questioner", /^stuck review/)) return { from: "Checker", to: "Questioner" };
  return at("Questioner", /^stuck /) ? { from: "Judge", to: "Questioner" } : null;
}

/** Everyone who has spoken or is thinking, newest word each. */
export function speakers(run: RunState): Orb[] {
  const all = new Map<string, Orb>();
  for (const s of run.said) {
    all.set(s.who, {
      ...ALONE,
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
      ...ALONE,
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

/** Not an AI: it holds the name of the part, with who builds it under it. */
const part = (key: string, name: string, lane: number | null): Orb => ({
  ...ALONE,
  key,
  name,
  lane,
  to: null,
  model: null,
  state: "part",
  verdict: null,
  thread: null,
  big: true,
  doing: "One part of the work",
  said: null,
  why: null,
  seconds: null,
});

/** Somebody with a role who will take part and hasn't started: a dimmed seat of their own, so nobody wonders where they are. */
export const waiting = (who: string): Orb => ({
  ...ALONE,
  key: who,
  name: shortName(who),
  to: null,
  model: null,
  state: "waiting",
  verdict: null,
  thread: null,
  big: true,
  doing: roleOf(who),
  said: null,
  why: null,
  seconds: null,
});

/** Everyone who had a hand in it, or will, each boss followed by those who work for them. */
export function cast(run: RunState, models: ModelsResponse | null): Orb[] {
  if (!run.startedAt) return team(models);
  const bosses = new Map<string, Orb>(), teams = new Map<string, Orb[]>();
  const join = (boss: string, o: Orb, nth?: number) => {
    const all = teams.get(boss) ?? [];
    teams.set(boss, [...all, { ...o, boss, nth: nth ?? Math.max(-1, ...all.map((x) => x.nth)) + 1 }]);
  };
  const later: (() => void)[] = [];
  let managers = run.mode === "build" ? run.lanes.length : 0;
  for (const s of speakers(run)) {
    const base = s.key.replace(/ \d+$/, "");
    const known = run.lanes.findIndex((l) => l.id === laneOf(s.key, run));
    const lane = !isManager(s.key) ? null : known >= 0 ? known : managers++;
    if (/^Helper \d/.test(s.key) || (lane !== null && lane >= PARTS)) later.push(() => join("Lead", s));
    else if (bosses.has(base)) later.push(() => join(base, s));
    // The first of several with one name sits in that seat, the others by them.
    else bosses.set(base, { ...s, lane });
  }
  // Who will come takes their seat from the start. Once the run is over, who never came isn't shown.
  if (!run.endedAt) for (const who of run.team) if (!bosses.has(who)) bosses.set(who, waiting(who));
  const bossOf = new Map<string, string>();
  if (run.mode === "build") {
    run.lanes.slice(0, PARTS).forEach((l, i) => {
      const boss = [...bosses.values()].find((b) => b.lane === i) ?? part(`part ${l.id}`, l.title ?? l.id, i);
      bosses.set(boss.key, boss);
      bossOf.set(l.id, boss.key);
    });
  }
  // A job takes the place its plan had, so nobody moves when it starts. What came on top of the plan follows after.
  const jobs = new Set(run.jobs);
  const over = run.endedAt !== null;
  for (const l of run.mode === "build" ? run.lanes : []) {
    (l.tasks ?? []).forEach((t, i) => {
      const boss = bossOf.get(l.id), title = t.title ?? t.id ?? "A job";
      const j = [...jobs].find((x) => (t.id && x.id === t.id) || (x.lane === l.id && x.label === title));
      if (j) jobs.delete(j);
      const orb = j ? worker(j, run) : over ? null : { ...part(`${l.id} ${title}`, title, null), state: "ghost" as const, big: false, doing: title };
      if (orb) join(boss ?? "Lead", orb, boss ? i : undefined);
    });
  }
  for (const j of jobs) {
    const boss = bossOf.get(j.lane) ?? "Lead", planned = run.lanes.find((l) => l.id === j.lane)?.tasks?.length ?? 0;
    const last = Math.max(-1, ...(teams.get(boss) ?? []).map((x) => x.nth));
    join(boss, worker(j, run), Math.max(last + 1, bossOf.has(j.lane) ? planned : 0));
  }
  for (const add of later) add();
  if (teams.has("Lead") && !bosses.has("Lead")) bosses.set("Lead", part("Lead", "Team", null));

  // Who is finished steps back while others work. Whoever leads people at work, or is talked to, stays.
  const talk = talking(run), busy = (o: Orb) => o.state === "working" || o.state === "retrying";
  const rests = (o: Orb) => o.state === "stopped" || (!over && o.state === "done" && talk?.from !== o.key && talk?.to !== o.key && !(teams.get(o.key) ?? []).some(busy));
  return [...bosses.values()].flatMap((b) => [b, ...(teams.get(b.key) ?? [])]).map((o) => ({ ...o, quiet: rests(o) }));
}

const worker = (j: RunState["jobs"][number], run: RunState): Orb => ({
  ...ALONE,
  key: j.id,
  name: j.label,
  to: j.label,
  model: j.model,
  big: false,
  state: run.endedAt && (j.status === "working" || j.status === "retrying") ? "stopped" : j.status,
  verdict: j.status === "done" && j.passed ? "passed" : null,
  thread: j.thread ?? (j.step ? run.threads[j.step] : undefined) ?? null,
  doing: j.label,
  said: text(j.plain),
  why: j.why,
  seconds: j.seconds,
});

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
  return ids.map((id) => ({
    ...ALONE,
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
  }));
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

export function headline(run: RunState, down: boolean, waking = false, starting = false, away = false): { title: string; sub: string } {
  if (down && waking) return { title: "Starting", sub: "Connecting to MnM." };
  if (down) return { title: "Offline", sub: away ? "MnM isn't reachable on the other computer." : "Connecting to MnM." };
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
