// `kit each`: one command over many cases (files, seeds, names), side by side as far as this computer has room, so that nobody waits for them one after the other.
import fs from "node:fs";
import { capCommand, runnerWorkers } from "../checks/cap.mjs";
import { door } from "../checks/split.mjs";
import { sh } from "../basics/shell.mjs";

const MOST = 2000; // cases in one call
const SHOWN = 5; // failures shown in full. The rest is in the log

/** `{}` or CASE stands for the case. PowerShell drops an unquoted {}. */
const HOLE = /\{\}|\bCASE\b/g;

/** The lines of a `--list` file. */
export const listed = (file = "") => fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);

/** Cases as they are typed: words, a range like 1..20 and files that fit '*.json'. Each once. */
export function casesOf(given, dir) {
  const cases = given.flatMap((w) => {
    const range = /^(\d+)\.\.(\d+)$/.exec(w);
    if (range) return Array.from({ length: Math.max(0, Math.min(MOST + 1, range[2] - range[1] + 1)) }, (_, i) => String(Number(range[1]) + i));
    if (!/[*?]/.test(w)) return [w];
    const found = fs.globSync(w, { cwd: dir }).map((f) => f.replace(/\\/g, "/")).sort();
    if (!found.length) throw new Error(`No file fits ${w}.`);
    return found;
  });
  if (cases.length > MOST) throw new Error(`${cases.length} cases are more than ${MOST}.`);
  return [...new Set(cases)];
}

/** The words before `--` as { jobs, cores, alone, stop, minutes, cases }, and the command after it. */
export function parse(words, dir = process.cwd()) {
  const at = words.indexOf("--"), command = at < 0 ? [] : words.slice(at + 1), o = { jobs: 0, cores: 1, alone: false, stop: 0, minutes: 30 }, given = [];
  const NUMBERS = { "--jobs": "jobs", "--cores": "cores", "--stop-after": "stop", "--for": "minutes" };
  for (let i = 0; i < Math.max(at, 0); i++) {
    const w = words[i], key = Object.hasOwn(NUMBERS, w) ? NUMBERS[w] : null;
    if (w === "--alone") o.alone = true;
    else if (w === "--list") given.push(...listed(words[++i]));
    else if (key) { o[key] = Number(words[++i]); if (!(o[key] > 0)) throw new Error(`${w} needs a number.`); }
    else if (w.startsWith("--")) throw new Error(`kit each doesn't know ${w}.`);
    else given.push(w);
  }
  const cases = casesOf(given, dir);
  if (!command.length || !cases.length) throw new Error('Say which cases and what to run: kit each 1..20 -- python bench.py --seed CASE');
  return { ...o, cases, command };
}

/** The command for one case, as words. Without a place for it the case comes last. */
export const forCase = (command, c) => (command.some((w) => w.search(HOLE) >= 0) ? command.map((w) => w.replace(HOLE, () => c)) : [...command, c]);

/** The last line that says something. */
export const last = (out) => (out.trimEnd().split("\n").findLast((l) => l.trim()) ?? "").trim().slice(0, 160);

/** What keeps number libraries to that many cores, unless the user has set it. */
export const threads = (cores) => Object.fromEntries(["OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"].filter((k) => !process.env[k]).map((k) => [k, String(cores)]));

/**
 * Runs them all. `line(words)`: the words as one shell command. `say` hears one line for each case as soon as it is done, `keep(text)` stores the full output and returns its id.
 * Returns { ok, text }: what failed, then the count. Cases that had no turn before the time was up are named: no result is no pass.
 */
export async function each({ cases, command, jobs, cores, alone, stop, minutes }, { dir = process.cwd(), line, say, keep, squeeze, workers = runnerWorkers }) {
  const till = Date.now() + minutes * 60000, todo = [...cases], bad = [], cut = [], all = [], began = Date.now();
  const share = () => (alone ? 1 : Math.max(1, Math.min(jobs || Infinity, Math.floor(workers() / cores)))), gate = door({ share, apart: 50 });
  const own = alone ? {} : threads(cores);
  const over = () => !todo.length || Date.now() >= till || (stop && bad.length >= stop);
  await Promise.all(Array.from({ length: Math.min(cases.length, alone ? 1 : jobs || 64) }, async () => {
    while (!over()) {
      await gate.enter();
      if (over()) { gate.leave(); break; }
      const c = todo.shift(), { cmd, env } = capCommand(line(forCase(command, c)), dir, { workers: cores }), t0 = Date.now();
      const r = await sh(cmd, dir, { timeout: Math.max(1, till - t0), env: { ...env, ...own } }).finally(gate.leave), s = ((Date.now() - t0) / 1000).toFixed(1);
      all.push(`##### ${c}: exit ${r.code}, ${s}s\n${r.out.trimEnd()}`);
      if (r.late) cut.push(c); else if (!r.ok) bad.push({ c, r });
      say(`${r.late ? "CUT   " : r.ok ? "ok    " : "FAILED"} ${s}s ${c}: ${last(r.out)}`);
    }
  }));
  const id = keep(all.join("\n\n")), missing = [...cut, ...todo], ok = !bad.length && !missing.length;
  const shown = bad.slice(0, SHOWN).map(({ c, r }) => `--- ${c} (exit ${r.code})\n${squeeze(r.out, 1200).trim()}`);
  const why = Date.now() >= till ? `the ${minutes} minutes were up` : `stopped after ${bad.length} failures`;
  return { ok, text: [...shown, ...(missing.length ? [`NO RESULT, ${why}: ${missing.slice(0, 40).join(" ")}${missing.length > 40 ? ` and ${missing.length - 40} more` : ""}`] : []),
    `${cases.length - bad.length - missing.length} of ${cases.length} ok, ${bad.length} failed, in ${((Date.now() - began) / 1000).toFixed(1)}s\n[exit ${ok ? 0 : 1}; each output: kit log ${id} <case>]`].join("\n") };
}
