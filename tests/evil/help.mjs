// What the hidden tests share: a clean environment, throwaway folders, stand-ins for npm and python, and a held slot.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const KEYS = ["VITEST_MAX_WORKERS", "PYTEST_XDIST_AUTO_NUM_WORKERS", "JEST_WORKERS", "PLAYWRIGHT_WORKERS", "MNM_TEST_JOBS", "CARGO_BUILD_JOBS", "RUST_TEST_THREADS", "GOMAXPROCS"];
// These tests may themselves be run by MnM, with caps and switches already in the environment.
for (const k of [...KEYS, "MNM_CHECKS", "MNM_HEADROOM", "MNM_SLOT_COOLDOWN", "MNM_SLOT_WAIT", "MNM_RUNNER_WORKERS"]) delete process.env[k];

export const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-")));
process.env.MNM_HOME = path.join(tmp, "home");
fs.mkdirSync(process.env.MNM_HOME);
after(() => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {} });

/** A module of swarm/mnm. Loaded inside each test, so that a missing file fails the promise by name. */
export const load = (name) => import(pathToFileURL(path.join(ROOT, "swarm", "mnm", `${name}.mjs`)).href);

let n = 0;
/** A new folder with these files. What isn't text is written as JSON. */
export function folder(files = {}) {
  const d = path.join(tmp, `d${n++}`);
  fs.mkdirSync(d);
  for (const [f, t] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    fs.writeFileSync(path.join(d, f), typeof t === "string" ? t : JSON.stringify(t));
  }
  return d;
}
/** Commits everything in `d`, and makes it a git project first if it isn't one. */
export function commit(d) {
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "maintenance.auto=false", ...a], { cwd: d, stdio: "ignore" });
  if (!fs.existsSync(path.join(d, ".git"))) { git("init", "-q"); git("config", "core.autocrlf", "false"); }
  git("add", "-A"); git("commit", "-qm", "x");
}

/** A home of its own for one test, with these variables set. Everything is put back after. */
export async function fresh(env, f) {
  const before = { ...process.env }, home = folder();
  Object.assign(process.env, { MNM_HOME: home, ...env });
  try { return await f(home); } finally {
    for (const k of Object.keys(process.env)) if (!(k in before)) delete process.env[k];
    Object.assign(process.env, before);
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(ok, what, ms = 20000) {
  for (const end = Date.now() + ms; !ok();) {
    if (Date.now() > end) throw new Error(`Waited too long for: ${what}`);
    await sleep(5);
  }
}
/** The same numbers every time: roll(n) gives 0 to n - 1. */
export function dice(seed) {
  return (below) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * below); };
}

export const slotsIn = (home) => { try { return fs.readdirSync(path.join(home, "slots")).sort(); } catch { return []; } };

/** Another job that has a slot until the function this returns is called. */
export async function hold(inTurn, opts = {}) {
  let free, has = false;
  const gate = new Promise((r) => { free = r; });
  const done = inTurn(() => { has = true; return gate; }, { every: 5, ...opts });
  await until(() => has, "the first job to get its slot");
  return async () => { free(); await done; };
}

/**
 * Stand-ins for npm and python, first on the PATH. Each call is one line in the log: { tool, args, at, env, slots }.
 * "npm install" makes node_modules, FAKE_EXIT sets the exit code, and "--ignore=tests/evil" finds no tests (5), as pytest does.
 */
export async function fakes(env, f) {
  const log = path.join(folder(), "log.jsonl"), bin = folder({ "tool.mjs": `
    import fs from "node:fs"; import path from "node:path";
    const [tool, ...args] = process.argv.slice(2);
    let slots = []; try { slots = fs.readdirSync(path.join(process.env.MNM_HOME, "slots")); } catch {}
    fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ tool, args, at: Date.now(), slots, env: Object.fromEntries(${JSON.stringify(KEYS)}.map((k) => [k, process.env[k]])) }) + "\\n");
    if (args[0] === "install" && !process.env.FAKE_EXIT) fs.mkdirSync("node_modules", { recursive: true });
    process.exitCode = args.includes("--ignore=tests/evil") ? 5 : Number(process.env.FAKE_EXIT || 0);` });
  for (const t of ["npm", "python"]) {
    fs.writeFileSync(path.join(bin, `${t}.cmd`), `@"${process.execPath}" "%~dp0tool.mjs" ${t} %*\r\n`);
    fs.writeFileSync(path.join(bin, t), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, "tool.mjs")}" ${t} "$@"\n`, { mode: 0o755 });
  }
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((c) => c.args[0] !== "probe") : []);
  return fresh({ FAKE_LOG: log, PATH: bin + path.delimiter + process.env.PATH, MNM_SLOT_WAIT: "10", MNM_SLOT_COOLDOWN: "0", MNM_HEADROOM: "0", ...env }, (home) => f(calls, home));
}

/** Starts the stand-in a few times, so that whatever doesn't wait for its turn has surely started by now, however busy the computer is. */
export async function meanwhile() {
  const { sh } = await load("shell");
  for (let i = 0; i < 6; i++) await sh("npm probe", tmp);
}

/** Three test files that each write when they start and when they end. order() gives those letters: "sesese" is one after the other. */
export function sleepers() {
  const log = path.join(folder(), "order.txt");
  const text = `import fs from "node:fs"; import { test } from "node:test";
    const say = (x) => fs.appendFileSync(${JSON.stringify(log)}, x);
    say("s"); test("sleeps", async () => { await new Promise((r) => setTimeout(r, 400)); say("e"); });`;
  const files = ["a.test.mjs", "b.test.mjs", "c.test.mjs"];
  return { files, dir: folder(Object.fromEntries(files.map((f) => [f, text]))), order: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "") };
}

/** Runs Node without blocking this process, so that a job in it can still let go of its slot. */
export function node(args, { cwd, env } = {}) {
  const { NODE_TEST_CONTEXT, ...own } = process.env; // with it, a nested "node --test" skips every test
  const p = spawn(process.execPath, args, { cwd, env: { ...own, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let out = "", err = "";
  p.stdout.setEncoding("utf8").on("data", (b) => { out += b; });
  p.stderr.setEncoding("utf8").on("data", (b) => { err += b; });
  return new Promise((done) => p.on("close", (code) => done({ code, out, err })));
}
