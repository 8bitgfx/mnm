// Ends the commands of a run that is over, such as its tests when the user presses Stop. T3 Code can't: it cancels the run, and then
// waits for our own code to come back before the run may say that it ended.
import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { t3Home } from "../basics/config.mjs";

const EVERY = 1000;
/** How long to give `onEnd` to write the full end event before MnM closes a run from T3 Code's own record. */
export const SETTLE = 30000;
const current = new AsyncLocalStorage();
const halted = () => new Error("The run was stopped, so its commands end too.");

/** Everything `f` starts belongs to this run, named by T3 Code's id for it. */
export const during = (run, f) => current.run(run, f);

/** What T3 Code wrote when a run ended: { status, detail, endedAt }, or null while it still runs or can't be read. */
export function ended(run) {
  if (!run) return null;
  let db;
  const warn = process.emitWarning;
  try {
    process.emitWarning = () => {};
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite"); // not in every Node 22
    db = new DatabaseSync(path.join(t3Home(), "userdata/statev2.sqlite"), { readOnly: true });
    let row;
    try { row = db.prepare("SELECT status, detail, ended_at FROM workflow_runs WHERE run_id = ?").get(run); }
    catch { row = db.prepare("SELECT status, ended_at FROM workflow_runs WHERE run_id = ?").get(run); }
    return row?.ended_at ? { status: row.status ?? "", detail: row.detail ?? "", endedAt: row.ended_at } : null;
  } catch { return null; } finally { process.emitWarning = warn; db?.close(); }
}

/** Whether T3 Code says the run is over, however it was stopped. False when its data can't be read. */
const over = (run) => Boolean(ended(run));

/** An `end` event built from T3 Code's record, for a run whose own `onEnd` never wrote one. */
export function closedEnd(info) {
  const outcome = info.status || "cancelled", summary = info.detail || outcome, ok = outcome === "completed";
  return {
    at: info.endedAt, type: "end", branch: "", ok, outcome, summary,
    size: "", checks: [], unfinished: [], droppedTests: [], openFindings: [], notes: [], unproven: [],
    plain: ok ? "Finished." : `Stopped before it was finished. ${summary}`,
  };
}

/** If `events` has no `end` event yet, but T3 Code ended the run at least `settle` ms ago, returns a synthetic `end` event; else null. */
export function missingEnd(events, now = Date.now(), settle = SETTLE) {
  if (events.some((e) => e.type === "end")) return null;
  const info = ended(events.find((e) => e.type === "start")?.runId);
  if (!info) return null;
  const at = Date.parse(info.endedAt);
  return Number.isFinite(at) && now - at < settle ? null : closedEnd(info);
}

/** Throws when the run this code belongs to is over, so that nothing new is started for it. */
export function goingOn() {
  const run = current.getStore();
  if (run && over(run)) throw halted();
}

/** Calls `stop` with the reason once the run is over. Returns what ends the watch. Does nothing outside a run. */
export function whenOver(stop) {
  const run = current.getStore();
  if (!run) return () => {};
  const timer = setInterval(() => { if (over(run)) { clearInterval(timer); stop(halted()); } }, EVERY);
  timer.unref();
  return () => clearInterval(timer);
}
