// Runs the tests, or one part of them so that several computers can share them: node test/shard.mjs 2/5. CI does that; `npm test` is part 1 of 1. Or only these files: node test/shard.mjs test/a.test.mjs test/b.test.mjs
// A long file is run in pieces, some tests each, because otherwise everybody waits for the longest one. Every test is in exactly one
// piece, and a piece that ran another number of tests than it should counts as failed.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ensureEffect } from "./helpers.mjs";
import { graph, markOf } from "./reach.mjs";
import { inTurn } from "../mnm/slots.mjs";

/** Seconds of the slow files, for a computer that hasn't run them yet: MEASURED. Only for the balance: what isn't here counts as quick. */
const TOOK = {};
const PIECE = 12; // seconds a piece may take before it is worth a cut. Each has to start Node again
/** These have one server or browser for all their tests. */
const WHOLE = new Set(["server", "live"]);

/** The names of a file's tests, or null when they can't all be read from it. click.test.mjs names its tests with click(). */
export function names(text) {
  const all = text.match(/^(?:test|click)\(/gm)?.length ?? 0, read = [...text.matchAll(/^(?:test|click)\(("(?:[^"\\\n]|\\.)*")/gm)].map((m) => JSON.parse(m[1]));
  return read.length === all && new Set(read).size === all ? read : null;
}

/** [{ file, only?, time }] for all of `files` (name -> text), where `only` are the tests of that piece. `took` has the seconds of files, and of tests as "file name", from last time. */
export function pieces(files, took = {}) {
  return Object.entries(files).flatMap(([file, text]) => {
    const key = file.replace(".test.mjs", ""), all = WHOLE.has(key) ? null : names(text), each = (n) => took[`${file} ${n}`];
    const sum = all?.every((n) => each(n) !== undefined) ? all.reduce((a, n) => a + each(n), 0) : undefined, time = sum ?? took[file] ?? TOOK[key] ?? 1;
    const n = Math.min(Math.ceil(time / PIECE), all?.length ?? 1);
    if (n < 2) return [{ file, time }];
    return split(all.map((name) => ({ name, time: each(name) ?? time / all.length })), n).map((has) => ({ file, only: has.map((x) => x.name), time: has.reduce((a, x) => a + x.time, 0) }));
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

/** How many pieces run at once, for all copies of this repo on the computer together: MNM_TEST_JOBS, or half the cores. */
export const jobs = (env = process.env, cores = os.availableParallelism()) => Math.max(1, Math.floor(Number(env.MNM_TEST_JOBS)) || Math.max(2, Math.floor(cores / 2)));

const here = import.meta.dirname, swarm = path.dirname(here), root = path.dirname(swarm);
export const read = () => Object.fromEntries(fs.readdirSync(here).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => [f, fs.readFileSync(path.join(here, f), "utf8")]));

/** What this copy remembers: the pieces that failed last time, and how long each test took. */
const LAST = path.join(swarm, "node_modules/.cache/mnm-failed-tests.json"), TIMES = path.join(swarm, "node_modules/.cache/mnm-test-times.json");
/** What all copies of this repo share: the marks (reach.mjs) of the test files that passed, and whose turn it is. */
const SHARED = path.join(os.tmpdir(), "mnm-tests"), PASSED = path.join(SHARED, "passed.json");
const json = (f, or) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return or; } };
const save = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.${process.pid}`, JSON.stringify(v)); fs.renameSync(`${f}.${process.pid}`, f); };

const git = (...a) => { const r = spawnSync("git", a, { cwd: root, encoding: "utf8", windowsHide: true, maxBuffer: 1 << 26 }); return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : null; };
/** Panel sources and pictures have checks of their own; a test that does read them is still found through reach.mjs. */
const APART = /^(swarm\/panel\/|brand\/|docs\/readme\/|LICENSE$|CONTRIBUTING\.md$)/;

/**
 * The test files to run again, and why. Left out is one that passed with exactly these files before, in any copy of the repo, or that
 * reaches nothing that was changed since `base`: what is on the main branch passed on GitHub. A change nothing is known about runs everything.
 */
export function affected({ tests, reach, changed, passed = {}, mark = () => "" }) {
  const known = new Set(tests.flatMap((t) => [...reach(t)])), odd = changed?.find((f) => !known.has(f) && !APART.test(f));
  const why = !changed ? "no main branch to compare with" : odd ? `nobody knows who needs ${odd}` : "";
  return { why, run: tests.filter((t) => !Object.hasOwn(passed, mark(t)) && (why || changed.some((f) => reach(t).has(f)))) };
}

/** Marks and reach of every test file, as the files are now. Null outside git. */
function look() {
  const list = git("-c", "core.quotepath=false", "ls-files", "-co", "--exclude-standard")?.filter((f) => fs.existsSync(path.join(root, f)));
  if (!list) return null;
  const ids = new Map(), idOf = (f) => ids.get(f) ?? ids.set(f, crypto.createHash("sha256").update(fs.readFileSync(path.join(root, f), "latin1").replace(/\r\n/g, "\n")).digest("hex")).get(f);
  const reach = graph(root, list), rel = (f) => path.relative(root, path.join(here, f)).replace(/\\/g, "/");
  return { reach: (f) => reach(rel(f)), mark: (f) => `${f} ${markOf(reach(rel(f)), idOf)}` };
}
/** The files that differ from the main branch, saved or not. */
function changedFiles() {
  const mains = git("for-each-ref", "--format=%(refname)", "refs/remotes")?.filter((r) => /\/main$/.test(r)) ?? [];
  const bases = mains.map((m) => git("merge-base", "HEAD", m)?.[0]).filter(Boolean), far = (b) => Number(git("rev-list", "--count", `${b}..HEAD`)?.[0] ?? Infinity);
  const base = bases.sort((a, b) => far(a) - far(b))[0];
  return base ? [...(git("diff", "--name-only", "--no-renames", base) ?? []), ...(git("ls-files", "-o", "--exclude-standard") ?? [])] : null;
}

/** No piece takes this long. One that hangs once kept a whole suite, and whoever waited for it, busy for a quarter of an hour. */
const LIMIT = 4 * 60000;

const env = { ...process.env, MNM_PRESENCE: process.env.MNM_PRESENCE ?? "here", MNM_CHECKS: process.env.MNM_CHECKS ?? "64", MNM_HEADROOM: process.env.MNM_HEADROOM ?? "0", MNM_SLOT_COOLDOWN: process.env.MNM_SLOT_COOLDOWN ?? "0" }; // tests set their own limit on checks at once
const run = (p) => new Promise((done) => {
  const only = (p.only ?? []).map((n) => `--test-name-pattern=^${n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`), t = Date.now();
  // The file itself, without "node --test" around it: that is one Node more for each piece, with the same output.
  const c = spawn(process.execPath, ["--test-reporter=spec", ...only, path.join(here, p.file)], { cwd: swarm, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env });
  let out = "";
  for (const s of [c.stdout, c.stderr]) s.setEncoding("utf8").on("data", (b) => { out += b; });
  // With all it started: a browser or a server left behind would hold up the next pieces too.
  const stop = setTimeout(() => {
    out += `\nStopped: still not done after ${LIMIT / 60000} minutes.\n`;
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(c.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }); else c.kill("SIGKILL");
  }, LIMIT);
  c.on("close", (code) => {
    clearTimeout(stop);
    const n = Number(/^ℹ tests (\d+)$/m.exec(out)?.[1] ?? 0), ok = code === 0 && n > 0 && (!p.only || n === p.only.length), time = (Date.now() - t) / 1000;
    const each = Object.fromEntries([...out.matchAll(/^✔ (.*) \(([\d.]+)ms\)$/gm)].map((m) => [`${p.file} ${m[1]}`, Number(m[2]) / 1000]));
    console.log(`${ok ? "ok " : "BAD"} ${time.toFixed(0).padStart(3)}s ${p.file}, ${n} tests${!ok && p.only && n !== p.only.length ? ` instead of ${p.only.length}` : ""}${ok ? "" : `\n${out}`}`);
    done({ ok, n, p, time, each });
  });
});

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await ensureEffect();
  const args = process.argv.slice(2), some = args.filter((a) => a.endsWith(".test.mjs")).map((f) => path.basename(f)), every = read(), t = Date.now(), again = args.includes("--failed"), changed = args.includes("--changed");
  let files = some.length ? Object.fromEntries(some.map((f) => { if (!every[f]) throw new Error(`No test file ${f}`); return [f, every[f]]; })) : every;
  const seen = look(), marks = new Map(seen ? Object.keys(files).map((f) => [f, seen.mark(f)]) : []); // now: a file that is changed meanwhile isn't proven
  if (changed) {
    const { why, run: need } = seen ? affected({ tests: Object.keys(files), reach: seen.reach, changed: changedFiles(), passed: json(PASSED, {}), mark: (f) => marks.get(f) }) : { why: "this is no git project", run: Object.keys(files) };
    console.log(`${need.length} of ${Object.keys(files).length} test files can be touched by what changed${why ? ` (${why}: all that isn't proven yet)` : ""}`);
    files = Object.fromEntries(need.map((f) => [f, files[f]]));
  }
  // A test that was renamed since is found again by running its whole file.
  const failed = (again ? json(LAST, []) : []).filter((p) => every[p.file]).map((p) => (p.only?.every((x) => names(every[p.file])?.includes(x)) ? p : { file: p.file, time: p.time }));
  const [i, n] = (some.length || again || changed ? "1/1" : args[0] ?? "1/1").split("/").map(Number);
  if (!(i >= 1 && i <= n)) throw new Error("node test/shard.mjs <part>/<parts>, such as 2/5, or --changed, --failed or names of test files");
  const times = json(TIMES, {}), todo = again ? failed : split(pieces(files, n > 1 ? {} : times), n)[i - 1], done = [];
  // Several copies of this repo are often tested at once. They share one line, so that together they leave half of the computer free.
  const most = jobs(), turn = (p) => inTurn(() => run(p), { limit: most, every: 50, cooldown: 0, headroom: false });
  Object.assign(process.env, { MNM_HOME: SHARED, MNM_PRESENCE: "here" }); // where inTurn keeps the line. The tests get `env`
  const next = async () => { for (let p; (p = todo.shift());) done.push(await turn(p)); };
  await Promise.all(Array.from({ length: Math.min(most, todo.length) }, next));
  const bad = done.filter((d) => !d.ok).length, whole = done.filter((d) => d.ok && !d.p.only);
  save(LAST, done.filter((d) => !d.ok).map((d) => d.p));
  save(TIMES, { ...times, ...Object.fromEntries(whole.map((d) => [d.p.file, d.time])), ...Object.assign({}, ...done.map((d) => d.each)) });
  if (!again && marks.size) {
    const good = Object.keys(files).filter((f) => { const of = done.filter((d) => d.p.file === f); return of.length && of.every((d) => d.ok) && (n === 1); });
    save(PASSED, Object.fromEntries([...Object.entries(json(PASSED, {})), ...good.map((f) => [marks.get(f), 1])].slice(-5000)));
  }
  console.log(`${done.reduce((a, d) => a + d.n, 0)} tests in ${Math.round((Date.now() - t) / 1000)} s, ${bad ? `${bad} of ${done.length} pieces FAILED` : "all passed"}`);
  process.exitCode = bad ? 1 : 0;
}
