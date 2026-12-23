// The hidden tests run once in a gate, by their own command. Does that command surely run all of them, and how does the project's
// own test run leave them out, whatever its runner is?
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";

/** Switches that change what a runner prints or remembers, never which tests it runs. Any other one, and nobody can be sure. */
const PLAIN = {
  pytest: /^(-q+|-v+|-s|-r\w+|-p=no:\w+|--tb=\w+|--color=\w+|--durations=\d+|--no-header|--no-summary|--capture=\w+)$/,
  node: /^(--test-reporter=[\w-]+|--test-concurrency=\d+|--test-timeout=\d+|--no-warnings|--enable-source-maps)$/,
  other: /^(--run|--no-coverage|--coverage=false|--silent|--verbose|--color|--no-color|--reporter=[\w-]+)$/,
};
const RUNNERS = [[/^(?:(?:python3?|py) (?:-B )?-m )?pytest /, "pytest"], [/^node --test /, "node"], [/^(?:npx (?:--no-install |--yes |-y )?)?(?:vitest run|jest) /, "other"]];

const TEST = /(^|[._-])(test|spec)s?[._-][^/]*$/, SAFE = /^[\w@+][\w@+./-]*$/;
/** The command in pieces: { start, places, switches }, or null for a runner nobody here knows or a switch that may pick tests. */
function parts(cmd) {
  const text = `${cmd.trim().replace(/\s+/g, " ").replace(/ -p (?=no:)/g, " -p=").replace(/ (--(?:tb|color|durations|capture)) (?=\w)/g, " $1=")} `, hit = RUNNERS.find(([re]) => re.test(text));
  if (!hit) return null;
  const start = hit[0].exec(text)[0], words = text.slice(start.length).trim().split(" ").filter(Boolean).map((w) => w.replace(/^(["'])(.*)\1$/, "$2")), switches = words.filter((w) => w.startsWith("-"));
  return switches.every((w) => PLAIN[hit[1]].test(w)) ? { runner: hit[1], start, switches, places: words.filter((w) => !w.startsWith("-")).map((w) => w.replace(/^\.\//, "").replace(/\/$/, "")) } : null;
}

/** True when `cmd` surely runs every test in `folder` and nothing else: the folder itself, or in `dir` a pattern or names that leave no test file out. */
export function runsAll(cmd, folder, dir = "") {
  const p = parts(cmd);
  if (!p?.places.length || !p.places.every((x) => x === folder || x.startsWith(`${folder}/`))) return false;
  if (p.runner !== "node" && p.places.includes(folder)) return true; // node takes a folder for a file
  let files = [];
  try { files = fs.readdirSync(path.join(dir, folder), { recursive: true }).map((f) => `${folder}/${String(f).replace(/\\/g, "/")}`).filter((f) => TEST.test(f)); } catch {}
  return files.length > 0 && files.every((f) => p.places.some((x) => f === x || (p.runner !== "pytest" && path.posix.matchesGlob?.(f, x))));
}

/** The same command for only these files, or null. */
export function just(cmd, files) {
  const p = parts(cmd);
  return p && files?.length && files.length <= 40 && files.every((f) => SAFE.test(f)) ? `${p.start}${[...p.switches.map((w) => w.replace("-p=no:", "-p no:")), ...files].join(" ")}` : null;
}

/** Moves the folder back. A program that still looks around there can hold it for a moment. */
async function back(from, to) {
  for (let n = 0; ; n++) try { fs.rmSync(to, { recursive: true, force: true }); return fs.renameSync(from, to); } catch (e) {
    if (n >= 20) throw e;
    await new Promise((r) => setTimeout(r, 100));
  }
}
/** Runs `job` while `folder` is out of the way, and puts it back whatever happens. Null when it can't be moved: something still holds it open. */
export async function without(dir, folder, job) {
  const at = path.join(dir, folder), to = path.join(home(), "aside", crypto.randomUUID());
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(at, to); } catch { return null; }
  try { return await job(); } finally { await back(to, at); }
}
