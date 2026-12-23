// Runs a script that an AI wrote, on a copy of the files it is about, where it can't do harm: nothing of the user's is in reach, it can't write, and
// there is no network. Bubblewrap does it, so on Linux only. Node's own permission switch won't do elsewhere: a script gets around it (node:sqlite,
// the debugger of whoever started it). Without a safe place nothing is run.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { endTree, watch } from "./underway.mjs";

const SECONDS = 60, SHOWN = 6000, MOST = 20_000_000; // of output, in characters: what is passed on, and where a script is ended
const works = (cmd) => { try { return spawnSync(cmd[0], cmd.slice(1), { timeout: 10000, stdio: "ignore", env: env() }).status === 0; } catch { return false; } };

/** Holds all processes of a script together to 2 GB, where the computer can. A limit for each process alone is no limit. */
const TOGETHER = ["systemd-run", "--user", "--scope", "--quiet", "--collect", "-p", "MemoryMax=2G", "-p", "MemorySwapMax=0", "-p", "TasksMax=200", "--"];
const EACH = ["prlimit", `--cpu=${SECONDS}`, `--fsize=${MOST}`];
const PYTHON = "/usr/bin/python3";

/** Bubblewrap around `inner`: it sees the system's programs and `dir` as /work, read only, and an empty /tmp. */
function wrapped(dir, inner, binds = []) {
  const system = ["/bin", "/lib", "/lib64", "/sbin"].flatMap((d) => {
    try { return fs.lstatSync(d).isSymbolicLink() ? ["--symlink", fs.readlinkSync(d), d] : ["--ro-bind", d, d]; } catch { return []; }
  });
  return ["bwrap", "--unshare-all", "--die-with-parent", "--new-session", "--clearenv", "--setenv", "PATH", "/usr/bin:/bin", "--setenv", "HOME", "/tmp", "--setenv", "PYTHONDONTWRITEBYTECODE", "1",
    "--ro-bind", "/usr", "/usr", ...system, ...binds, "--proc", "/proc", "--dev", "/dev", "--size", "67108864", "--tmpfs", "/dev/shm", "--remount-ro", "/dev",
    "--size", "268435456", "--tmpfs", "/tmp", "--ro-bind", dir, "/work", "--chdir", "/work", ...inner];
}

let found;
/** What can be run here: { langs, limit }. Tried once, not guessed. */
export function ability() {
  if (found) return found;
  if (process.platform !== "linux" || process.env.MNM_SANDBOX === "off" || !works([...EACH, ...wrapped(os.tmpdir(), ["/usr/bin/env", "true"])])) return (found = { langs: [], limit: [] });
  return (found = { langs: fs.existsSync(PYTHON) ? ["python", "node"] : ["node"], limit: works([...TOGETHER, "true"]) ? TOGETHER : [] });
}

const HEAP = "--max-old-space-size=1024", STDIN = ["--input-type=module", "-"];
function command(dir, lang) {
  const inner = lang === "node" ? ["/opt/node", HEAP, ...STDIN] : [PYTHON, "-"];
  return [...ability().limit, ...EACH, ...wrapped(dir, inner, lang === "node" ? ["--ro-bind", fs.realpathSync(process.execPath), "/opt/node"] : [])];
}

/** What a script gets to see of the environment. It may read that of whoever started it, so keys must not be there either. */
const env = () => ({ PATH: "/usr/bin:/bin", ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS)$/.test(k))) });

/** Runs `code` ("python" or "node") in `dir`. Never throws: { ran, code, out }, where `ran` says that it could be started at all. */
export function runScript(code, dir, lang = "node", { seconds = SECONDS } = {}) {
  if (!ability().langs.includes(lang)) return Promise.resolve({ ran: false, code: null, out: `Not run: this computer has no safe place for ${lang === "python" ? "Python" : "JavaScript"}.` });
  const [exe, ...args] = command(fs.realpathSync(dir), lang);
  return new Promise((done) => {
    const p = watch(spawn(exe, args, { cwd: dir, env: env(), detached: true, stdio: ["pipe", "pipe", "pipe"] }));
    let head = "", tail = "", size = 0, why = "";
    const stop = (w) => { why ||= w; endTree(p); };
    const t = setTimeout(() => stop(`[stopped after ${seconds} s]`), seconds * 1000);
    const add = (b) => {
      size += b.length;
      const room = SHOWN / 2 - head.length;
      if (room > 0) { head += b.slice(0, room); b = b.slice(room); }
      tail = (tail + b).slice(-SHOWN / 2);
      if (size > MOST) stop("[stopped: it printed too much]");
    };
    p.stdout.setEncoding("utf8").on("data", add); p.stderr.setEncoding("utf8").on("data", add);
    p.stdin.on("error", () => {});
    p.on("error", (e) => { clearTimeout(t); done({ ran: false, code: null, out: e.message }); });
    p.on("close", (c) => {
      clearTimeout(t);
      const cut = size - head.length - tail.length;
      done({ ran: true, code: why ? null : c, out: [`${head}${cut > 0 ? `\n[… ${cut} characters …]\n` : ""}${tail}`.trim(), why].filter(Boolean).join("\n") });
    });
    p.stdin.end(lang === "python" ? `import sys; sys.path.insert(0, '/work')
${code}` : code);
  });
}
