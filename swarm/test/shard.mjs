// Runs the tests, or one part of them so that several computers can share them: node test/shard.mjs 2/5. CI does that; `npm test` is part 1 of 1.
// A long file is run in pieces, some tests each, because otherwise everybody waits for the longest one. Every test is in exactly one
// piece, and a piece that ran another number of tests than it should counts as failed.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ensureEffect } from "./helpers.mjs";

/** Seconds of the slow files, measured on GitHub's Windows. Only for the balance: what isn't here counts as quick. */
const TOOK = {
  swarm: 121, "swarm-build": 110, "swarm-fast": 45, "swarm-plan": 95, "swarm-keep": 93, "swarm-review": 80, click: 130, privacy: 57, improve: 51, "swarm-score": 47, persist: 39, library: 33, "swarm-again": 33, "swarm-share": 33,
  "swarm-decide": 32, "swarm-library": 29, "show-tell": 60, cards: 90, share: 25, topics: 20, explain: 20, rules: 20, local: 19, gates: 18, repo: 12, autoshow: 18, setup: 8, launch: 5, smooth: 45,
};
const PIECE = 25; // seconds a piece may take before it is worth a cut. Each has to start Node again
/** These have one server or browser for all their tests. */
const WHOLE = new Set(["server", "live"]);

/** The names of a file's tests, or null when they can't all be read from it. click.test.mjs names its tests with click(). */
export function names(text) {
  const all = text.match(/^(?:test|click)\(/gm)?.length ?? 0, read = [...text.matchAll(/^(?:test|click)\(("(?:[^"\\\n]|\\.)*")/gm)].map((m) => JSON.parse(m[1]));
  return read.length === all && new Set(read).size === all ? read : null;
}

/** [{ file, only?, time }] for all of `files` (name -> text), where `only` are the tests of that piece. */
export function pieces(files, parallel = true) {
  return Object.entries(files).flatMap(([file, text]) => {
    const key = file.replace(".test.mjs", ""), time = TOOK[key] ?? 2, all = !parallel || WHOLE.has(key) ? null : names(text), n = Math.min(Math.ceil(time / PIECE), all?.length ?? 1);
    if (n < 2) return [{ file, time }];
    return Array.from({ length: n }, (_, i) => ({ file, only: all.filter((_, k) => k % n === i), time: time / n }));
  });
}

/** In `n` groups: the slowest first, each to the group with the least to do. */
export function split(all, n) {
  const groups = Array.from({ length: n }, () => ({ left: 0, has: [] }));
  for (const p of [...all].sort((a, b) => b.time - a.time)) {
    const g = groups.reduce((a, b) => (b.left < a.left ? b : a));
    g.has.push(p);
    g.left += p.time;
  }
  return groups.map((g) => g.has);
}

// Git worktrees compete for the same disk regardless of core count. CI opts into parallel workers.
export function jobs(env = process.env) {
  const count = Math.floor(Number(env.MNM_TEST_JOBS));
  return Number.isSafeInteger(count) && count > 0 ? count : 1;
}

const here = import.meta.dirname;
export const read = () => Object.fromEntries(fs.readdirSync(here).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => [f, fs.readFileSync(path.join(here, f), "utf8")]));

const run = (p) => new Promise((done) => {
  const only = (p.only ?? []).map((n) => `--test-name-pattern=^${n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`), t = Date.now();
  const c = spawn(process.execPath, ["--test", "--test-reporter=spec", ...only, path.join(here, p.file)], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, MNM_CHECKS: process.env.MNM_CHECKS ?? "64", MNM_HEADROOM: process.env.MNM_HEADROOM ?? "0", MNM_SLOT_COOLDOWN: process.env.MNM_SLOT_COOLDOWN ?? "0" } }); // tests set their own limit on checks at once
  let out = "";
  for (const s of [c.stdout, c.stderr]) s.setEncoding("utf8").on("data", (b) => { out += b; });
  c.on("close", (code) => {
    const n = Number(/^ℹ tests (\d+)$/m.exec(out)?.[1] ?? 0), ok = code === 0 && n > 0 && (!p.only || n === p.only.length);
    console.log(`${ok ? "ok " : "BAD"} ${((Date.now() - t) / 1000).toFixed(0).padStart(3)}s ${p.file}, ${n} tests${!ok && p.only && n !== p.only.length ? ` instead of ${p.only.length}` : ""}${ok ? "" : `\n${out}`}`);
    done({ ok, n });
  });
});

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await ensureEffect();
  const [i, n] = (process.argv[2] ?? "1/1").split("/").map(Number), t = Date.now();
  if (!(i >= 1 && i <= n)) throw new Error("node test/shard.mjs <part>/<parts>, such as 2/5");
  // Below normal, as the checks of a run are, so that the tests don't starve their own checks and the computer stays smooth.
  // What it starts inherits that.
  try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  const workers = jobs();
  // All shards must partition the same pieces even when their worker counts differ.
  const todo = split(pieces(read(), n > 1 || workers > 1), n)[i - 1], done = [], next = async () => { for (let p; (p = todo.shift());) done.push(await run(p)); };
  await Promise.all(Array.from({ length: Math.min(workers, todo.length) }, next));
  const bad = done.filter((d) => !d.ok).length;
  console.log(`${done.reduce((a, d) => a + d.n, 0)} tests in ${Math.round((Date.now() - t) / 1000)} s, ${bad ? `${bad} of ${done.length} pieces FAILED` : "all passed"}`);
  process.exitCode = bad ? 1 : 0;
}
