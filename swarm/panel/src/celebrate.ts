// When a job ends while the panel is open: a short chime, a notification and the sign for the confetti. Once per job.
// When a job asks the user something and they aren't looking: a notification, once per question. The chat isn't told.
import { isNewEnd, newQuestion, outcomeOf, shouldNotify } from "./finish";
import { reduceEvents } from "./reducer";
import { resolveRunId, useInspectorData, useInspectorUi } from "./store";
import { tidy } from "./tidy";
import type { RunSummary, SwarmEvent } from "./types";

/** Jobs this panel saw going on, on this server. Only their end is news. */
const going = new Set<string>();

/** Called with every list of jobs. */
export function seeGoing(runs: ReadonlyArray<RunSummary>) {
  for (const r of runs) if (!r.endedAt) going.add(r.id);
}
/** Another server, another set of jobs. */
export const forgetGoing = () => going.clear();

const canNotify = () => typeof Notification !== "undefined";

/** Asks once, while a job runs and the user taps the panel: then the question makes sense. */
export function askOnce() {
  const ui = useInspectorUi.getState();
  if (ui.askedNotify || !ui.finish.notify || !canNotify() || Notification.permission !== "default") return;
  ui.setAskedNotify();
  void Notification.requestPermission().catch(() => {});
}

/** For the switch in Settings. True when notifications may be shown. */
export async function allowNotify(): Promise<boolean> {
  if (!canNotify()) return false;
  if (Notification.permission === "default") await Notification.requestPermission().catch(() => {});
  return Notification.permission === "granted";
}
export const notifyBlocked = () => canNotify() && Notification.permission === "denied";

let audio: AudioContext | null = null;
/** Two soft bell notes going up, under half a second. Made here: there is no sound file. */
export function chime() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const t = audio.currentTime + 0.02;
    for (const [i, hz] of [1046.5, 1568].entries()) {
      const start = t + i * 0.12, tone = audio.createOscillator(), loud = audio.createGain();
      tone.type = "sine";
      tone.frequency.value = hz;
      loud.gain.setValueAtTime(0, start);
      loud.gain.linearRampToValueAtTime(0.05, start + 0.008);
      loud.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
      tone.connect(loud).connect(audio.destination);
      tone.start(start);
      tone.stop(start + 0.45);
    }
  } catch {
    // No sound here: nothing else depends on it.
  }
}

/** Questions already told about, in this window. */
const told = new Set<string>();

/** Shows a notification that opens this job in the panel when clicked. */
function note(id: string, title: string, body: string, silent: boolean) {
  try {
    const shown = new Notification(title, { body, tag: `mnm ${id}`, silent });
    shown.onclick = () => {
      window.focus();
      const { setOpen, selectRun } = useInspectorUi.getState();
      setOpen(true);
      // The newest isn't pinned, so the next job comes on screen by itself.
      selectRun(useInspectorData.getState().runs[0]?.id === id ? null : id);
      shown.close();
    };
  } catch {
    // Some windows have no notifications.
  }
}

/** Looking at this job right now, in the open panel of a window in front. */
function looking(id: string) {
  const ui = useInspectorUi.getState(), data = useInspectorData.getState();
  const shown = resolveRunId(ui.selectedRun, data.runs, data.starting) === id;
  return shown && ui.open && typeof document !== "undefined" && document.visibilityState === "visible" && document.hasFocus();
}

let n = 0;
/** Called with every streamed event, after the store has it. */
export function onStreamed(id: string, raw: SwarmEvent) {
  const ui = useInspectorUi.getState(), data = useInspectorData.getState();
  const asked = newQuestion(id, raw as { type?: string; state?: string; id?: string }, going, told);
  if (asked) {
    told.add(asked);
    if (shouldNotify(ui.finish.notify, canNotify() && Notification.permission === "granted", looking(id))) {
      const goal = data.runs.find((r) => r.id === id)?.goal ?? "";
      note(id, "MnM has a question for you", String((raw as { title?: unknown }).title ?? goal), false);
    }
    return;
  }
  if (!isNewEnd(id, raw.type, going, ui.celebrated)) return;
  going.delete(id);
  ui.celebrate(id);
  const summary = data.runs.find((r) => r.id === id);
  const end = tidy(raw);
  const run = data.eventsRun === id ? data.run : reduceEvents([{ at: raw.at, type: "start", mode: end && "answer" in end && end.answer ? "plan" : "build", goal: summary?.goal ?? "" } as SwarmEvent, ...(end ? [end] : [])]);
  const { title, text, happy } = outcomeOf(run);
  const shown = resolveRunId(ui.selectedRun, data.runs, data.starting) === id;
  const seen = looking(id);
  const { confetti, sound, notify } = ui.finish;
  if (happy && sound) chime();
  if (happy && confetti && shown && ui.open) {
    const party = { run: id, n: ++n };
    data.setParty(party);
    // Not seen in time, such as with the panel folded: it doesn't come later.
    setTimeout(() => useInspectorData.getState().party === party && useInspectorData.getState().setParty(null), 3000);
  }
  if (shouldNotify(notify, canNotify() && Notification.permission === "granted", seen)) note(id, title, text, happy && sound);
}
