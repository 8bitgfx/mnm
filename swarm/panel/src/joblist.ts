// Every job the panel knows, from every computer it has reached: which ones are tabs, and the history by day.
import { useHost } from "./host";
import { inScope, useThread } from "./scope";
import { useActiveRunId, useInspectorData, useInspectorUi } from "./store";
import type { RunSummary } from "./types";

/** This computer, in the lists of jobs. Another one goes by its name in T3 Code. */
export const HERE = "";

export interface Job extends RunSummary {
  /** The computer it runs on. */
  readonly where: string;
}

/** The computer whose MnM is on screen, as the lists name it. */
export const placeOf = (computer: string | null, away: boolean) => (away && computer ? computer : HERE);

/**
 * The jobs on screen first, those of the other computers after, newest first.
 * With `keep` (only the chat's project or the chat's own jobs, scope.ts): just the computer on screen, and the jobs it keeps.
 */
export function allJobs(here: string, runs: ReadonlyArray<RunSummary>, lists: Readonly<Record<string, ReadonlyArray<RunSummary>>>, keep?: (job: RunSummary) => boolean): Job[] {
  const mine = runs.map((r) => ({ ...r, where: here }));
  if (keep) return mine.filter(keep);
  const others = Object.entries(lists).flatMap(([where, list]) => (where === here ? [] : list.map((r) => ({ ...r, where }))));
  return [...mine, ...others].sort((a, b) => String(b.startedAt ?? "").localeCompare(String(a.startedAt ?? "")));
}

export const same = (a: Job, id: string | null, where: string) => a.id === id && a.where === where;

/** Few tabs: what runs, what is on screen, and what ended while the panel was open. The rest is in the history. */
export function tabsOf(jobs: ReadonlyArray<Job>, shown: string | null, where: string, openedAt: number): Job[] {
  return jobs.filter((j) => !j.endedAt || same(j, shown, where) || Date.parse(j.endedAt) > openedAt).slice(0, 8);
}

/** Every word somewhere in the goal or the folder. */
export function find(jobs: ReadonlyArray<Job>, words: string): Job[] {
  const want = words.toLowerCase().split(/\s+/).filter(Boolean);
  return jobs.filter((j) => {
    const text = `${j.goal ?? ""} ${j.project ?? ""}`.toLowerCase();
    return want.every((w) => text.includes(w));
  });
}

/** "Today", "Yesterday", else the day, in the order they come. */
export function byDay(jobs: ReadonlyArray<Job>, now = Date.now()): { day: string; jobs: Job[] }[] {
  const days: { day: string; jobs: Job[] }[] = [];
  const today = new Date(now).toDateString(), yesterday = new Date(now - 864e5).toDateString();
  for (const j of jobs) {
    const d = new Date(j.startedAt ?? NaN);
    const day = Number.isNaN(d.getTime())
      ? "Earlier"
      : d.toDateString() === today
        ? "Today"
        : d.toDateString() === yesterday
          ? "Yesterday"
          : d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", ...(now - d.getTime() > 300 * 864e5 && { year: "numeric" }) });
    const last = days.at(-1);
    if (last?.day === day) last.jobs.push(j);
    else days.push({ day, jobs: [j] });
  }
  return days;
}

/** Every job the panel can show now, and which one is on screen, where. */
export function useJobs() {
  const runs = useInspectorData((s) => s.runs);
  const lists = useInspectorData((s) => s.lists);
  const where = useInspectorUi((s) => placeOf(s.computer, s.away));
  const scope = useInspectorUi((s) => s.scope);
  const { current } = useHost();
  const thread = useThread();
  const shown = useActiveRunId();
  return { jobs: allJobs(where, runs, lists, scope === "everywhere" ? undefined : (r) => inScope(scope, r, current, thread)), shown, where };
}
