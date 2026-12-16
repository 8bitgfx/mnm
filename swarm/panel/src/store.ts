import { create } from "zustand";
import { persist } from "zustand/middleware";

import { DEFAULT_BASE } from "./api";
import { reduceEvent, reduceEvents, emptyRun, type RunState } from "./reducer";
import { tidy } from "./tidy";
import { leave, type StepId, type Tour } from "./tour";
import type { FirstRun, ModelsResponse, RunOptions, RunSummary, SwarmConfig, SwarmEvent } from "./types";

/** Picked instead of a run: an empty box for another job. */
export const NEW_JOB = "new";
/** Jobs T3 runs side by side; more wait in line. The same number as `concurrency` in mnm-swarm.ts. */
export const AT_ONCE = 4;

export const PANEL_MIN_WIDTH = 340;
export const PANEL_MAX_WIDTH = 560;
export const PANEL_DEFAULT_WIDTH = 390;

// UI state that survives a reload.
interface UiState {
  open: boolean;
  width: number;
  /** null follows the newest run, NEW_JOB shows none. */
  selectedRun: string | null;
  baseUrl: string;
  /** Chosen by hand. null follows the project on screen. */
  project: string | null;
  /** For the next job. Empty means the usual settings. */
  options: RunOptions;
  /** What is typed in the box, and not sent. */
  goal: string;
  /** The same for the other boxes, by where it belongs. A question or a person can leave the screen while somebody types. */
  drafts: Readonly<Record<string, string>>;
  /** The first-run screen, and the step it is at. */
  tour: Tour;
  tourAt: StepId | null;
  setGoal: (goal: string) => void;
  setDraft: (key: string, text: string) => void;
  setTour: (tour: Tour, at?: StepId | null) => void;
  leaveTour: () => void;
  setOptions: (options: RunOptions) => void;
  setProject: (path: string | null) => void;
  setOpen: (open: boolean) => void;
  setWidth: (width: number) => void;
  selectRun: (id: string | null) => void;
}

export const clampWidth = (w: number) =>
  Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, Math.round(w)));

export const useInspectorUi = create<UiState>()(
  persist(
    (set) => ({
      open: true,
      width: PANEL_DEFAULT_WIDTH,
      selectedRun: null,
      baseUrl: DEFAULT_BASE,
      project: null,
      options: {},
      goal: "",
      drafts: {},
      tour: "new",
      tourAt: null,
      setGoal: (goal) => set({ goal }),
      setDraft: (key, text) =>
        set(({ drafts: { [key]: _, ...others } }) => ({ drafts: text ? Object.fromEntries([...Object.entries(others).slice(-19), [key, text]]) : others })),
      setTour: (tour, tourAt = null) => set({ tour, tourAt }),
      leaveTour: () => set((s) => ({ tour: leave(s.tour, s.tourAt) })),
      setOptions: (options) => set({ options }),
      setProject: (project) => set({ project }),
      setOpen: (open) => set({ open }),
      setWidth: (width) => set({ width: clampWidth(width) }),
      selectRun: (selectedRun) => set({ selectedRun }),
    }),
    {
      name: "mnm.swarm-inspector.v2",
      partialize: ({ open, width, selectedRun, baseUrl, project, options, goal, drafts, tour, tourAt }) => ({
        open,
        width,
        selectedRun: selectedRun === NEW_JOB ? null : selectedRun,
        baseUrl,
        project,
        options,
        goal,
        drafts,
        tour,
        tourAt,
      }),
    },
  ),
);

/** Like useState, for text that must not get lost. `key` says which box it is. */
export function useDraft(key: string): [string, (text: string) => void] {
  const text = useInspectorUi((s) => s.drafts[key] ?? "");
  const setDraft = useInspectorUi((s) => s.setDraft);
  return [text, (t) => setDraft(key, t)];
}

export type ServerStatus = "unknown" | "up" | "down";

interface DataState {
  server: ServerStatus;
  /** The server was asked to start and has not answered yet. */
  waking: boolean;
  version: string | null;
  /** False when Workflows is off in T3 Code, so nothing can start. null when nobody knows. */
  workflows: boolean | null;
  /** What there is to say about updates, if anything. */
  news: string | null;
  runs: RunSummary[];
  /** The list of runs has come in once, so an empty one means that there are none. */
  listed: boolean;
  /** A job that was just started and has not written its first line. */
  starting: string | null;
  /** Events of the run on screen, in order. */
  events: SwarmEvent[];
  eventsRun: string | null;
  run: RunState;
  models: ModelsResponse | null;
  config: SwarmConfig | null;
  firstRun: FirstRun | null;
  setFirstRun: (f: FirstRun) => void;
  setServer: (s: ServerStatus) => void;
  setWaking: (w: boolean) => void;
  setVersion: (version: string | null, news: string | null) => void;
  setWorkflows: (on: boolean | null) => void;
  setRuns: (runs: RunSummary[]) => void;
  setStarting: (id: string | null) => void;
  /** Replace the events of a run (initial load and reconnect). */
  loadRun: (id: string, events: SwarmEvent[]) => void;
  /** Add one streamed event. Returns false when the run on screen is another run. */
  push: (runId: string, event: SwarmEvent) => boolean;
  setModels: (m: ModelsResponse | null) => void;
  setConfig: (c: SwarmConfig | null) => void;
}

const keyOf = (e: SwarmEvent) => JSON.stringify(e);
// Streamed and fetched events can overlap right after a reconnect.
let seen = new Set<string>();

export const useInspectorData = create<DataState>()((set, get) => ({
  server: "unknown",
  waking: false,
  version: null,
  workflows: null,
  news: null,
  runs: [],
  listed: false,
  starting: null,
  events: [],
  eventsRun: null,
  run: emptyRun,
  models: null,
  config: null,
  firstRun: null,
  setFirstRun: (firstRun) => set({ firstRun }),
  setServer: (server) => set(server === "up" ? { server, waking: false } : { server }),
  setWaking: (waking) => set({ waking }),
  setVersion: (version, news) => set({ version, news }),
  setWorkflows: (workflows) => set({ workflows }),
  setRuns: (runs) => set({ runs, listed: true }),
  setStarting: (starting) => set({ starting }),
  loadRun: (id, raw) => {
    const events = raw.map(tidy).filter((e) => e !== null);
    seen = new Set(events.map(keyOf));
    // What was streamed while this was on its way isn't in it.
    if (get().eventsRun === id) events.push(...get().events.filter((e) => !seen.has(keyOf(e))));
    for (const e of events) seen.add(keyOf(e));
    set({ eventsRun: id, events, run: reduceEvents(events) });
  },
  push: (runId, raw) => {
    const event = tidy(raw);
    if (!event || get().eventsRun !== runId) return false;
    const key = keyOf(event);
    if (seen.has(key)) return true;
    seen.add(key);
    set((s) => ({ events: [...s.events, event], run: reduceEvent(s.run, event) }));
    return true;
  },
  setModels: (models) => set({ models }),
  setConfig: (config) => set({ config }),
}));

/** The run the panel shows: the chosen one, else the newest. None for a new job, and for one that is only starting. */
export function resolveRunId(selected: string | null, runs: ReadonlyArray<RunSummary>, starting: string | null = null) {
  if (selected === NEW_JOB || (selected && selected === starting)) return null;
  if (selected && runs.some((r) => r.id === selected)) return selected;
  return runs[0]?.id ?? null;
}

export function useActiveRunId(): string | null {
  const selected = useInspectorUi((s) => s.selectedRun);
  const runs = useInspectorData((s) => s.runs);
  return resolveRunId(selected, runs, useInspectorData((s) => s.starting));
}
