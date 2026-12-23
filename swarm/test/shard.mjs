// Runs the tests, or one part of them so that several computers can share them: node test/shard.mjs 2/5. CI does that; `npm test` is part 1 of 1. Or only these files: node test/shard.mjs test/a.test.mjs test/b.test.mjs
// A long file is run in pieces, some tests each, because otherwise everybody waits for the longest one. Every test is in exactly one
// piece, and a piece that ran another number of tests than it should counts as failed.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ensureEffect } from "./helpers.mjs";

/** Seconds of the slow files, measured on GitHub's Windows. Only for the balance: what isn't here counts as quick. */
const TOOK = {
  swarm: 152, "swarm-build": 188, "swarm-fast": 71, "swarm-plan": 185, "swarm-keep": 111, "swarm-review": 160, click: 130, privacy: 77, improve: 98, "swarm-score": 66, persist: 53, library: 33, "swarm-again": 66, "swarm-share": 33,
  "swarm-decide": 72, "swarm-library": 29, "show-tell": 86, cards: 24, share: 29, topics: 29, explain: 40, rules: 20, local: 35, gates: 30, repo: 12, autoshow: 18, setup: 8, launch: 5, smooth: 45, wildcard: 147,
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
export function pieces(files) {
  return Object.entries(files).flatMap(([file, text]) => {
    const key = file.replace(".test.mjs", ""), time = TOOK[key] ?? 2, all = WHOLE.has(key) ? null : names(text), n = Math.min(Math.ceil(time / PIECE), all?.length ?? 1);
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

/** How many pieces run at once: MNM_TEST_JOBS, or most of the cores. They run below normal priority, so the computer stays usable. */
export const jobs = (env = process.env, cores = os.availableParallelism()) => Math.max(1, Math.floor(Number(env.MNM_TEST_JOBS)) || Math.max(2, Math.floor(cores * 0.8)));

const here = import.meta.dirname;
export const read = () => Object.fromEntries(fs.readdirSync(here).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => [f, fs.readFileSync(path.join(here, f), "utf8")]));

/** The pieces that failed last time, so that fixing them doesn't mean waiting for all the others: node test/shard.mjs --failed */
const LAST = path.join(here, "../node_modules/.cache/mnm-failed-tests.json");

/** No piece takes this long. One that hangs once kept a whole suite, and whoever waited for it, busy for a quarter of an hour. */
const LIMIT = 4 * 60000;

const run = (p) => new Promise((done) => {
  const only = (p.only ?? []).map((n) => `--test-name-pattern=^${n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`), t = Date.now();
  const c = spawn(process.execPath, ["--test", "--test-reporter=spec", ...only, path.join(here, p.file)], { cwd: path.dirname(here), stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, MNM_PRESENCE: process.env.MNM_PRESENCE ?? "here", MNM_CHECKS: process.env.MNM_CHECKS ?? "64", MNM_HEADROOM: process.env.MNM_HEADROOM ?? "0", MNM_SLOT_COOLDOWN: process.env.MNM_SLOT_COOLDOWN ?? "0" } }); // tests set their own limit on checks at once
  let out = "";
  for (const s of [c.stdout, c.stderr]) s.setEncoding("utf8").on("data", (b) => { out += b; });
  // With all it started: a browser or a server left behind would hold up the next pieces too.
  const stop = setTimeout(() => {
    out += `\nStopped: still not done after ${LIMIT / 60000} minutes.\n`;
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(c.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); else c.kill("SIGKILL");
  }, LIMIT);
  c.on("close", (code) => {
    clearTimeout(stop);
    const n = Number(/^ℹ tests (\d+)$/m.exec(out)?.[1] ?? 0), ok = code === 0 && n > 0 && (!p.only || n === p.only.length);
    console.log(`${ok ? "ok " : "BAD"} ${((Date.now() - t) / 1000).toFixed(0).padStart(3)}s ${p.file}, ${n} tests${!ok && p.only && n !== p.only.length ? ` instead of ${p.only.length}` : ""}${ok ? "" : `\n${out}`}`);
    done({ ok, n, p });
  });
});

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await ensureEffect();
  const some = process.argv.slice(2).filter((a) => a.endsWith(".test.mjs")).map((f) => path.basename(f)), every = read(), t = Date.now();
  const files = some.length ? Object.fromEntries(some.map((f) => { if (!every[f]) throw new Error(`No test file ${f}`); return [f, every[f]]; })) : every;
  const again = process.argv.includes("--failed"), last = again && fs.existsSync(LAST) ? JSON.parse(fs.readFileSync(LAST, "utf8")) : [];
  // A test that was renamed since is found again by running its whole file.
  const failed = last.filter((p) => every[p.file]).map((p) => (p.only?.every((x) => names(every[p.file])?.includes(x)) ? p : { file: p.file, time: p.time }));
  const [i, n] = (some.length || again ? "1/1" : process.argv[2] ?? "1/1").split("/").map(Number);
  if (!(i >= 1 && i <= n)) throw new Error("node test/shard.mjs <part>/<parts>, such as 2/5");
  // Below normal, as the checks of a run are, so that the tests don't starve their own checks and the computer stays smooth.
  // What it starts inherits that.
  try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  const todo = again ? failed : split(pieces(files), n)[i - 1], done = [], next = async () => { for (let p; (p = todo.shift());) done.push(await run(p)); };
  await Promise.all(Array.from({ length: jobs() }, next));
  const bad = done.filter((d) => !d.ok).length;
  fs.mkdirSync(path.dirname(LAST), { recursive: true });
  fs.writeFileSync(LAST, JSON.stringify(done.filter((d) => !d.ok).map((d) => d.p)));
  console.log(`${done.reduce((a, d) => a + d.n, 0)} tests in ${Math.round((Date.now() - t) / 1000)} s, ${bad ? `${bad} of ${done.length} pieces FAILED` : "all passed"}`);
  process.exitCode = bad ? 1 : 0;
}
