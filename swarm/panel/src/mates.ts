// Everybody who worked on a run, in groups by what they do, and what each of them used. From the whole run, not from the stage, which leaves people out. Pure.
import { ALONE, speakers, type Orb } from "./cast";
import type { Job, RunState } from "./reducer";
import type { AgentSpend, Spend, SwarmEvent } from "./types";

export interface Mate extends Orb {
  /** At work since then. Null when they aren't. */
  readonly since: string | null;
}
export interface Group {
  readonly key: string;
  readonly title: string;
  readonly mates: ReadonlyArray<Mate>;
}

/** What one AI used. `usd` is null when nobody lists a price. With `missing` turns it was more. */
export interface Used {
  readonly tokens: number;
  readonly usd: number | null;
  readonly missing: number;
  readonly context: AgentSpend["context"];
}

const NOBODY: Omit<Mate, "key" | "name" | "doing"> = { to: null, model: null, state: "done", verdict: null, thread: null, big: true, said: null, why: null, seconds: null, since: null, ...ALONE };
const CHORES: Record<string, string> = { Explainer: "Says in plain words how it ended", Dispatcher: "Sizes up the job", Librarian: "Sums up long files and sorts what was found out", Helper: "Did small jobs the log has no name for" };
const isManager = (who: string) => /\smanager$/i.test(who);

/** How long each of them thought, all turns together, and since when they do now. */
function times(events: ReadonlyArray<SwarmEvent>) {
  const seconds = new Map<string, number>(), since = new Map<string, string>();
  for (const e of events) {
    if (e.type === "thinking" && !since.has(e.who)) since.set(e.who, e.at);
    if (e.type !== "said") continue;
    const took = (Date.parse(e.at) - Date.parse(since.get(e.who) ?? "")) / 1000;
    if (took > 0) seconds.set(e.who, (seconds.get(e.who) ?? 0) + took);
    since.delete(e.who);
  }
  return { seconds, since };
}

function worker(j: Job, run: RunState): Mate {
  // Who was still at it when the run ended never finished.
  const state = run.endedAt && (j.status === "working" || j.status === "retrying") ? "stopped" : j.status;
  return {
    ...NOBODY,
    key: j.id,
    name: j.label,
    to: j.label,
    model: j.model,
    big: false,
    state,
    verdict: state === "done" && j.passed ? "passed" : null,
    thread: j.thread ?? (j.step ? run.threads[j.step] : undefined) ?? null,
    doing: j.label,
    said: j.plain,
    why: j.why,
    seconds: j.seconds,
    since: state === "working" || state === "retrying" ? j.firstAt : null,
  };
}

/** Everybody once, in the order they came. `spend` adds those the log never mentions. */
export function mates(run: RunState, events: ReadonlyArray<SwarmEvent> = [], spend?: Spend | null): Mate[] {
  const { seconds, since } = times(events);
  const people = new Map<string, Mate>();
  for (const s of speakers(run)) {
    const busy = s.state === "working";
    people.set(s.key, { ...NOBODY, ...s, doing: CHORES[s.key] ?? s.doing, seconds: seconds.get(s.key) ?? null, since: busy ? (since.get(s.key) ?? null) : null });
  }
  for (const e of events) {
    // The end of a run clears who was still thinking. They were there all the same.
    if (e.type === "thinking" && run.endedAt && !people.has(e.who)) {
      people.set(e.who, { ...NOBODY, key: e.who, name: e.who, to: e.who, model: e.model ?? null, state: "stopped", thread: e.thread ?? (e.step ? run.threads[e.step] : undefined) ?? null, doing: CHORES[e.who] ?? "Was cut off before they were done" });
    }
    if (e.type === "simple") {
      const { model } = e as { model?: unknown };
      people.set("Explainer", { ...NOBODY, key: "Explainer", name: "Explainer", model: typeof model === "string" ? model : (people.get("Explainer")?.model ?? null), state: e.failed ? "failed" : "done", doing: CHORES.Explainer! });
    }
  }
  const all = [...people.values(), ...run.jobs.map((j) => worker(j, run))];
  const known = new Set(all.map(who));
  for (const a of spend?.agents ?? []) {
    if (known.has(a.who)) continue;
    known.add(a.who);
    all.push({ ...NOBODY, key: a.who, name: a.who, model: a.model, doing: CHORES[a.who] ?? "Helped out" });
  }
  return all;
}

/** The name the spend data knows them by: a job goes by its label. */
const who = (m: Orb) => m.to ?? m.key;

/**
 * What each of them used, by key. Counts go by name and model. Somebody whose work another model took over has two, which are
 * added up. Two jobs with the same name on the same model are one count, and then nobody knows whose it is: they get none.
 */
export function usedBy(spend: Spend | null | undefined, all: ReadonlyArray<Orb>): Map<string, Used> {
  const out = new Map<string, Used>();
  for (const a of spend?.agents ?? []) {
    const named = all.filter((m) => who(m) === a.who), fit = named.length > 1 ? named.filter((m) => m.model === a.model) : named;
    if (fit.length !== 1) continue;
    const m = fit[0]!, old = out.get(m.key);
    out.set(m.key, {
      tokens: (old?.tokens ?? 0) + a.tokens,
      usd: a.usd === null || old?.usd === null ? null : (old?.usd ?? 0) + a.usd,
      missing: (old?.missing ?? 0) + a.missing,
      // Of two models, the one that is there now.
      context: a.model === m.model ? (a.context ?? old?.context ?? null) : (old?.context ?? a.context),
    });
  }
  return out;
}

const COUNCIL: ReadonlyArray<readonly [key: string, title: string, who: RegExp]> = [
  ["decide", "Decides", /^Lead$/],
  ["ask", "Asks and checks", /^(Questioner|Checker|Aristotle|Referee|Reviewer|Judge)\b/],
  ["look", "Looks up", /^(Helper|Scout)$/],
  ["try", "Tries things out", /^(Wildcard|(Helper|Attempt) \d)/],
  ["test", "Tests", /\btest(er| writer)$/i],
  ["lead", "Leads a part", /\smanager$/i],
  ["chore", "Chores", /./],
];

/** Everybody is in exactly one group, and no group is empty. A part of the work is a group: who builds it, and in old runs its manager first. */
export function teamOf(run: RunState, all: ReadonlyArray<Mate>): Group[] {
  const groups = new Map<string, { key: string; title: string; mates: Mate[] }>(COUNCIL.map(([key, title]) => [key, { key, title, mates: [] }]));
  const part = (id: string, title: string) => groups.get(`part ${id}`) ?? groups.set(`part ${id}`, { key: `part ${id}`, title, mates: [] }).get(`part ${id}`)!;
  for (const l of run.lanes) part(l.id, l.title || l.id);
  const lanes = new Map(run.jobs.map((j) => [j.id, j.lane]));
  const rest: Mate[] = [];
  for (const m of all) {
    const lane = m.big ? undefined : lanes.get(m.key);
    if (lane === undefined) {
      const name = m.key.replace(/\smanager$/i, "").toLowerCase();
      const led = isManager(m.key) ? run.lanes.find((l) => l.title?.toLowerCase() === name || l.id.toLowerCase() === name) : undefined;
      if (led) part(led.id, "").mates.unshift({ ...m, name: "Manager" });
      else groups.get(COUNCIL.find(([, , of]) => of.test(m.key))![0])!.mates.push(m);
    } else if (/^Attempt \d/.test(m.name)) groups.get("try")!.mates.push(m);
    else if (lane === "council") rest.push(m);
    else part(lane, lane).mates.push(m);
  }
  // Work on the whole comes after the parts. Old logs have no parts, so there it is all of the work.
  if (rest.length) groups.set("whole", { key: "whole", title: run.lanes.length ? "Joins and repairs" : "Builds", mates: rest });
  // Alone, somebody fits beside the others, and the name says what this one does.
  const ask = groups.get("ask")!, one = groups.get("try")!;
  if (ask.mates.length === 1) ask.title = ask.mates[0]!.key === "Questioner" ? "Asks" : "Checks";
  if (one.mates.length === 1) one.title = "Tries out";
  return [...groups.values()].filter((g) => g.mates.length);
}

/** Whether a group makes the thing: a part, or the work on the whole. The others think, look and check. */
export const builds = (g: Group) => g.key === "whole" || g.key.startsWith("part ");

/** How many of `columns` places each group gets, so that small ones share a row and no row has a hole: the last one in it takes what is left. */
export function widths(groups: ReadonlyArray<Group>, columns: number): { group: Group; wide: number }[] {
  const rows: { left: number; cards: { group: Group; wide: number }[] }[] = [];
  for (const group of groups) {
    // Wide enough for its own name.
    const wide = Math.min(columns, Math.max(group.mates.length, group.title.length > 10 ? 2 : 1));
    const row = rows.find((r) => r.left >= wide) ?? rows[rows.push({ left: columns, cards: [] }) - 1]!;
    row.cards.push({ group, wide });
    row.left -= wide;
  }
  return rows.flatMap(({ left, cards }) => cards.map((c, i) => (i === cards.length - 1 ? { ...c, wide: c.wide + left } : c)));
}

const WEIGHT: Record<Mate["state"], number> = { working: 0, retrying: 0, failed: 1, stopped: 1, done: 2, part: 3, ghost: 3, waiting: 3 };
/** The `n` to show of a big group, in their own order: the first one, who leads it, then who is at work or failed. */
export function upFront(all: ReadonlyArray<Mate>, n: number): Mate[] {
  if (all.length <= n) return [...all];
  const keep = new Set(all.map((m, i) => ({ m, w: i ? WEIGHT[m.state] : -1 })).sort((a, b) => a.w - b.w).slice(0, n).map((x) => x.m));
  return all.filter((m) => keep.has(m));
}
