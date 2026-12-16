// Running other programs: shell commands that may fail or hang, and git.
import { spawn, execFile } from "node:child_process";

/** Run a shell command. Never throws. Kills the whole process tree on timeout. `hear` gets what it printed so far, each time there is more. */
export function sh(command, cwd, { timeout = 600000, env, hear } = {}) {
  // Inherited by a nested "node --test", this makes it skip every test and still report success.
  const { NODE_TEST_CONTEXT, ...inherited } = process.env;
  return new Promise((done) => {
    const p = spawn(command, { cwd, shell: true, windowsHide: true, detached: process.platform !== "win32",
      env: { ...inherited, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1", ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", late = false;
    const add = (b) => { out += b; if (out.length > 400000) out = out.slice(-200000); hear?.(out); };
    p.stdout.on("data", add); p.stderr.on("data", add);
    const t = setTimeout(() => {
      late = true;
      if (process.platform === "win32") execFile("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true }, () => {});
      else try { process.kill(-p.pid, "SIGKILL"); } catch {}
    }, timeout);
    const end = (code) => { clearTimeout(t); done({ ok: code === 0 && !late, code, out: late ? `${out}\n[stopped after ${timeout / 1000}s]` : out }); };
    p.on("error", (e) => { out += e.message; end(-1); });
    p.on("close", end);
  });
}

/** After a commit git tidies up in the background, which deletes a copy that T3 is still creating for an agent. Not for ours. */
const QUIET = ["-c", "maintenance.auto=false"];
export function git(cwd, ...args) {
  return new Promise((ok, no) => execFile("git", [...QUIET, ...args], { cwd, windowsHide: true, maxBuffer: 1 << 26 }, (e, stdout, stderr) =>
    e ? no(new Error(`git ${args[0]}: ${(stderr || stdout || e.message).trim().slice(0, 600)}`)) : ok(stdout.replace(/\s+$/, ""))));
}
