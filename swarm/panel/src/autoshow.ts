// Puts a new panel that an update left waiting in place by itself, but only while nobody types: that reloads T3 Code's window.
// A reload, not a restart: T3's server, its chats and drafts, and MnM's jobs go on, and the panel's own state is kept (store.ts).
import { useEffect } from "react";

import { api } from "./api";
import { useInspectorData, useInspectorUi } from "./store";

/** No key, click or scroll in the window for this long, and nobody is in the middle of a word or a drag. */
export const QUIET_MS = 2 * 60000;
/** When the window isn't in front, a short pause is enough: the user is somewhere else. */
export const AWAY_MS = 15000;
/** After a show that didn't take, it tries again this much later. */
export const AGAIN_MS = 5 * 60000;

export interface Activity {
  now: number;
  lastInput: number;
  focused: boolean;
  composing: boolean;
  pressed: boolean;
}

/** Can T3 Code's window reload now without taking anything from the user? */
export function idle({ now, lastInput, focused, composing, pressed }: Activity, quiet = QUIET_MS): boolean {
  if (composing || pressed) return false;
  const still = now - lastInput;
  return still >= quiet || (!focused && still >= Math.min(AWAY_MS, quiet));
}

/** Only T3 Code's own window: a reload there is what shows the new panel. A browser tab on the server must never cause one. */
export const insideT3 = () => location.protocol === "t3code:" || "desktopBridge" in window;

/** Calls `then` once, the first moment the window is idle. Returns a stop. */
export function whenIdle(then: () => void, quiet = QUIET_MS): () => void {
  let lastInput = Date.now(), composing = false, pressed = false;
  const touch = () => { lastInput = Date.now(); };
  const on: Record<string, () => void> = {
    keydown: touch, input: touch, wheel: touch, pointermove: touch,
    pointerdown: () => { pressed = true; touch(); },
    pointerup: () => { pressed = false; touch(); },
    pointercancel: () => { pressed = false; },
    compositionstart: () => { composing = true; touch(); },
    compositionend: () => { composing = false; touch(); },
  };
  for (const [name, f] of Object.entries(on)) window.addEventListener(name, f, { capture: true, passive: true });
  const look = () => {
    const focused = !document.hidden && document.hasFocus();
    if (!idle({ now: Date.now(), lastInput, focused, composing, pressed }, quiet)) return;
    stop();
    then();
  };
  const timer = setInterval(look, Math.min(5000, Math.max(250, quiet / 4)));
  function stop() {
    clearInterval(timer);
    for (const [name, f] of Object.entries(on)) window.removeEventListener(name, f, { capture: true });
  }
  return stop;
}

/** While a new panel waits, asks the server to put it in place at the first pause. Call it once, at the top (useLive). */
export function useAutoShow() {
  const waiting = useInspectorData((s) => s.waiting);
  const base = useInspectorUi((s) => s.baseUrl);
  // Another computer's new panel is for that computer's T3 Code.
  const away = useInspectorUi((s) => s.away);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- watches the user's input only while a new panel waits
  useEffect(() => {
    if (!waiting || away || !insideT3()) return;
    // A test can make the pause shorter.
    const quiet = Number((window as { mnmQuietMs?: number }).mnmQuietMs) || QUIET_MS;
    let again: ReturnType<typeof setTimeout> | undefined, stop = () => {};
    const watch = () => {
      stop = whenIdle(() => {
        // T3 Code reloads the window when the new panel is in; if it is still here later, the next pause tries again.
        void api.showUpdate(base).catch(() => {});
        again = setTimeout(watch, AGAIN_MS);
      }, quiet);
    };
    watch();
    return () => { stop(); clearTimeout(again); };
  }, [waiting, away, base]);
}
