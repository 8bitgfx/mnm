// What the hidden tests share. Run directly (node tests/evil/help.mjs) it fetches the tests' own packages when they are missing, and runs every test here.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname;
export const ROOT = path.resolve(here, "../..");
export const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n");

/** The same numbers every time (mulberry32). `int(n)` is 0..n-1. */
export function rng(seed) {
  let a = seed;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (n) => Math.floor(next() * n);
  return { int, bool: () => next() < 0.5, pick: (xs) => xs[int(xs.length)], shuffle: (xs) => xs.map((x) => [next(), x]).sort((p, q) => p[0] - q[0]).map(([, x]) => x) };
}

export const BOLD = { idea: "Answer from one lookup table.", whyBetter: "It is forty times faster.", disprove: "A sum outside the table comes out wrong.", cheapTest: "Add two big numbers once." };
/** A Wildcard who writes these files in their own copy and hands them over. */
export const bold = (files, more = {}) => ({ dir }) => {
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
  return { worktree: dir, summary: "The table works.", ...BOLD, ...more };
};
/** The turns of the Wildcard, whatever a later one is called. */
export const turns = (names) => names.filter((n) => /^wildcard\b/i.test(n));
/** `list` without one of each in `gone`. */
export const without = (list, gone) => { const left = [...gone]; return list.filter((x) => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i < 0; }); };

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  for (const [folder, needs] of [["swarm", "effect"], ["swarm/panel", "vite"]]) {
    if (!fs.existsSync(path.join(ROOT, folder, "node_modules", needs))) spawnSync("npm ci --ignore-scripts --no-audit --no-fund --prefer-offline", { cwd: path.join(ROOT, folder), shell: true, stdio: "inherit" });
  }
  const files = fs.readdirSync(here).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => path.join(here, f));
  // A sign of life now and then: whole runs take a while on a busy computer, and silence looks like a hang.
  const beat = setInterval(() => console.log("still testing"), 60000);
  if (!files.length) clearInterval(beat);
  else spawn(process.execPath, ["--test", "--test-reporter=spec", ...files], { cwd: ROOT, stdio: "inherit" }).on("close", (code) => { clearInterval(beat); process.exitCode = code ?? 1; });
}
