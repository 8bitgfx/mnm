// Fewer programs for the stand-in runs, in the process that imports this: git's everyday commands are done here (fast-git.mjs), and a check
// such as "npm run test" starts the one Node that does the work, without the two shells and the npm stand-in around it (as fake-npm.mjs would).
// Whatever isn't simple goes the long way. MNM_TEST_GIT=real leaves everything as it is.
import cp from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import { fastGit, READS, sameAnswer } from "./fast-git.mjs";

const { execFile, execFileSync, spawn } = cp;
const git = (file, args, o) => (file === "git" && Array.isArray(args) && !o?.env && !o?.input ? fastGit(args, o?.cwd ?? process.cwd()) : null);
/** A test file in the same process as its runner, where Node can: one start fewer, with the same output. */
const inOne = (args) => (args[0] === "--test" && !args.some((a) => /isolation/.test(a)) && process.allowedNodeEnvironmentFlags.has("--test-isolation") ? ["--test", "--test-isolation=none", ...args.slice(1)] : args);
/** Stands in for a program that runs, as far as anybody here looks at one: its input. */
const typing = (over) => { const stdin = { on: () => stdin, once: () => stdin, end: (input = "") => { over(input); return stdin; } }; return { stdin }; };
const failed = (args, { code, err }) => Object.assign(new Error(`Command failed: git ${args.join(" ")}\n${err}`), { code, status: code, stderr: err, stdout: "" });
const as = (out, encoding) => (encoding && encoding !== "buffer" ? out.toString(encoding) : out);

/** What `command` comes down to when it is one plain Node: its arguments, its environment and what npm prints first. Null when it is more. */
export function oneNode(command, { cwd = process.cwd(), env = process.env } = {}) {
  if (!process.env.MNM_FAKE_NPM) return null; // set by fake-swarm.mjs. The tests of the checks themselves want the real shell
  const plain = (c) => /^node( [\w./:=@-]+)+$/.test(c);
  if (plain(command)) return { args: command.split(" ").slice(1), env, first: "" };
  const m = /^npm run ([\w:-]+)(?: --((?: [\w./:=@-]+)+))?$/.exec(command);
  if (!m) return null;
  let top = path.resolve(cwd), script;
  while (!fs.existsSync(path.join(top, "package.json"))) { if (path.dirname(top) === top) return null; top = path.dirname(top); }
  try { script = JSON.parse(fs.readFileSync(path.join(top, "package.json"), "utf8")).scripts?.[m[1]]; } catch { return null; }
  if (typeof script !== "string" || !plain(script)) return null;
  const PATH = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  return { args: `${script}${m[2] ?? ""}`.split(" ").slice(1), cwd: top, first: `\n> ${m[1]}\n> ${script}\n\n`,
    env: { ...env, [PATH]: `${path.join(top, "node_modules", ".bin")}${path.delimiter}${env[PATH]}`, npm_lifecycle_event: m[1] } };
}

/**
 * Stand-in runs check the same few small files again and again. Where nothing in them can see the disk, the clock or the environment, the same
 * files give the same result, so Node runs once for them in each test process. This names such a check by all it depends on; null for any other.
 */
const SEES = /\b(?:process|Date|performance|Math\.random|require|globalThis|fetch|setTimeout|setInterval|(?<!:)fs\b(?!\s+from\b)|import\s*\(|import\.meta|while|for\s*\(\s*;)|\}\s*from\s*["']node:fs|from\s*["'](?!\.|node:test|node:assert|node:fs["'])/;
export function alike(one, cwd) {
  if (!["--test", "--check"].includes(one.args[0])) return null;
  const all = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.name === ".git") continue;
      if (e.isDirectory()) { if (e.name === "node_modules" || !walk(f)) return false; continue; }
      const text = /\.(?:[cm]?[jt]s|json)$/.test(e.name) ? fs.readFileSync(f, "utf8") : ""; // no other file can be read without fs
      if (all.length > 60 || (!e.name.endsWith(".json") && SEES.test(text))) return false;
      all.push([path.relative(cwd, f), text]);
    }
    return true;
  };
  let pure;
  try { pure = walk(cwd); } catch { return null; } // removed meanwhile, when a run was stopped
  return pure ? JSON.stringify([one.args, one.first, all.sort((a, b) => (a[0] < b[0] ? -1 : 1))]) : null;
}
/** Plays back what a check printed and how it ended. */
function again({ out, err, code }) {
  const p = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: () => false });
  p.stdout.end(out); p.stderr.end(err);
  let open = 2;
  for (const s of [p.stdout, p.stderr]) s.once("close", () => { if (!--open) { p.emit("exit", code, null); p.emit("close", code, null); } });
  return p;
}

const answers = new Map(), checks = new Map();
// Windows gives every hidden program a console process of its own. shard.mjs starts each test with a hidden one that all it starts can share:
// a third less time for each start, and still no window.
if (process.env.MNM_TEST_CONSOLE) {
  const start = cp.ChildProcess.prototype.spawn;
  cp.ChildProcess.prototype.spawn = function (o) { return start.call(this, o.windowsHide && !o.detached ? { ...o, windowsHide: false } : o); };
}
if (process.env.MNM_TEST_GIT !== "real") {
  cp.execFile = function (file, args, o, done) {
    if (file !== "git" || !Array.isArray(args) || typeof done !== "function" || o?.env) return execFile.apply(this, arguments);
    const cwd = o?.cwd ?? process.cwd(), start = (heard) => execFile.call(this, file, args, o, heard);
    const tell = (r) => setImmediate(() => (r.out ? done(null, as(r.out, o?.encoding ?? "utf8"), "") : done(failed(args, r), "", r.err)));
    if (READS.test(args.join(" "))) return typing((input) => { const r = fastGit(args, cwd, input); if (r) tell(r); else start(done).stdin.on("error", () => {}).end(input); });
    const r = fastGit(args, cwd);
    if (r) { tell(r); return typing(() => {}); }
    const key = sameAnswer(args, cwd);
    if (!key) return start(done);
    if (answers.has(key)) { setImmediate(() => done(...answers.get(key))); return typing(() => {}); }
    return start((...x) => { if (!x[0] || x[0].code === 1) answers.set(key, x); done(...x); });
  };
  cp.execFile[promisify.custom] = execFile[promisify.custom];
  cp.execFileSync = function (file, args, o) {
    const r = git(file, args, o);
    if (!r) return execFileSync.apply(this, arguments);
    if (!r.out) throw failed(args, r);
    return as(r.out, o?.encoding);
  };
  cp.spawn = function (command, args, o) {
    const one = args?.shell === true && !o && oneNode(command, args);
    if (!one) return spawn.apply(this, arguments);
    const at = one.cwd ?? args.cwd ?? process.cwd(), key = args.stdio?.[1] === "pipe" ? alike(one, at) : null;
    if (key && checks.has(key)) return again(checks.get(key));
    const p = spawn(process.execPath, inOne(one.args), { ...args, shell: false, cwd: at, env: one.env });
    if (one.first) p.stdout?.unshift(Buffer.from(one.first)); // before anybody listens, us included
    if (key) {
      const got = { out: "", err: "" };
      p.stdout.on("data", (b) => { got.out += b; }); p.stderr.on("data", (b) => { got.err += b; });
      p.once("close", (code, signal) => { if (!signal && alike(one, at) === key) checks.set(key, { ...got, code }); });
    }
    return p;
  };
  syncBuiltinESMExports();
}
