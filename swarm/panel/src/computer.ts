// Which computer's MnM the panel shows, and the jobs of the others. With T3 Connect a chat can run on another computer than this.
import { api, DEFAULT_BASE } from "./api";
import { HERE, placeOf as keyOf, type Job } from "./joblist";
import { showRun } from "./live";
import { useInspectorData, useInspectorUi } from "./store";

/** The parts of T3 Code's window we need. It carries a port of the other computer to this one, the same way as for its own preview. */
export interface Ports {
  readonly forwardPort: (computer: string, port: number) => Promise<{ readonly localPort: number }>;
}

const PORT = Number(new URL(DEFAULT_BASE).port);
/** Pages of T3 Code that aren't a chat, so the first part of their address isn't a computer. */
const PAGES = new Set(["settings", "draft", "projects", "linked", "pair", "connect"]);

/** T3 Code's address for a chat is #/<computer>/<chat>. null on every other page. */
export function computerIn(hash: string): string | null {
  const [, id] = /^#\/(?:threads\/)?([^/?#]+)\/[^/?#]+/.exec(hash) ?? [];
  return id && !PAGES.has(id) ? decodeURIComponent(id) : null;
}

/** Where that computer's MnM answers on this one. `away` is false when they are the same. null when nobody can tell yet. */
export async function placeOf(ports: Ports, computer: string): Promise<{ base: string; away: boolean } | null> {
  try {
    const { localPort } = await ports.forwardPort(computer, PORT);
    return { base: `http://127.0.0.1:${localPort}`, away: true };
  } catch (e) {
    return String(e).includes("SameMachine") ? { base: DEFAULT_BASE, away: false } : null;
  }
}

const bridge = () => (window as unknown as { desktopBridge?: { preview?: Partial<Ports> } }).desktopBridge?.preview;
const ui = () => useInspectorUi.getState();
const data = () => useInspectorData.getState();
const here = () => keyOf(ui().computer, ui().away);
/** The panel goes with the chat on screen: it shows only that chat's project or that chat's jobs. */
const follows = () => ui().scope !== "everywhere";

/** Where this computer's MnM answers: the page's own server outside T3 Code. */
let home = DEFAULT_BASE;
/** Where each other computer answered last, in this window. */
const bases = new Map<string, string>();
/** What each computer showed, so that going back to it shows it at once. */
const shown = new Map<string, ReturnType<ReturnType<typeof useInspectorData.getState>["swap"]>>();

async function baseOf(where: string, fresh = false): Promise<string | null> {
  if (where === HERE) return home;
  const ports = bridge();
  if (!ports?.forwardPort) return null;
  if (!fresh && bases.has(where)) return bases.get(where)!;
  const place = await placeOf(ports as Ports, where);
  if (!place) return null;
  if (!place.away) {
    // It turned out to be this one.
    ui().dropComputer(where);
    return null;
  }
  bases.set(where, place.base);
  return place.base;
}

/** Turns the panel to that computer, with `run` on screen (null: its newest). False when it can't be reached now. */
export async function goTo(where: string, run: string | null = null): Promise<boolean> {
  if (where === here()) {
    showRun(run);
    return true;
  }
  const base = await baseOf(where, true);
  if (!base) return false;
  const left = here(), list = data().runs;
  shown.set(left, data().swap(shown.get(where)));
  data().setList(left, list);
  // Its list is known already, so the job can be found before the stream is there.
  const known = data().lists[where];
  if (known) data().setRuns([...known]);
  ui().setComputer(where === HERE ? null : where, base, where !== HERE, run);
  return true;
}

/** Puts a job on screen, from whichever computer it runs on. */
export function showJob(job: Pick<Job, "id" | "where">, newest = false): void {
  void goTo(job.where, newest ? null : job.id);
}

/** A cheap look at the jobs of every computer that isn't on screen. Not while the panel shows only the chat's project. */
export async function lookAround(): Promise<void> {
  if (!bridge()?.forwardPort || follows()) return;
  await Promise.all(
    [HERE, ...ui().computers].filter((w) => w !== here()).map(async (where) => {
      const base = await baseOf(where);
      if (!base) return;
      const runs = await api.runs(base).catch(() => null);
      if (runs) data().setList(where, runs);
      // The port can be gone; it is asked for again next time.
      else bases.delete(where);
    }),
  );
}

/**
 * Learns the computers of the chats the user opens, and keeps a list of their jobs. T3 Code doesn't say when its page changes, so this looks.
 * The panel stays where it is, unless the user wants only the chat's project: then it goes with the chat, to its computer.
 */
export function keepComputers(every = 1000, lists = 20000): () => void {
  const ports = bridge();
  if (!ports?.forwardPort) return () => {};
  if (!ui().away) home = ui().baseUrl;
  const met = new Set<string>();
  // The other computer that was on screen when the window closed comes back, if it can be reached soon.
  let restore = ui().away ? null : ui().computer;
  let settled: string | null = null;
  let asking = false;
  let failed = 0;
  let rest = 0;
  const look = async () => {
    if (asking || Date.now() < rest) return;
    const computer = restore ?? computerIn(location.hash);
    if (!computer) return;
    if (computer !== restore && (follows() ? computer === settled : met.has(computer))) return;
    asking = true;
    const place = await placeOf(ports as Ports, computer);
    asking = false;
    // It can still be connecting.
    failed = place ? 0 : failed + 1;
    rest = place ? 0 : Date.now() + Math.min(30000, 1000 * 2 ** failed);
    if (!place) {
      if (computer === restore && failed >= 3) restore = null;
      return;
    }
    met.add(computer);
    if (place.away) {
      bases.set(computer, place.base);
      ui().addComputer(computer);
    }
    if (computer === restore) {
      restore = null;
      if (place.away && !ui().away && ui().computer === computer) await goTo(computer, ui().selectedRun);
      return;
    }
    if (!follows()) {
      void lookAround();
      return;
    }
    settled = computer;
    if ((place.away ? computer : HERE) !== here()) await goTo(place.away ? computer : HERE);
  };
  // Switching back to every job forgets which chat it followed.
  const off = useInspectorUi.subscribe((s, before) => {
    if ((s.scope === "everywhere") === (before.scope === "everywhere")) return;
    settled = null;
    if (s.scope === "everywhere") void lookAround();
  });
  void look();
  const timer = setInterval(() => void look(), every);
  const listTimer = setInterval(() => void lookAround(), lists);
  return () => {
    off();
    clearInterval(timer);
    clearInterval(listTimer);
  };
}
