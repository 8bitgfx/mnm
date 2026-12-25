// Removes what MnM and its tests left behind in this computer's temp folder, once it is a week old. Only names MnM itself gives, and with the setting `tidyAgents` also the scratch folders of Claude Code's agents. By hand: node swarm/mnm/basics/tidy.mjs [--dry]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { home, loadConfig } from "./config.mjs";

const DAY = 86400000, WEEK = 7 * DAY;
/** The folders MnM makes with mkdtemp, now and in older versions: "mnm-try-" and six characters. A new one goes in here too (test/tidy.test.mjs looks). */
const MADE = "add agent args ask bare bench bench-home bot brand browser bump check ci cl climb code copies ctx e2e evil evil-panel evil-repo evolve extras fast-git fast-git-config film first graph kit knobs knobs-test link look loose mcp mod mod-data mod-team none notes old promised roles run shared slots spend srv startup static svc t t3 talk thread tree try user waits web wt".split(" ");
const FOLDER = new RegExp(`^mnm-(?:${MADE.join("|")}|(?:evil-)?p\\d+[a-z]?)-([A-Za-z0-9]{6})$`), PYTHON = /^mnm_(?:test|research)_home_(?:[a-z0-9]_)?[a-z0-9_]{8}$/, LOCK = /^mnm-(?:ledger-[0-9a-f]{16}|swarm-deps-[0-9a-f]{12})\.lock$/;
/** Whether MnM gave this name. Six small letters could be a word somebody typed, so that one stays. */
export const ours = (name) => PYTHON.test(name) || LOCK.test(name) || /[A-Z0-9]/.test(FOLDER.exec(name)?.[1] ?? "");

/** Whether nobody made or changed a file in there since `then`, by its first `left` entries. The time of a folder says nothing: removing a file touches it too. */
async function unusedSince(then, at, is, left = 300) {
  const late = (x) => Math.max(x.mtimeMs, x.ctimeMs) > then;
  if (is.isFile()) return !late(is);
  if ((is.birthtimeMs || is.mtimeMs) > then) return false;
  const todo = [at];
  while (todo.length && left > 0) {
    const dir = todo.shift();
    for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) todo.push(p); // a link is no directory here, and is not followed
      else if (late(await fs.promises.lstat(p))) return false;
      if (--left <= 0) break;
    }
  }
  return true;
}

/** A folder for each project, and in it one for each chat: "claude/819b1958098bbd05/960ab9df-89ae-4872-b00a-286a4a96e5c3". An agent copies projects and packages into its own, and they stay there when the chat is long over. */
const CHAT = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
async function scratches(dir) {
  const top = path.join(dir, "claude"), found = [], folders = async (at) => { try { return (await fs.promises.readdir(at, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } };
  try { if (!(await fs.promises.lstat(top)).isDirectory()) return found; } catch { return found; }
  for (const project of await folders(top)) for (const chat of await folders(path.join(top, project))) if (CHAT.test(chat)) found.push(path.join("claude", project, chat));
  return found;
}

/** Goes through the folder, a few at a time so that whoever runs it stays quick. Returns the names that went, or with `dry` those that would. What can't be read or removed is in use, and has its turn another day. */
export async function tidy({ dir = os.tmpdir(), age = WEEK, now = Date.now(), dry = false, agents = false, pause = 50, beat = () => {} } = {}) {
  const gone = [], me = process.getuid?.();
  let n = 0;
  for (const name of [...(await fs.promises.readdir(dir)).filter(ours), ...(agents ? await scratches(dir) : [])]) {
    const at = path.join(dir, name);
    try {
      const is = await fs.promises.lstat(at);
      if ((is.isDirectory() || is.isFile()) && (me === undefined || is.uid === me) && await unusedSince(now - age, at, is, ours(name) ? undefined : Infinity)) {
        if (!dry) await fs.promises.rm(at, { recursive: true, force: true }); // takes a link inside away, not what it leads to
        gone.push(name);
      }
    } catch {}
    if (++n % 25 === 0) { beat(); await new Promise((r) => setTimeout(r, pause)); }
  }
  return gone;
}

/** The same, once a day at most and one at a time on this computer. Null when it wasn't due. */
export async function tidyDaily(options = {}) {
  const stamp = path.join(home(), "tidied"), lock = path.join(home(), "tidying"), since = (f) => { try { return Date.now() - fs.statSync(f).mtimeMs; } catch { return Infinity; } };
  if (since(stamp) < DAY) return null;
  try {
    fs.mkdirSync(home(), { recursive: true });
    if (since(lock) > DAY / 24) fs.rmSync(lock, { force: true }); // whoever had it was stopped
    fs.writeFileSync(lock, "", { flag: "wx" });
  } catch { return null; }
  try {
    const gone = await tidy({ agents: loadConfig().tidyAgents, ...options, beat: () => { const t = new Date(); try { fs.utimesSync(lock, t, t); } catch {} } });
    fs.writeFileSync(stamp, `${gone.length}\n`);
    return gone;
  } finally { fs.rmSync(lock, { force: true }); }
}

/** For the server: a while after it started, and then every day. */
export function watchTemp(first = 5 * 60000) {
  const look = () => tidyDaily().catch(() => {}).finally(() => setTimeout(look, DAY / 24).unref());
  return setTimeout(look, first).unref();
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch {}
  if (process.argv.includes("--daily")) await tidyDaily();
  else { const dry = process.argv.includes("--dry"), gone = await tidy({ dry, agents: loadConfig().tidyAgents, pause: 0 }); console.log(`${gone.length} temp folders and files older than a week ${dry ? "would go" : "are gone"}.`); }
}
