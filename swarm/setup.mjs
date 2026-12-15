// mnm swarm setup: everything that needs no person, in seconds and safe to run again. `steps` is what only the user can do.
// The slow part, building the full panel from T3 Code's source, goes on in the background (`finish`).
import { execSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aside, findT3, place, quick, shortPath, trusted } from "./frontend.mjs";
import { home } from "./mnm/config.mjs";
import { readJson, readText } from "./mnm/files.mjs";
import { workflowsOn } from "./mnm/t3.mjs";
import { getTools } from "./mnm/tools.mjs";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const REPO = "https://github.com/pingdotgg/t3code";
const OLDEST = [0, 1, 16]; // the first T3 Code with View > Use Custom Frontend
const LAYOUT = "apps/web/src/components/AppSidebarLayout.tsx";
/** What the panel needs to start the server later, when the folder this runs from may be gone. Folders are copied whole. */
const APP = [
  "package.json", "swarm/cli.mjs", "swarm/server.mjs", "swarm/setup.mjs", "swarm/frontend.mjs", "swarm/doctor.mjs", "swarm/mnm-swarm.ts", "swarm/SKILL.md", "swarm/panel.html", "swarm/mnm",
  "swarm/panel/src", "swarm/panel/t3", "swarm/panel/package.json", "swarm/panel/package-lock.json", // to build the full panel later
  "skills/mnm/scripts/vault.py",
];

export function checkVersion(text) {
  const v = text?.trim().replace(/^v/, "");
  if (!v) {
    throw new Error("T3 Code is not on this computer. Install it from https://t3.codes, then run this again.");
  }
  const m = /^(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?$/.exec(v);
  if (!m) throw new Error(`"${v}" is not a T3 Code version`);
  const diff = OLDEST.map((n, i) => Number(m[i + 1]) - n).find((n) => n !== 0) ?? 0;
  if (diff < 0) throw new Error(`T3 Code ${v} is too old. Open it, choose Settings > About to update it to ${OLDEST.join(".")} or newer, then run this again.`);
  return v;
}

const at = (...parts) => path.join(home(), ...parts);
const logFile = () => at("t3-setup.log"), stampFile = () => at("t3-panel.json"), lockFile = () => at("t3-build.lock");
/** Which panel is in place: { version, print, t3code, full, pinned } and, when the full one failed, { tried, tries, why }. Older setups only made full ones and didn't say so. */
export const panelNow = () => { const p = readJson(stampFile()); return p && { full: true, ...p }; };
const note = (p) => fs.writeFileSync(stampFile(), JSON.stringify(p, null, 2));
export const distOf = (t3code) => path.join(t3code, "apps/web/dist");
const there = (dist) => fs.existsSync(path.join(dist, "index.html"));
/** How often the full panel may fail before MnM stays with the quick one. A new T3 Code or MnM starts again from zero. */
export const TRIES = 2;
const triesOf = (now, version, print) => (now?.tried === `${version} ${print}` ? now.tries : 0);

/** Changes in the checkout that are not the panel's own. */
export const foreignChanges = (status) => status.split("\n").map((l) => l.slice(3).trim())
  .filter((f) => f && f !== LAYOUT && !f.startsWith("apps/web/src/mnm/") && f !== "apps/web/vite.mnm.config.ts");

/** Where the agents on this computer look for skills. Only those that are installed. */
const AGENTS = [".claude", ".codex", ".gemini/config", ".gemini", ".cursor", ".config/opencode"];
/** Tells every agent how to hand work to MnM, with the command as it is on this computer. */
export function teach(user = os.homedir(), app = path.join(home(), "app")) {
  const command = `node "${path.join(app, "swarm/cli.mjs").replace(/\\/g, "/")}"`;
  const text = readText(path.join(SRC, "SKILL.md")).replace("{{MNM}}", command);
  const found = AGENTS.filter((a) => fs.existsSync(path.join(user, a)));
  for (const a of found) {
    const to = path.join(user, a, "skills/mnm-swarm");
    fs.mkdirSync(to, { recursive: true });
    fs.writeFileSync(path.join(to, "SKILL.md"), text);
  }
  return found;
}

function fingerprint(dir) {
  const hash = crypto.createHash("sha256");
  for (const sub of ["src", "t3", "package-lock.json"]) {
    const at = path.join(dir, sub);
    const files = fs.statSync(at).isDirectory() ? fs.readdirSync(at).sort().map((f) => path.join(at, f)) : [at];
    for (const f of files) hash.update(path.basename(f)).update(fs.readFileSync(f));
  }
  return hash.digest("hex").slice(0, 16);
}

/** Runs one command. What it says goes to the log; when it fails, the end of that is in the error. */
function run(cmd, cwd) {
  try {
    const out = execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, windowsHide: true });
    fs.appendFileSync(logFile(), `> ${cmd}\n${out}\n`);
    return out;
  } catch (e) {
    const out = `${e.stdout ?? ""}${e.stderr ?? ""}` || e.message;
    fs.appendFileSync(logFile(), `> ${cmd}\n${out}\n`);
    throw new Error(`"${cmd}" failed:\n${out.trim().split("\n").slice(-15).join("\n")}\nEverything it said: ${logFile()}`);
  }
}

/** T3 Code's source at this version. The folder may already hold the quick panel, in apps/web/dist, which git ignores. */
function getSource(version, t3code) {
  const tag = `refs/tags/v${version}`;
  if (!fs.existsSync(path.join(t3code, ".git"))) {
    const other = fs.existsSync(t3code) ? fs.readdirSync(t3code).filter((f) => f !== "apps") : [];
    if (other.length) throw new Error(`${t3code} is not a T3 Code checkout and not empty. Pass another folder with --t3code.`);
    fs.mkdirSync(t3code, { recursive: true });
    run("git init --quiet", t3code);
    run("git config core.longpaths true", t3code);
    run('git sparse-checkout set --no-cone "/*" "!/.repos/"', t3code); // 300 MB of other projects' code
  } else {
    const theirs = foreignChanges(run("git status --porcelain -uall", t3code));
    if (theirs.length) throw new Error(`${t3code} has other changes (${theirs.slice(0, 3).join(", ")}). Commit them or pass another folder with --t3code.`);
    fs.rmSync(path.join(t3code, "apps/web/src/mnm"), { recursive: true, force: true });
    // Nothing to put back when an earlier try stopped before the first checkout.
    if (fs.existsSync(path.join(t3code, LAYOUT))) run(`git checkout --quiet -- ${LAYOUT}`, t3code);
  }
  run(`git fetch --quiet --depth 1 --filter=blob:none ${REPO} "${tag}:${tag}"`, t3code);
  run(`git checkout --quiet --detach "v${version}"`, t3code);
}

/** The panel built into T3 Code's source, next to the one in use. Takes minutes. */
export function build({ version, t3code, panel, into }) {
  getSource(version, t3code);
  const pnpm = readJson(path.join(t3code, "package.json"))?.packageManager?.split("+")[0] ?? "pnpm";
  run(`npx -y ${pnpm} install --frozen-lockfile --ignore-scripts --filter "@t3tools/web..."`, t3code);
  const work = at("t3-panel"); // has its own node_modules, which are kept for the next time
  for (const f of ["src", "t3"]) fs.rmSync(path.join(work, f), { recursive: true, force: true });
  for (const f of ["src", "t3", "package.json", "package-lock.json"]) fs.cpSync(path.join(panel, f), path.join(work, f), { recursive: true });
  run("npm ci --ignore-scripts --no-audit --no-fund", work);
  run(`node "${path.join(work, "t3/build.mjs")}" "${t3code}" "${into}"`);
}

/** Goes on after setup has ended. The server's log of what it does is the same one. */
function later() {
  const log = fs.openSync(logFile(), "a");
  spawn(process.execPath, [at("app/swarm/cli.mjs"), "finish"], { cwd: home(), detached: true, stdio: ["ignore", log, log], windowsHide: true }).unref();
  fs.closeSync(log);
}

/** One build at a time. A lock whose process is gone, or that is hours old, doesn't count. */
export function building() {
  const held = readJson(lockFile());
  if (!held || Date.now() - held.at > 2 * 3600000) return false;
  try { process.kill(held.pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

const PARTS = { find: findT3, quick, build, tools: getTools, later };

/** Makes a panel at once when there is none for this T3 Code yet. A full one for this version stays until the next is built. */
function ensurePanel({ version, resources }, t3code, parts) {
  const now = panelNow(), print = fingerprint(path.join(SRC, "panel")), dist = distOf(t3code);
  const same = now?.version === version && now.t3code === t3code && there(dist);
  if (same && (now.full || now.print === print)) return now.full && now.print === print ? "full" : now.full ? "old" : "quick";
  if (!parts.quick(resources, readText(path.join(SRC, "panel.html")), aside())) return null;
  place(aside(), dist);
  note({ version, print, t3code, full: false, ...(now?.pinned && { pinned: now.pinned }) });
  return "quick";
}

/** The part that takes minutes: the agents' tools and the full panel. Safe to repeat; does only what is missing. */
export async function finish(parts = PARTS) {
  if (building()) return false;
  fs.writeFileSync(lockFile(), JSON.stringify({ pid: process.pid, at: Date.now() }));
  try {
    const t3 = parts.find(), now = panelNow(), t3code = now?.t3code ?? at("t3code"), print = fingerprint(path.join(SRC, "panel"));
    const version = checkVersion(now?.pinned ?? t3.version);
    const have = ensurePanel({ ...t3, version }, t3code, parts);
    await parts.tools();
    if (have === "full") return true;
    try {
      parts.build({ version, t3code, panel: path.join(SRC, "panel"), into: aside() });
      place(aside(), distOf(t3code));
      note({ version, print, t3code, full: true, ...(now?.pinned && { pinned: now.pinned }) });
    } catch (e) {
      const before = panelNow(), tries = triesOf(before, version, print) + 1;
      if (have) note({ ...before, tried: `${version} ${print}`, tries, why: e.message.split("\n").slice(0, 3).join(" ") });
      throw e;
    }
    return true;
  } finally { fs.rmSync(lockFile(), { force: true }); }
}

/** For when T3 Code opens: a new T3 Code gets a new panel by itself, and a build that was cut short goes on. */
export function catchUp(parts = PARTS) {
  const now = panelNow();
  if (!now || building() || path.resolve(SRC) !== path.resolve(at("app/swarm"))) return false;
  const version = now.pinned ?? parts.find().version ?? now.version, print = fingerprint(path.join(SRC, "panel"));
  if (version === now.version && ((now.full && now.print === print) || triesOf(now, version, print) >= TRIES)) return false;
  parts.later();
  return true;
}

export async function setup(args, { install, ui, parts = PARTS }) {
  const flag = (name) => {
    const i = args.indexOf(name);
    if (i < 0) return null;
    if (!args[i + 1]) throw new Error(`${name} needs a value`);
    return args[i + 1];
  };
  const pinned = flag("--t3-version"), t3 = parts.find(), version = checkVersion(pinned ?? t3.version);
  const t3code = path.resolve(flag("--t3code") ?? panelNow()?.t3code ?? at("t3code"));
  // An update waits for everything, so that it can still go back to the version before.
  const wait = args.includes("--wait") || !!process.env.MNM_UPDATE;
  fs.mkdirSync(home(), { recursive: true });
  if (!building()) fs.writeFileSync(logFile(), "");

  console.log(`Adding MnM to T3 Code ${version}`);
  install();
  // The panel starts the server from here. npx may clean up the folder this runs from.
  const app = at("app"), top = path.join(SRC, "..");
  if (path.resolve(top) !== path.resolve(app)) {
    fs.rmSync(app, { recursive: true, force: true, maxRetries: 5 });
    for (const f of APP) fs.cpSync(path.join(top, f), path.join(app, f), { recursive: true });
  }
  const taught = teach();
  if (taught.length) console.log(`  These can now ask MnM for help: ${taught.map((a) => a.split("/")[0] === ".config" ? "opencode" : a.slice(1)).join(", ")}`);

  console.log("Making the panel (a few seconds)");
  const have = ensurePanel({ version, resources: pinned && pinned !== t3.version ? null : t3.resources }, t3code, parts);
  const { pinned: _, tried, tries, why, ...now } = have ? panelNow() : { version, print: "", t3code, full: false };
  note({ ...now, ...(pinned && { pinned }) });
  if (!have) console.log("  This T3 Code can't be copied, so the panel is built from source. That takes about 10 minutes.");
  if (wait || !have) await finish(parts);

  console.log("Starting the panel's server");
  await ui(["--background"]);
  if (!wait && have) {
    parts.later();
    if (have !== "full") console.log("The full panel is being built in the background (about 10 minutes). T3 Code's window refreshes once when it is there.");
  }
}

// ---- what only the user can do

/** What is left for the user, in order. Each is gone from the list as soon as it is done. */
export function stepsLeft() {
  const dist = distOf(panelNow()?.t3code ?? at("t3code")), left = [];
  const inPanel = trusted(dist), menu = process.platform === "darwin" ? "open the View menu" : "tap the Alt key and open the View menu";
  if (!inPanel) {
    left.push({ name: "panel", done: "The panel is in T3 Code.",
      text: `In T3 Code, ${menu}, then choose "Use Custom Frontend…". Paste this and click "Trust and Use":\n     ${shortPath(dist)}` });
  }
  if (!workflowsOn()) {
    left.push({ name: "workflows", done: "Workflows is on.",
      text: `${inPanel ? "In" : "The MnM panel is now on the right. In"} it, click "Show me the switch" and turn on Workflows. (It is under Settings > Labs.)` });
  }
  return left;
}

/** Prints the steps. `wait` stays until the user has done them, and says so for each. False when they took too long. */
export async function steps({ wait = false, left = stepsLeft, pause = 1000, patience = 30 * 60000 } = {}) {
  let now = left();
  if (!now.length) { console.log("MNM SWARM READY. Nothing left to do: type a job in the MnM panel in T3 Code."); return true; }
  console.log(`MNM SWARM READY, except for ${now.length === 1 ? "one step" : `${now.length} steps`} only the user can do:\n${now.map((s, i) => `  ${i + 1}. ${s.text}`).join("\n")}`);
  if (!wait) return false;
  console.log("\nWaiting for that. You can also close this; nothing else needs to run.");
  for (let t = 0; t < patience && now.length; t += pause) {
    await new Promise((r) => setTimeout(r, pause));
    const next = left();
    for (const s of now) if (!next.some((n) => n.name === s.name)) console.log(`  Done: ${s.done}`);
    now = next;
  }
  if (!now.length) console.log("All done. Type a job in the MnM panel in T3 Code.");
  return !now.length;
}
