// Did a fix hold? Counts for each fix in FIXED (improve.mjs) that names the `key` of a problem code can see (noticed.mjs), in how many later runs it stayed away.
// Which runs had the fix: the installed MnM has no git history, a commit can't be ordered without it, and the time of an install doesn't say what was in it.
// But a run ends with the code it started with (../computer/versions.mjs), and so with that code's own list of fixes. That list is written down when a run
// ends, in ~/.mnm/fixes.jsonl. A run without it counts as "before" when it started before the fix was made, and otherwise not at all.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { runFile, runsDir } from "../run/runs.mjs";
import { all, fixes, set } from "./improve.mjs";
import { could, noticed, ofMnm } from "./noticed.mjs";

const file = () => path.join(home(), "fixes.jsonl"), nameOf = (f) => `${f.key} @ ${f.at}`;
/** So many clean runs in a row are luck less often than this, going by how often the problem came before. And never fewer than LEAST. */
const LUCK = 0.05, LEAST = 3;

/** How many clean runs show that a fix holds: the smallest n with (1 - rate)^n < LUCK. Null when it was never seen before, because then clean runs show nothing. */
export const enough = (rate) => (rate > 0 ? Math.max(LEAST, rate < 1 ? Math.ceil(Math.log(LUCK) / Math.log(1 - rate)) : 0) : null);

/** For `run`, which ends in this very code: writes down the fixes it had, once. */
export function hadFixes(run) {
  if (jsonLines(readText(file())).some((l) => l.run === run)) return;
  fs.appendFileSync(file(), JSON.stringify({ run, fixes: fixes().map(nameOf) }) + "\n");
}

const read = new Map(); // a log that ended doesn't change, and the panel asks often
/** What the log of one run says: { at, could: [keys it could have shown], had: [keys it showed] }, or null. */
function factsOf(run) {
  try {
    const { size, mtimeMs } = fs.statSync(runFile(run)), print = `${size} ${mtimeMs}`, id = runFile(run);
    if (read.get(id)?.print === print) return read.get(id).facts;
    const events = jsonLines(readText(id)), start = events.find((e) => e.type === "start"), had = noticed(events).map((n) => n.key);
    const facts = !start || !events.some((e) => e.type === "end") || ofMnm(start.project) ? null
      : { at: start.at, had, could: fixes().map((f) => f.key).filter((k) => had.includes(k) || could(k, events)) };
    read.set(id, { print, facts });
    return facts;
  } catch { return null; }
}

/** [{ key, at, commit, text, before: { runs, had }, clean, needs, back: [runs], state: "too early" | "held" | "came back", says }], one for each fix. */
export function held() {
  const known = new Map(jsonLines(readText(file())).map((l) => [l.run, l.fixes ?? []]));
  const names = fs.existsSync(runsDir()) ? fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(0, -6)) : [];
  const runs = names.map((run) => ({ run, ...factsOf(run) })).filter((r) => r.could);
  return fixes().map((f) => {
    const able = runs.filter((r) => r.could.includes(f.key)), shows = (r) => r.had.includes(f.key), withFix = (r) => known.get(r.run)?.includes(nameOf(f));
    const before = able.filter((r) => !withFix(r) && Date.parse(r.at) < Date.parse(f.at)), after = able.filter(withFix);
    const had = before.filter(shows).length, back = after.filter(shows).map((r) => r.run), clean = after.length - back.length, needs = enough(before.length ? had / before.length : 0);
    const state = back.length ? "came back" : needs && clean >= needs ? "held" : "too early";
    const says = state === "came back" ? `came back in ${back.length} of ${after.length}, last in run ${back.at(-1)}` : state === "held" ? `held (${clean} clean, ${needs} were enough)`
      : needs ? `too early (${clean} of ${needs} clean)` : `too early (${clean} clean, but it was never seen before the fix either, so that shows nothing)`;
    return { ...f, before: { runs: before.length, had }, clean, needs, back, state, says };
  });
}

/** `run` had the fixes and shows these problems all the same: they are open again, with the run and the fix that didn't hold. What the user turned down stays away. */
export function reopen(run, keys) {
  for (const f of fixes()) {
    const i = keys.includes(f.key) && all().find((x) => x.key === f.key);
    if (!i || i.back?.run === run) continue;
    const over = ["sent", "known"].includes(i.state) || (i.state === "dropped" && i.tried); // `tried`: a team found nothing to fix, not the user
    set(i.id, { back: { run, at: f.at, commit: f.commit }, ...(over && { state: "new", url: null, tried: null }) });
  }
}
