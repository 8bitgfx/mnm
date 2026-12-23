// Ends the commands of a run that is over, such as its tests when the user presses Stop. T3 Code can't: it cancels the run, and then
// waits for our own code to come back before the run may say that it ended.
import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { t3Home } from "../basics/config.mjs";

const EVERY = 1000;
const current = new AsyncLocalStorage();
const halted = () => new Error("The run was stopped, so its commands end too.");

/** Everything `f` starts belongs to this run, named by T3 Code's id for it. */
export const during = (run, f) => current.run(run, f);

/** Whether T3 Code says the run is over, however it was stopped. False when its data can't be read. */
function over(run) {
  let db;
  try {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite"); // not in every Node 22
    db = new DatabaseSync(path.join(t3Home(), "userdata/statev2.sqlite"), { readOnly: true });
    return Boolean(db.prepare("SELECT ended_at FROM workflow_runs WHERE run_id = ?").get(run)?.ended_at);
  } catch { return false; } finally { db?.close(); }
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
