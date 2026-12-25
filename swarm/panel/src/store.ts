import { create } from "zustand";
import { persist } from "zustand/middleware";

import { DEFAULT_BASE } from "./api";
import { reduceEvent, reduceEvents, emptyRun, type RunState } from "./reducer";
import { scopeOf, type Scope } from "./scope";
import { tidy } from "./tidy";
import { leave, type StepId, type Tour } from "./tour";
import type { FirstRun, Keyring, Mod, ModelsResponse, Reports, RunSummary, SwarmConfig, SwarmEvent } from "./types";

export const PANEL_MIN_WIDTH = 340;
export const PANEL_MAX_WIDTH = 560;
export const PANEL_DEFAULT_WIDTH = 390;

/** What happens when a job ends while the panel is open. Panel preferences only: the server never reads them. */
export interface Finish {
  confetti: boolean;
  sound: boolean;
  notify: boolean;
}

// UI state that survives a reload.
interface UiState {
  open: boolean;
  width: number;
  /** null follows the newest run. */
  selectedRun: string | null;
  baseUrl: string;
  /** The computer whose MnM is on screen, in T3 Code's words, and whether that is another one than this. */
  computer: string | null;
  away: boolean;
  /** `run` is put on screen there; without it, a computer that changes shows its newest. */
  setComputer: (computer: string | null, baseUrl: string, away: boolean, run?: string | null) => void;
  /** The other computers the panel has reached through a chat, so their jobs are listed too. */
  computers: ReadonlyArray<string>;
  addComputer: (computer: string) => void;
  dropComputer: (computer: string) => void;
  /** Which jobs the tabs and the history show: every one, the project of the chat on screen, or that chat's own (scope.ts). */
  scope: Scope;
  setScope: (scope: Scope) => void;
  /** Chosen by hand, until the window closes. null follows the project on screen. */
  project: string | null;
  /** What is typed in a box and not sent, by where it belongs. A question or a person can leave the screen while somebody types. */
  drafts: Readonly<Record<string, string>>;
  /** The first-run screen, and the step it is at. */
  tour: Tour;
  tourAt: StepId | null;
  finish: Finish;
  setFinish: (finish: Partial<Finish>) => void;
  /** The mods whose own screen is unfolded on the main screen. */
  screens: ReadonlyArray<string>;
  showScreen: (mod: string, on: boolean) => void;
  /** Jobs whose end was celebrated already, newest last: each gets it once. */
  celebrated: ReadonlyArray<string>;
  celebrate: (id: string) => void;
  /** The panel asked once by itself whether it may send notifications. After that only the switch in Settings asks. */
  askedNotify: boolean;
  setAskedNotify: () => void;
  setDraft: (key: string, text: string) => void;
  setTour: (tour: Tour, at?: StepId | null) => void;
  leaveTour: () => void;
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
      computer: null,
      away: false,
      setComputer: (computer, baseUrl, away, run) =>
        set((s) => ({
          computer,
          baseUrl,
          away,
          ...(s.baseUrl !== baseUrl && { selectedRun: null, project: null }),
          ...(run !== undefined && { selectedRun: run }),
          ...(away && computer && !s.computers.includes(computer) && { computers: [...s.computers, computer] }),
        })),
      computers: [],
      addComputer: (c) => set((s) => (s.computers.includes(c) ? {} : { computers: [...s.computers, c] })),
      dropComputer: (c) => set((s) => ({ computers: s.computers.filter((x) => x !== c) })),
      scope: "everywhere",
      setScope: (scope) => set({ scope }),
      project: null,
      drafts: {},
      tour: "new",
      tourAt: null,
      finish: { confetti: true, sound: true, notify: true },
      setFinish: (finish) => set((s) => ({ finish: { ...s.finish, ...finish } })),
      screens: [],
      showScreen: (mod, on) => set((s) => ({ screens: [...s.screens.filter((x) => x !== mod).slice(-19), ...(on ? [mod] : [])] })),
      celebrated: [],
      celebrate: (id) => set((s) => ({ celebrated: [...s.celebrated.filter((x) => x !== id).slice(-49), id] })),
      askedNotify: false,
      setAskedNotify: () => set({ askedNotify: true }),
      setDraft: (key, text) =>
        set(({ drafts: { [key]: _, ...others } }) => ({ drafts: text ? Object.fromEntries([...Object.entries(others).slice(-19), [key, text]]) : others })),
      setTour: (tour, tourAt = null) => set({ tour, tourAt }),
      leaveTour: () => set((s) => ({ tour: leave(s.tour, s.tourAt) })),
      setProject: (project) => set({ project }),
      setOpen: (open) => set({ open }),
      setWidth: (width) => set({ width: clampWidth(width) }),
      selectRun: (selectedRun) => set({ selectedRun }),
    }),
    {
      name: "mnm.swarm-inspector.v2",
      // Another computer's port is new in every window, so it is found again; until then this one shows.
      // A store saved before these were there keeps every new default.
      // The switch "Only this chat's jobs" (perChat) became the scope.
      merge: (saved, now) => {
        const { perChat: _, ...kept } = (saved ?? {}) as Partial<UiState> & { perChat?: boolean };
        return { ...now, ...kept, scope: scopeOf(saved as { scope?: unknown; perChat?: unknown }), finish: { ...now.finish, ...kept.finish } };
      },
      partialize: ({ open, width, selectedRun, computer, away, computers, scope, drafts, tour, tourAt, finish, screens, celebrated, askedNotify }) => ({
        finish,
        screens,
        celebrated,
        askedNotify,
        open,
        width,
        selectedRun,
        computer: away ? computer : null,
        computers,
        scope,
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
  /** A new panel waits to be put in place, which reloads T3 Code's window (autoshow.ts). */
  waiting: boolean;
  runs: RunSummary[];
  /** The jobs of the other computers, by computer ("" is this one), from a cheap look now and then. */
  lists: Readonly<Record<string, ReadonlyArray<RunSummary>>>;
  setList: (computer: string, runs: ReadonlyArray<RunSummary>) => void;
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
  /** The problems with MnM itself, for their screen and the number beside its name. */
  reports: Reports | null;
  setReports: (r: Reports) => void;
  /** The user's keys, by name, and what asks for one. null while nobody has said, and with an MnM from before them. */
  keyring: Keyring | null;
  setKeyring: (keyring: Keyring | null) => void;
  /** null while nobody has said, and with an MnM from before mods. */
  mods: ReadonlyArray<Mod> | null;
  setMods: (mods: ReadonlyArray<Mod>) => void;
  /** A job that ended just now, in front of the user: the confetti plays once for it, then this is null again. */
  party: { readonly run: string; readonly n: number } | null;
  setParty: (party: DataState["party"]) => void;
  setFirstRun: (f: FirstRun) => void;
  setServer: (s: ServerStatus) => void;
  /** Turns the panel to another server: puts back what it showed of that one before, or nothing. Returns what it showed of this one. */
  swap: (back: Partial<DataState> | undefined) => Partial<DataState>;
  setWaking: (w: boolean) => void;
  setVersion: (version: string | null, news: string | null, waiting?: boolean) => void;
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

const NOTHING = {
  server: "unknown",
  waking: false,
  version: null,
  workflows: null,
  news: null,
  waiting: false,
  runs: [],
  listed: false,
  starting: null,
  events: [],
  eventsRun: null,
  run: emptyRun,
  models: null,
  config: null,
  firstRun: null,
  reports: null,
  keyring: null,
  mods: null,
  party: null,
} satisfies Partial<DataState>;

export const useInspectorData = create<DataState>()((set, get) => ({
  ...NOTHING,
  lists: {},
  setList: (computer, runs) => set((s) => ({ lists: { ...s.lists, [computer]: runs } })),
  swap: (back) => {
    const now = get(), kept = Object.fromEntries(Object.keys(NOTHING).map((k) => [k, now[k as keyof DataState]])) as Partial<DataState>;
    // Whether that server is up, nobody knows yet.
    seen = new Set((back?.events ?? []).map(keyOf));
    set({ ...NOTHING, ...back, party: null, server: "unknown", waking: false });
    return kept;
  },
  setFirstRun: (firstRun) => set({ firstRun }),
  setReports: (reports) => set({ reports }),
  setKeyring: (keyring) => set({ keyring }),
  setMods: (mods) => set({ mods }),
  setParty: (party) => set({ party }),
  setServer: (server) => set(server === "up" ? { server, waking: false } : { server }),
  setWaking: (waking) => set({ waking }),
  setVersion: (version, news, waiting = false) => set({ version, news, waiting }),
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
  if (selected && selected === starting) return null;
  if (selected && runs.some((r) => r.id === selected)) return selected;
  return runs[0]?.id ?? null;
}

export function useActiveRunId(): string | null {
  const selected = useInspectorUi((s) => s.selectedRun);
  const runs = useInspectorData((s) => s.runs);
  return resolveRunId(selected, runs, useInspectorData((s) => s.starting));
}
