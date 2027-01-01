// Looks after runs from outside: sets one going again that T3 Code paused and gave up on, and has pulse.mjs look at who gets nowhere. The panel's server runs this.
// It never starts anything new, and leaves alone whatever the user stopped. What to do is decided in persist.mjs.
import fs from "node:fs";
import { jsonLines, readText } from "../basics/files.mjs";
import { missingEnd } from "../computer/halt.mjs";
import { all as improvements } from "../improve/improve.mjs";
import { leftovers } from "../kit/state.mjs";
import { clock, decideRun, resetAfter, sayOver, sayWaiting } from "../run/persist.mjs";
import { runName } from "../run/plan.mjs";
import { beat } from "../run/pulse.mjs";
import { note, runFile, runsDir } from "../run/runs.mjs";
import { t3Async } from "../basics/t3.mjs";
import { stuck } from "./wake.mjs";

/** How long a run has to stand still before the agent that started it is told. */
export const STILL = 15 * 60000;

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

/** One look at every paused run, and closes any run T3 Code already ended without an `end` event in its log. */
export async function look(t3 = t3Async, now = Date.now()) {
  for (const id of unfinished()) {
    const events = jsonLines(readText(runFile(id))), end = missingEnd(events, now);
    if (!end) continue;
    const project = events.find((e) => e.type === "start")?.project;
    if (project) await leftovers(project, { run: id, me: true, keep: [project] }).catch(() => {});
    if (!jsonLines(readText(runFile(id))).some((e) => e.type === "end")) note(id, end);
  }
  const mine = new Set(unfinished());
  // An older version may have started work on MnM itself that nobody asked for.
  if (mine.size) for (const item of improvements()) if (item.fix?.run && !item.fix.asked) mine.delete(item.fix.run);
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
    if (d.act === "give up") {
      // One stall lasts from the last time it went on. The panel shows it at once; the agent's chat hears of it only when it
      // still stands still a while later, so a run that the user stops or sets going meanwhile costs it no message.
      const stall = events.filter((e) => e.type === "resumed").length, since = events.slice(events.findLastIndex((e) => e.type === "resumed") + 1);
      const gave = since.find((e) => e.type === "wait" && e.state === "gave up");
      if (!gave) note(id, { at: new Date(now).toISOString(), type: "wait", state: "gave up", plain: d.plain });
      else if (now - Date.parse(gave.at) >= STILL) await stuck(events.find((e) => e.type === "start").wake, id, gave.plain, t3, stall);
    }
  }
}

/** Looks every minute. One look at a time, and one that fails is simply followed by the next. */
export function watchRuns(t3 = t3Async, every = 60000, pulse = beat) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await look(t3).catch(() => {}); await pulse({ t3 }); } catch {} finally { busy = false; }
  }, every);
  timer.unref();
  return () => clearInterval(timer);
}
