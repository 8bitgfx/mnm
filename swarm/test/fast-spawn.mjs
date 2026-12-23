// Fewer programs for the stand-in runs, in the process that imports this: git's everyday commands are done here (fast-git.mjs), and a check
// such as "npm run test" starts the one Node that does the work, without the two shells and the npm stand-in around it (as fake-npm.mjs would).
// Whatever isn't simple goes the long way. MNM_TEST_GIT=real leaves everything as it is.
import cp from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import { fastGit, sameAnswer } from "./fast-git.mjs";

const { execFile, execFileSync, spawn } = cp;
const git = (file, args, o) => (file === "git" && Array.isArray(args) && !o?.env && !o?.input ? fastGit(args, o?.cwd ?? process.cwd()) : null);
/** A test file in the same process as its runner, where Node can: one start fewer, with the same output. */
const inOne = (args) => (args[0] === "--test" && !args.some((a) => /isolation/.test(a)) && process.allowedNodeEnvironmentFlags.has("--test-isolation") ? ["--test", "--test-isolation=none", ...args.slice(1)] : args);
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

const answers = new Map();
if (process.env.MNM_TEST_GIT !== "real") {
  cp.execFile = function (file, args, o, done) {
    const r = typeof done === "function" && git(file, args, o);
    const key = !r && file === "git" && typeof done === "function" && !o?.env && sameAnswer(args, o?.cwd ?? process.cwd());
    if (key && answers.has(key)) { setImmediate(() => done(...answers.get(key))); return; }
    if (key) return execFile.call(this, file, args, o, (...x) => { if (!x[0] || x[0].code === 1) answers.set(key, x); done(...x); });
    if (!r) return execFile.apply(this, arguments);
    setImmediate(() => (r.out ? done(null, as(r.out, o?.encoding ?? "utf8"), "") : done(failed(args, r), "", r.err)));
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
    const p = spawn(process.execPath, inOne(one.args), { ...args, shell: false, cwd: one.cwd ?? args.cwd, env: one.env });
    if (one.first) p.stdout?.unshift(Buffer.from(one.first));
    return p;
  };
  syncBuiltinESMExports();
}
