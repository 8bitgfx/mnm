// Git for shared tasks: the exit code and the bytes as they are, never waiting for a password, and ended with all it started when it takes too long.
import { execFileSync, spawn } from "node:child_process";
import { endTree } from "../checks/underway.mjs";
import { TaskError, line } from "./task.mjs";
import { scrub } from "../basics/scrub.mjs";

const MOST = 1 << 26; // bytes of output

/** Runs a program without a shell: { code, out, err, late, big }. Never throws. `out` stays bytes: a file with broken text in it must not shift what comes after. */
export function exec(file, args, { cwd, input = "", timeout = 120000, env = process.env } = {}) {
  return new Promise((done) => {
    const p = spawn(file, args, { cwd, env, windowsHide: true, detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe"] });
    const out = [], err = [];
    let size = 0, over = false;
    const end = (code, more) => {
      if (over) return;
      over = true; clearTimeout(t);
      if (more) { endTree(p); p.stdout.destroy(); p.stderr.destroy(); }
      done({ code, out: Buffer.concat(out), err: Buffer.concat(err).toString("utf8"), ...more });
    };
    const t = setTimeout(() => end(null, { late: true }), timeout);
    const keep = (to) => (b) => { size += b.length; if (size > MOST) end(null, { big: true }); else to.push(b); };
    p.stdout.on("data", keep(out)); p.stderr.on("data", keep(err));
    p.on("error", (e) => { err.push(Buffer.from(e.message)); end(-1); });
    p.on("close", (code) => end(code));
    p.stdin.on("error", () => {});
    p.stdin.end(input);
  });
}

const ssh = new Map();
/** Does the user have an ssh command of their own? Theirs stays. */
function ownSsh(cwd) {
  if (!ssh.has(cwd)) ssh.set(cwd, (() => { try { return !!execFileSync("git", ["config", "core.sshCommand"], { cwd, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).length; } catch { return false; } })());
  return ssh.get(cwd);
}
/** Saved passwords and keys still work. Only asking for one doesn't: nobody sits there to answer. */
const quiet = (cwd) => ({
  ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", LC_ALL: "C",
  ...(process.env.GIT_ASKPASS === undefined && { GIT_ASKPASS: "" }), // or git opens a window of its own
  ...(!process.env.GIT_SSH_COMMAND && !process.env.GIT_SSH && !ownSsh(cwd) && { GIT_SSH_COMMAND: "ssh -oBatchMode=yes" }),
});
const CALM = ["-c", "maintenance.auto=false", "-c", "gc.auto=0"];

/** `net`: this one talks to the remote. */
export const run = (cwd, args, { net = false, env, ...o } = {}) =>
  exec("git", [...CALM, ...(net ? ["-c", "credential.interactive=false"] : []), ...args], { cwd, ...o, env: { ...(net ? quiet(cwd) : process.env), ...env } });
export const linesOf = (r) => r.out.toString("utf8").split(/\r?\n/).filter(Boolean);

/** What git said, for a person: the one or two lines that matter, without addresses, keys and folders. */
export function reason(r) {
  if (r.late) return "it took too long";
  if (r.big) return "there was too much of it";
  const all = `${r.err}\n${r.out.toString("utf8")}`.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(hint:|To |Done$|remote:\s*$)/.test(l));
  const best = all.filter((l) => /^(remote:|fatal:|error:|ERROR|ssh:|!)/.test(l));
  return line(scrub((best.length ? best : all).slice(0, 3).map((l) => l.replace(/^(remote|fatal|error):\s*/, "")).join(" ")), 300) || `git ended with ${r.code}`;
}
/** The network was away: worth another try later, unlike a no (TaskError). */
export const away = (message) => Object.assign(new Error(message), { code: "down" });
/** Throws git's reason in a sentence. */
export const fail = (r, what, code = "git") => { const text = `${what}: ${reason(r)}`; throw code === "down" ? away(text) : new TaskError(code, text); };
/** For what has to work. Its output as text. */
export async function must(cwd, args, o) {
  const r = await run(cwd, args, o);
  return r.code === 0 ? r.out.toString("utf8").trim() : fail(r, `git ${args.find((a) => !a.startsWith("-"))} didn't work`);
}

const known = async (root, commit) => (await run(root, ["cat-file", "-e", `${commit}^{commit}`])).code === 0;
/** Is commit `a` in the history of `b`? A clone that holds only the newest commits gets the rest first, when it can't tell without: `more` fetches them. */
export async function within(root, a, b, more) {
  const look = async () => ((await known(root, a)) && (await known(root, b)) ? (await run(root, ["merge-base", "--is-ancestor", a, b])).code === 0 : false);
  if (await look()) return true;
  if (!more || (await must(root, ["rev-parse", "--is-shallow-repository"])) !== "true") return false;
  await more();
  return look();
}
