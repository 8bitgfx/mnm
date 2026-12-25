// Running other programs: shell commands that may fail or hang, and git.
import { spawn, execFile } from "node:child_process";
import { goingOn, whenOver } from "../computer/halt.mjs";
import { venvEnv } from "../checks/venv.mjs";

/**
 * Run a shell command. Kills the whole process tree after `timeout` ms. With `most`, that is how long it may
 * print nothing, and `most` is the end in any case: a slow test run that still gets somewhere isn't a hanging one.
 * In a Python project `python` is its own environment's (venv.mjs).
 * Throws only when the run it belongs to was stopped, which ends the command too (halt.mjs).
 * `hear` gets what it printed so far, each time there is more. `began` gets its process id.
 * With `apart` the result also has `printed`: the end of its normal output, without its errors.
 */
export function sh(command, cwd, { timeout = 600000, most, env, hear, began, apart } = {}) {
  // Inherited by a nested "node --test", this makes it skip every test and still report success.
  const { NODE_TEST_CONTEXT, ...inherited } = process.env;
  return new Promise((done, no) => {
    goingOn();
    const p = spawn(command, { cwd, shell: true, windowsHide: true, detached: process.platform !== "win32",
      env: { ...inherited, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1", ...venvEnv(cwd, inherited), ...env }, stdio: ["ignore", "pipe", "pipe"] });
    if (p.pid) began?.(p.pid);
    let out = "", printed = "", late = 0, over = false, gone = false, halted = null, t, grace;
    const t0 = Date.now();
    const add = (b) => { out += b; if (out.length > 400000) out = out.slice(-200000); if (most && !late && !gone) arm(); hear?.(out); };
    const end = (code) => {
      if (over) return;
      over = true; clearTimeout(t); clearTimeout(grace); unwatch();
      p.stdout?.destroy(); p.stderr?.destroy();
      if (halted) return no(halted);
      done({ ok: code === 0 && !late, code, ...(late && { late: true }), ...(apart && { printed }), out: late ? `${out}\n[stopped after ${Math.round(late / 1000)}s]` : out });
    };
    const stop = () => {
      late = Date.now() - t0;
      grace = setTimeout(() => end(null), 5000); // whatever is left of it can't be killed, and nobody waits for that
      if (process.platform === "win32") execFile("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true }, () => {});
      else try { process.kill(-p.pid, "SIGKILL"); } catch {}
    };
    const unwatch = whenOver((why) => { halted = why; clearTimeout(t); clearTimeout(grace); stop(); });
    const arm = () => { clearTimeout(t); t = setTimeout(stop, most ? Math.max(0, Math.min(timeout, most - (Date.now() - t0))) : timeout); };
    p.stdout.on("data", (b) => { if (apart) printed = (printed + b).slice(-100000); add(b); }); p.stderr.on("data", add);
    arm();
    p.on("error", (e) => { out += e.message; end(-1); });
    p.on("close", end);
    // A server that a test left running keeps the output open, and then "close" never comes.
    p.on("exit", (code) => { gone = true; clearTimeout(t); if (!late) grace = setTimeout(() => end(code), 3000); });
  });
}

/** A word in quotes, for this system's shell. */
export const quoted = (w) => (process.platform === "win32" ? `"${w.replace(/(\\*)"/g, '$1$1\\"')}"` : `'${w.replaceAll("'", "'\\''")}'`);
/** The words as one command again. What had spaces or signs in it was in quotes, and has to be again. */
export const asTyped = (words) => (words.length < 2 ? words.join("") : words.map((w) => (/^(?:[|;<>]|&&|\|\|)$/.test(w) || /^[^\s&|<>()^;*'"$`]+$/.test(w) ? w : quoted(w))).join(" "));

/** After a commit git tidies up in the background, which deletes a copy that T3 is still creating for an agent. Not for ours. */
const QUIET = ["-c", "maintenance.auto=false", "-c", "core.quotepath=false"]; // and names with accents come as they are
/** A diff we read is git's own: the user may have set it to colour everything, or to show diffs with a program of theirs. */
const PLAIN = ["--no-color", "--no-ext-diff", "--no-textconv"];
/** `cwd`: a folder, or { cwd, input } for a command that reads its input. */
export function git(cwd, ...args) {
  if (args[0] === "diff") args = ["diff", ...PLAIN, ...args.slice(1)];
  const { input = "", ...at } = typeof cwd === "string" ? { cwd } : cwd;
  const what = args.find((a, i) => !a.startsWith("-") && args[i - 1] !== "-c"); // after settings such as -c user.name=...
  return new Promise((ok, no) => execFile("git", [...QUIET, ...args], { ...at, windowsHide: true, maxBuffer: 1 << 26 }, (e, stdout, stderr) =>
    e ? no(new Error(`git ${what}: ${(stderr || stdout || e.message).trim().slice(0, 600)}`)) : ok(stdout.replace(/\s+$/, ""))).stdin.on("error", () => {}).end(input));
}
