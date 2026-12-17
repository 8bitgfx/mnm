// Which computer's MnM the panel shows: the one the chat on screen runs on. With T3 Connect that can be another one than this.
import { DEFAULT_BASE } from "./api";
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

/** Keeps the panel with the computer of the chat on screen. T3 Code doesn't say when its page changes, so this looks. */
export function followComputer(every = 1000): () => void {
  const ports = bridge();
  if (!ports?.forwardPort) return () => {};
  let settled: string | null = null;
  let asking = false;
  let failed = 0;
  let rest = 0;
  // What each computer showed, so that going back to it shows it at once.
  const shown = new Map<string, ReturnType<ReturnType<typeof useInspectorData.getState>["swap"]>>();
  const look = async () => {
    const computer = computerIn(location.hash) ?? useInspectorUi.getState().computer;
    if (!computer || computer === settled || asking || Date.now() < rest) return;
    asking = true;
    const place = await placeOf(ports as Ports, computer);
    asking = false;
    // It can still be connecting.
    failed = place ? 0 : failed + 1;
    rest = place ? 0 : Date.now() + Math.min(30000, 1000 * 2 ** failed);
    if (!place) return;
    settled = computer;
    const before = useInspectorUi.getState().baseUrl;
    if (before !== place.base) shown.set(before, useInspectorData.getState().swap(shown.get(place.base)));
    useInspectorUi.getState().setComputer(computer, place.base, place.away);
  };
  void look();
  const timer = setInterval(() => void look(), every);
  return () => clearInterval(timer);
}
