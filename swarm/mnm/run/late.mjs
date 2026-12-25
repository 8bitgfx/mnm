// Results of a test that come in after its helper had to stop. The script writes them to a file of the run as it goes, and code looks there before the last word and after the end.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readText } from "../basics/files.mjs";
import { slug } from "./plan.mjs";

/** Where a run keeps the scripts and results that its answer stands on. */
export const proofDir = (run) => path.join(home(), "proofs", run);
const folder = (run) => path.join(proofDir(run), "late");
const DONE = /^DONE\b.*$/m, MOST = 1200;

/** The file a helper's slow script writes to. The folder is there already, so that no script has to make it. */
export function lateFile(run, name) {
  fs.mkdirSync(folder(run), { recursive: true });
  return path.join(folder(run), `${slug(name)}.txt`);
}

/** What such a file says by now: { text, done }, or null when nothing came. `done`: the script got to its end, and says over how many cases. */
export function landed(file) {
  const text = readText(file).trim();
  return text ? { text: text.length > MOST ? `${text.slice(0, 300)}\n...\n${text.slice(300 - MOST)}` : text, done: DONE.test(text) } : null;
}

/** What came in after the run was over: [{ file, text, done }]. */
export function afterEnd(run, at) {
  let names = [];
  try { names = fs.readdirSync(folder(run)); } catch { return []; }
  return names.map((n) => path.join(folder(run), n)).filter((f) => fs.statSync(f).mtimeMs > Date.parse(at)).flatMap((file) => { const x = landed(file); return x ? [{ file, ...x }] : []; });
}

/** Tests whose helper is gone without a result, as points for the Lead, each with its `file`. `open`: [{ ask, file, told }]; whoever passes one on sets `told`, so that it is said once. */
export const latePoints = (open) => open.filter((t) => !t.told).flatMap((t) => {
  const x = landed(t.file);
  return !x?.done ? [] : [{ file: t.file, from: "Helper", stance: "refine", about: "a test that came in late", text: `${t.ask}\nIts helper had to stop, but the script went on and wrote this. Nobody has judged it yet: look at how many cases it covers.\n${x.text}` }];
});
/** The rest at the very end, in one line each, so that whoever reads the outcome knows where to look. */
export const stillOut = (open) => open.filter((t) => !t.told).map((t) => { const x = landed(t.file); return `A test didn't finish in time: ${t.ask.split("\n")[0].slice(0, 200)}${x ? ` So far: ${x.text.split("\n").at(-1).slice(0, 200)}` : ""} Whatever still comes lands in ${t.file}`; });
