// Looks after runs from outside: sets one going again that T3 Code paused and gave up on. The panel's server runs this.
// It never starts anything new, and leaves alone whatever the user stopped. What to do is decided in persist.mjs.
import fs from "node:fs";
import { jsonLines, readText } from "./files.mjs";
import { clock, decideRun, resetAfter, sayOver, sayWaiting } from "./persist.mjs";
import { runName } from "./plan.mjs";
import { note, runFile, runsDir } from "./runs.mjs";
import { t3Async } from "./t3.mjs";
import { stuck } from "./wake.mjs";

/** Runs that have a log and no end yet: those are worth asking T3 about. */
const unfinished = () => {
  try {
    return fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(0, -6))
      .filter((id) => !jsonLines(readText(runFile(id))).some((e) => e.type === "end"));
  } catch { return []; }
};

/** Sets a paused run going again and says so. `why` is for the panel. */
export async function resume(id, runId, t3 = t3Async, plain = "Going on where it stopped.") {
  await t3(["workflow", "resume", runId]);
  sayOver(id);
  note(id, { type: "resumed", plain });
}

/** One look at every paused run. */
export async function look(t3 = t3Async, now = Date.now()) {
  const mine = new Set(unfinished());
  if (!mine.size) return;
  const listed = JSON.parse(await t3(["workflow", "list", "--json", "--status", "paused", "--limit", "50"]));
  for (const row of listed) {
    const id = row.workflow === "mnm-swarm" && runName(row.runId);
    if (!id || !mine.has(id)) continue;
    const events = jsonLines(readText(runFile(id)));
    if (events.find((e) => e.type === "start")?.runId !== row.runId) continue;
    const d = decideRun({ row, events, reset: resetAfter(now) }, now);
    if (d.act === "wait") sayWaiting(id, { until: d.until, why: "paused", plain: d.plain });
    if (d.act === "resume") await resume(id, row.runId, t3).catch(() => note(id, { type: "resumed", plain: `T3 Code couldn't set it going at ${clock(now, now)}. Trying again later.` }));
    if (d.act === "give up" && events.findLast((e) => e.type === "wait")?.plain !== d.plain) {
      note(id, { type: "wait", state: "gave up", plain: d.plain });
      await stuck(events.find((e) => e.type === "start").wake, id, d.plain, t3);
    }
  }
}

/** Looks every minute. One look at a time, and one that fails is simply followed by the next. */
export function watchRuns(t3 = t3Async, every = 60000) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await look(t3); } catch {} finally { busy = false; }
  }, every);
  timer.unref();
  return () => clearInterval(timer);
}
