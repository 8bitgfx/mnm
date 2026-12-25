// Keeps the data store in step with the server: runs list, selected run, stream.
import { api } from "./api";
import { forgetGoing, onStreamed, seeGoing } from "./celebrate";
import { tidyMods } from "./modlist";
import { resolveRunId, useInspectorData, useInspectorUi } from "./store";
import type { Keyring, SwarmEvent } from "./types";

const MAX_DELAY = 15000;

function data() {
  return useInspectorData.getState();
}
function base() {
  return useInspectorUi.getState().baseUrl;
}

const onScreen = () => resolveRunId(useInspectorUi.getState().selectedRun, data().runs, data().starting);

export async function refreshRuns(): Promise<void> {
  const from = base();
  const runs = await api.runs(from);
  if (base() !== from) return;
  seeGoing(runs);
  data().setRuns(runs);
  const { starting } = data();
  if (!starting || !runs.some((r) => r.id === starting)) return;
  data().setStarting(null);
  if (useInspectorUi.getState().selectedRun === starting) useInspectorUi.getState().selectRun(null);
}

export async function loadActiveRun(): Promise<void> {
  const id = onScreen();
  if (!id) {
    data().loadRun("", []);
    return;
  }
  const from = base();
  const res = await api.run(from, id);
  // The user may have switched run, or computer, while this was loading.
  if (base() === from && onScreen() === id) data().loadRun(id, res.events);
}

/** Puts another run on screen. null is the newest. */
export function showRun(id: string | null): void {
  useInspectorUi.getState().selectRun(id);
  void loadActiveRun().catch(() => {});
}

/** Puts a job on screen that was just started. It takes seconds until it writes anything, and they shouldn't look like nothing happened. */
export async function showStarted({ run }: { run: string }): Promise<void> {
  data().setStarting(run);
  showRun(run);
  // It may wait for a place in T3 Code, so don't keep the screen for it forever.
  setTimeout(() => {
    if (data().starting !== run) return;
    data().setStarting(null);
    if (useInspectorUi.getState().selectedRun === run) showRun(null);
    data().setVersion(data().version, "Your job hasn't begun yet. It shows up here when it does.");
  }, 60000);
  await refreshRuns().then(loadActiveRun).catch(() => {});
}

export async function refreshModels(): Promise<void> {
  const from = base();
  const [models, config] = await Promise.all([api.models(from), api.config(from)]);
  if (base() !== from) return;
  data().setModels(models);
  data().setConfig(config);
}

/** What is still to set up. A server from before this says nothing, and then nothing shows by itself. */
export async function refreshFirstRun(): Promise<void> {
  const from = base();
  const first = await api.firstRun(from);
  if (base() === from) data().setFirstRun(first);
}

/** The problems with MnM itself. */
export async function refreshReports(): Promise<void> {
  const from = base();
  const reports = await api.reports(from);
  if (base() === from) data().setReports(reports);
}

let keysAt = 0;
/** The user's keys. An answer from before a change is old, so it is left. */
export async function refreshKeys(): Promise<void> {
  const from = base(), at = keysAt;
  const keyring = await api.keys(from);
  if (base() === from && at === keysAt) data().setKeyring(keyring);
}

/** Saves or removes one, and shows what there is after it. */
export async function changeKeys<T extends Keyring>(ask: (base: string) => Promise<T>): Promise<T> {
  const from = base();
  keysAt += 1;
  const answer = await ask(from);
  keysAt += 1;
  if (base() === from) data().setKeyring({ keys: answer.keys, asks: answer.asks });
  return answer;
}

let modsAt = 0;
/** The mods. What was asked before a change and comes in after it is old, so it is left. */
export async function refreshMods(): Promise<void> {
  const from = base(), at = modsAt;
  const mods = tidyMods(await api.mods(from));
  if (base() === from && at === modsAt) data().setMods(mods);
}

/** Changes a mod, and shows the list that comes back. */
export async function changeMods<T extends { mods: unknown }>(ask: (base: string) => Promise<T>): Promise<T> {
  const from = base();
  modsAt += 1;
  const answer = await ask(from);
  modsAt += 1;
  if (base() === from) data().setMods(tidyMods(answer));
  return answer;
}

/** Starts the stream. Returns a stop function. */
export function startLive(): () => void {
  let source: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let delay = 1000;
  let stopped = false;
  let runsTimer: ReturnType<typeof setTimeout> | null = null;
  let healthTimer: ReturnType<typeof setTimeout> | null = null;
  forgetGoing();

  const scheduleRunsRefresh = () => {
    if (runsTimer) return;
    runsTimer = setTimeout(() => {
      runsTimer = null;
      void refreshRuns()
        .then(loadActiveRun)
        .catch(() => {});
    }, 300);
  };

  // While Workflows is off it keeps looking, so the panel goes on by itself once the user has switched it on.
  const hear = async () => {
    if (healthTimer) clearTimeout(healthTimer);
    healthTimer = null;
    const h = await api.health(base()).catch(() => null);
    if (stopped || !h) return;
    data().setVersion(h.version ?? null, h.news ?? null, h.waiting === true);
    data().setWorkflows(h.workflows ?? null);
    void refreshMods().catch(() => {});
    void refreshKeys().catch(() => {});
    if (h.workflows === false) healthTimer = setTimeout(() => void hear(), 2000);
  };
  // An update can finish while the connection stays open.
  const newsTimer = setInterval(() => void hear(), 60000);

  const connect = () => {
    if (stopped) return;
    const url = `${base()}/api/stream`;
    const es = new EventSource(url);
    source = es;
    es.onopen = () => {
      delay = 1000;
      data().setServer("up");
      void hear();
      // Anything could have happened while we were away.
      void refreshRuns()
        .then(loadActiveRun)
        .catch(() => {});
    };
    es.onmessage = (msg) => {
      let payload: unknown;
      try {
        payload = JSON.parse(msg.data);
      } catch {
        return;
      }
      if (!payload || typeof payload !== "object") return;
      const { run, event } = payload as { run?: unknown; event?: unknown };
      if ("keys" in payload) void refreshKeys().catch(() => {});
      if ("mods" in payload) void refreshMods().catch(() => {});
      if (typeof run !== "string" || !event) return;
      const known = data().runs.some((r) => r.id === run);
      const shown = data().push(run, event as SwarmEvent);
      onStreamed(run, event as SwarmEvent);
      // A new run or a status change shows up in the picker.
      const type = (event as { type?: unknown }).type;
      if (!known || type === "start" || type === "phase" || type === "question" || type === "end") scheduleRunsRefresh();
      if (!shown && !known) scheduleRunsRefresh();
    };
    es.onerror = () => {
      es.close();
      if (source === es) source = null;
      // A short break, such as an update, isn't worth a word: only when the next try fails too.
      if (data().server !== "up" || delay > 1000) data().setServer("down");
      if (stopped) return;
      timer = setTimeout(connect, delay);
      delay = Math.min(MAX_DELAY, delay * 2);
    };
  };

  connect();
  return () => {
    stopped = true;
    clearInterval(newsTimer);
    if (timer) clearTimeout(timer);
    if (runsTimer) clearTimeout(runsTimer);
    if (healthTimer) clearTimeout(healthTimer);
    source?.close();
  };
}
