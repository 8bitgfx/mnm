// mnm swarm setup: everything that needs no person, in seconds and safe to run again. `steps` is what only the user can do.
// The slow part, building the full panel from T3 Code's source, goes on in the background (`finish`).
import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findT3, quick, trusted } from "./frontend.mjs";
import { home, newFile } from "../mnm/basics/config.mjs";
import { jsonLines, readJson, readText } from "../mnm/basics/files.mjs";
import { all as improvements } from "../mnm/improve/improve.mjs";
import { runFile } from "../mnm/run/runs.mjs";
import { AGENTS, hookUp, unhook } from "../mnm/contact/hookup.mjs";
import { dropSkills } from "../mnm/mods/skills.mjs";
import { putSkills } from "../mnm/mods/store.mjs";
import { shared } from "../panel/t3/shared.mjs";
import { installService, removeService, spawnDetached } from "../mnm/computer/service.mjs";
import { t3Async, workflowsOn } from "../mnm/basics/t3.mjs";
import { getTools } from "../mnm/computer/tools.mjs";
import { clear } from "../mnm/computer/versions.mjs";
import * as U from "./update.mjs";

const SRC = fileURLToPath(new URL("../", import.meta.url));
const REPO = "https://github.com/pingdotgg/t3code";
const OLDEST = [0, 1, 16]; // the first T3 Code with View > Use Custom Frontend
const LAYOUT = "apps/web/src/components/AppSidebarLayout.tsx";
/** What the panel needs to start the server later, when the folder this runs from may be gone. Folders are copied whole. */
const APP = [
  "package.json", "swarm/cli.mjs", "swarm/app", "swarm/mnm-swarm.ts", "swarm/SKILL.md", "swarm/BUILD.md", "swarm/panel.html", "swarm/mnm",
  "swarm/panel/src", "swarm/panel/t3", "swarm/panel/package.json", "swarm/panel/package-lock.json", // to build the full panel later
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
/**
 * The newest panel, in place or waiting (U.aside): { version, print, t3code, full, pinned }.
 * When the full one failed there is { tried, tries, why }. Older setups only made full ones and didn't say so.
 */
export const panelNow = () => { const p = readJson(stampFile()); return p && { full: true, ...p }; };
const note = ({ pinned, ...p }) => fs.writeFileSync(stampFile(), JSON.stringify({ ...p, ...(pinned && { pinned }) }, null, 2));
export const distOf = (t3code) => path.join(t3code, "apps/web/dist");
const there = (dist) => fs.existsSync(path.join(dist, "index.html"));
/** How often the full panel may fail before MnM stays with the quick one. A new T3 Code or MnM starts again from zero. */
export const TRIES = 2;
const triesOf = (now, version, print) => (now?.tried === `${version} ${print}` ? now.tries : 0);

/** Changes in the checkout that are not the panel's own. */
export const foreignChanges = (status) => status.split("\n").map((l) => l.slice(3).trim())
  .filter((f) => f && f !== LAYOUT && !f.startsWith("apps/web/src/mnm/") && f !== "apps/web/vite.mnm.config.ts");

/** Tells every agent how to hand work to MnM, with the command as it is on this computer. */
export function teach(user = os.homedir(), app = path.join(home(), "app")) {
  const command = `node "${path.join(app, "swarm/cli.mjs").replace(/\\/g, "/")}"`;
  const found = AGENTS.filter((a) => fs.existsSync(path.join(user, a)));
  for (const a of found) {
    const to = path.join(user, a, "skills/mnm-swarm");
    fs.mkdirSync(to, { recursive: true });
    for (const f of ["SKILL.md", "BUILD.md"]) fs.writeFileSync(path.join(to, f), readText(path.join(SRC, f)).replaceAll("{{MNM}}", command));
  }
  return found;
}

/** Takes MnM off this computer: the workflow, the agents' skill, the server and the installed copy, which would bring the rest back. */
export async function remove(workflows, { user = os.homedir(), port, t3 = t3Async } = {}) {
  const { lock, unlock } = await import("./update.mjs");
  if (!lock()) throw new Error("MnM is busy with an update. Try again in a few minutes.");
  try {
    await (await import("./server.mjs")).retire(port, { any: true });
    // T3 owns the workflow and can retry a failed test long after the local server exits.
    for (const { state, fix } of improvements()) {
      if (state !== "fixing" || !fix?.id || !fix.run) continue;
      if (jsonLines(readText(runFile(fix.run))).some((e) => e.type === "end")) continue;
      try { await t3(["workflow", "cancel", fix.id, "--reason", "MnM was uninstalled"], { timeout: 10000 }); }
      catch (e) { console.warn(`Could not cancel MnM improvement ${fix.id}. Check its status in T3 Code. ${e.message}`); }
    }
    const gone = (at) => fs.rmSync(at, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    clear(workflows);
    U.owe(null);
    for (const a of AGENTS) gone(path.join(user, a, "skills/mnm-swarm"));
    dropSkills(null, user); // the mods themselves stay, like the runs
    unhook(user);
    removeService({ user });
    gone(path.join(home(), "app"));
  } finally { unlock(); }
}

function fingerprint(dir) {
  const hash = crypto.createHash("sha256");
  for (const sub of ["src", "t3", "package-lock.json"]) {
    const at = path.join(dir, sub);
    const files = fs.statSync(at).isDirectory() ? fs.readdirSync(at).sort().map((f) => path.join(at, f)) : [at];
    for (const f of files) hash.update(path.basename(f)).update(fs.readFileSync(f));
  }
  for (const f of shared(path.join(dir, "src"))) hash.update(f).update(fs.readFileSync(path.join(dir, "../mnm", f)));
  return hash.digest("hex").slice(0, 16);
}

/** Runs one command. What it says goes to the log; when it fails, the end of that is in the error. */
const runner = (exec) => (cmd, cwd) => {
  try {
    const out = exec(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, windowsHide: true });
    fs.appendFileSync(logFile(), `> ${cmd}\n${out}\n`);
    return out;
  } catch (e) {
    const out = `${e.stdout ?? ""}${e.stderr ?? ""}` || e.message;
    fs.appendFileSync(logFile(), `> ${cmd}\n${out}\n`);
    throw new Error(`"${cmd}" failed:\n${out.trim().split("\n").slice(-15).join("\n")}\nFull log: ${logFile()}. It is safe to fix this and run setup again.`);
  }
};

/** Throws when this folder is somebody's own work. It may already hold the quick panel, in apps/web/dist, which git ignores. */
function checkFolder(t3code, run) {
  if (!fs.existsSync(path.join(t3code, ".git"))) {
    const other = fs.existsSync(t3code) ? fs.readdirSync(t3code).filter((f) => f !== "apps") : [];
    if (other.length) throw new Error(`${t3code} is not a T3 Code checkout and not empty. Pass another folder with --t3code.`);
    return;
  }
  const theirs = foreignChanges(run("git status --porcelain -uall", t3code));
  if (theirs.length) throw new Error(`${t3code} has other changes (${theirs.slice(0, 3).join(", ")}). Commit them or pass another folder with --t3code.`);
}

/** The panel built into T3 Code's source, in a folder of its own. Takes minutes. */
export function build({ version, t3code, into, exec }) {
  const run = runner(exec), tag = `refs/tags/v${version}`, panel = path.join(SRC, "panel");
  checkFolder(t3code, run);
  if (!fs.existsSync(path.join(t3code, ".git"))) {
    fs.mkdirSync(t3code, { recursive: true });
    run("git init --quiet", t3code); // not a clone: that wants an empty folder
    run("git config core.longpaths true", t3code);
  } else {
    fs.rmSync(path.join(t3code, "apps/web/src/mnm"), { recursive: true, force: true });
    // Nothing to put back when an earlier try stopped before the first checkout.
    if (fs.existsSync(path.join(t3code, LAYOUT))) run(`git checkout --quiet -- ${LAYOUT}`, t3code);
  }
  run(`git fetch --quiet --depth 1 ${REPO} "${tag}:${tag}"`, t3code);
  run(`git checkout --quiet --detach "v${version}"`, t3code);
  const pnpm = readJson(path.join(t3code, "package.json"))?.packageManager?.split("+")[0] ?? "pnpm";
  run(`npx -y ${pnpm} install --frozen-lockfile --ignore-scripts --filter "@t3tools/web..."`, t3code);
  const work = at("t3-panel"); // a copy, because npx may clean up the folder this runs from. Its node_modules are kept
  for (const f of ["src", "t3", "mnm"]) fs.rmSync(path.join(work, f), { recursive: true, force: true });
  for (const f of ["src", "t3", "package.json", "package-lock.json"]) fs.cpSync(path.join(panel, f), path.join(work, f), { recursive: true });
  // What the panel shares with the swarm comes along beside it.
  for (const f of shared(path.join(panel, "src"))) fs.cpSync(path.join(panel, "../mnm", f), path.join(work, "mnm", f));
  run("npm ci --ignore-scripts --no-audit --no-fund", work);
  fs.rmSync(into, { recursive: true, force: true });
  run(`node "${path.join(work, "t3/build.mjs")}" "${t3code}" "${into}"`);
}

/** Goes on after setup has ended, in the installed copy, and writes to the same log. */
function later() {
  spawnDetached(process.execPath, [at("app/swarm/cli.mjs"), "finish"], { cwd: home(), log: logFile() });
}

/** One build at a time. A lock whose process is gone, or that is hours old, doesn't count. Not U.lock: setup itself can run meanwhile. */
export function building() {
  const held = readJson(lockFile());
  if (!held || Date.now() - held.at > 2 * 3600000) return false;
  try { process.kill(held.pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

/** What setup does to the world. Tests replace these, and `start`, which runs the installed app. */
const REAL = { inTheWay: U.inTheWay, find: findT3, quick, build, later, exec: execSync, tools: getTools };
const print = () => fingerprint(path.join(SRC, "panel"));

/** Is the newest panel made for this T3 Code and this MnM? "full", "quick", "old" (a full one of an earlier MnM: still works) or null. */
function have(version, t3code) {
  const now = panelNow();
  if (now?.version !== version || now.t3code !== t3code || !(there(distOf(t3code)) || there(U.aside()))) return null;
  return now.print === print() ? (now.full ? "full" : "quick") : now.full ? "old" : null;
}
const makeQuick = (io, resources, into) => io.quick(resources, readText(path.join(SRC, "panel.html")), into);
/** The full panel couldn't be built: counts it, so that it isn't tried for ever, and keeps why. */
function failed(version, print, e) {
  const now = panelNow();
  if (now) note({ ...now, tried: `${version} ${print}`, tries: triesOf(now, version, print) + 1, why: e.message.split("\n").slice(0, 3).join(" ") });
}
/** Hands over a finished panel. T3 Code's window reloads when it goes in its place, so only `show` puts it there at once; else it waits for a pause. */
async function handOver(from, stamp, show) {
  fs.rmSync(U.aside(), { recursive: true, force: true, maxRetries: 5 });
  await U.move(from, U.aside());
  note(stamp);
  if (show) U.showPanel();
  else U.showSafely(trusted(distOf(stamp.t3code)));
}

/** The part that takes minutes: the agents' tools and the full panel. Safe to repeat; does only what is missing. */
export async function finish({ byHand = false, ...how } = {}) {
  const io = { ...REAL, ...how };
  while (byHand && building()) await new Promise((r) => setTimeout(r, 2000));
  if (building()) return false;
  fs.writeFileSync(lockFile(), JSON.stringify({ pid: process.pid, at: Date.now() }));
  let stale = false;
  try {
    const t3 = io.find(), t3code = panelNow()?.t3code ?? at("t3code"), pinned = panelNow()?.pinned, version = checkVersion(pinned ?? t3.version), ours = print();
    // T3 Code was updated and has just opened: the old panel doesn't fit it, so a quick one takes its place at once.
    if (!have(version, t3code) && makeQuick(io, t3.version === version ? t3.resources : null, at("t3-quick"))) {
      await handOver(at("t3-quick"), { version, print: ours, t3code, full: false, pinned }, true);
    }
    await io.tools();
    if (have(version, t3code) === "full") return true;
    try { io.build({ version, t3code, into: at("t3-built"), exec: io.exec }); } catch (e) { failed(version, ours, e); throw e; }
    stale = print() !== ours; // MnM was updated meanwhile, so this is yesterday's panel
    // Even by hand, or right after the first setup: the user may be typing in T3 Code while this is built.
    if (!stale) await handOver(at("t3-built"), { version, print: ours, t3code, full: true, pinned }, false);
    return true;
  } finally {
    fs.rmSync(lockFile(), { force: true });
    if (stale) io.later();
  }
}

/** For when T3 Code opens: a new T3 Code gets a new panel by itself, and a build that was cut short goes on. */
export function catchUp(how = {}) {
  const io = { ...REAL, ...how }, now = panelNow();
  if (!now || U.updating() || U.locked() || building() || path.resolve(SRC) !== path.resolve(at("app/swarm"))) return false;
  const version = now.pinned ?? io.find().version ?? now.version;
  if (have(version, now.t3code) === "full" || triesOf(now, version, print()) >= TRIES) return false;
  io.later();
  return true;
}

/** For the server, which runs from the start of the computer: T3 Code updates itself, and the panel follows within a minute. Asks no AI. */
export function followT3({ every = 60000, go = catchUp } = {}) {
  const look = () => { try { go(); } catch {} }; // T3 Code is being replaced right now: the next look is soon enough
  return setInterval(look, every).unref();
}

/** `how` is { install, start } and whatever of REAL should be something else. */
/** Marks an install on a computer that never had MnM: only there does Auto count without having been chosen (`sending` in config.mjs). */
export function newHere() {
  if (U.updating() || ["app", "swarm.json", "runs", "improve.jsonl"].some((f) => fs.existsSync(at(f)))) return;
  fs.mkdirSync(home(), { recursive: true });
  if (!fs.existsSync(newFile())) fs.writeFileSync(newFile(), JSON.stringify({ at: new Date().toISOString() }));
}

export async function setup(args, how) {
  newHere(); // before anything of MnM is there
  if (U.updating()) return put(args, how); // the update holds the lock
  if (!U.lock()) throw new Error("MnM is updating itself right now. Run this again in a few minutes.");
  let rest;
  try { rest = await put(args, how); } finally { U.unlock(); }
  await rest();
}

/** Makes first and replaces last, so that the version that is there keeps working when something fails. Returns what can wait until the lock is gone. */
async function put(args, how) {
  const io = { ...REAL, ...how }, flag = (name) => {
    const i = args.indexOf(name);
    if (i < 0) return null;
    if (!args[i + 1]) throw new Error(`${name} needs a value`);
    return args[i + 1];
  };
  const busy = () => { process.exitCode = U.BUSY; return () => {}; };
  if (U.updating() && building()) return busy();
  const old = panelNow(), pinned = flag("--t3-version") ?? (U.updating() ? old?.pinned : null);
  const t3 = io.find(), version = checkVersion(pinned ?? t3.version), t3code = path.resolve(flag("--t3code") ?? old?.t3code ?? at("t3code"));
  fs.mkdirSync(home(), { recursive: true });
  if (!building()) fs.writeFileSync(logFile(), "");
  checkFolder(t3code, runner(io.exec));

  console.log(`Adding MnM to T3 Code ${version}`);
  const stamp = { version, print: print(), t3code, pinned }, is = have(version, t3code);
  let made = null, unbuilt = null;
  if (U.updating()) {
    // An update makes the kind of panel that is there. Who has the quick one may not be able to build the full one.
    if (is !== "full" && is !== "quick") {
      if (old?.full === false && makeQuick(io, t3.version === version ? t3.resources : null, at("t3-quick"))) made = { from: at("t3-quick"), full: false };
      else {
        try { io.build({ version, t3code, into: at("t3-built"), exec: io.exec }); made = { from: at("t3-built"), full: true }; } catch (e) {
          // Only the panel is in the way, such as when Windows blocks a tool that builds it. The one that is there stays if it fits this T3 Code, else a quick one does.
          if (is !== "old") {
            if (!makeQuick(io, t3.version === version ? t3.resources : null, at("t3-quick"))) throw e;
            made = { from: at("t3-quick"), full: false };
          }
          unbuilt = e;
        }
      }
    }
    await io.tools();
  } else if (!is && makeQuick(io, t3.version === version ? t3.resources : null, at("t3-quick"))) made = { from: at("t3-quick"), full: false };

  // The panel starts the server from here. npx may clean up the folder this runs from.
  const app = at("app"), top = path.join(SRC, "..");
  const from = U.updating() ? { commit: process.env.MNM_UPDATE, clean: true, repo: U.repoOf(U.installed()) } : await U.sourceOf(top);
  // While a job runs its tests, an update leaves the workflow for later (U.land): T3 Code would start those tests again. All else goes in now.
  const later = U.updating() && await io.inTheWay(), was = U.owed()?.commit ?? null;
  await U.swap(app, {
    async workflow() {
      if (later) { U.owe(process.env.MNM_UPDATE); return () => U.owe(was); }
      const back = await io.install();
      U.owe(null);
      return typeof back === "function" ? () => { back(); U.owe(was); } : back;
    },
    run: io.start,
    fill(to) {
      for (const f of path.resolve(top) === path.resolve(app) ? fs.readdirSync(app) : APP) fs.cpSync(path.join(top, f), path.join(to, f), { recursive: true });
      if (path.resolve(top) !== path.resolve(app)) fs.writeFileSync(path.join(to, "installed.json"), JSON.stringify(from, null, 2));
    },
  });
  const taught = teach();
  if (taught.length) console.log(`  These can now ask MnM for help: ${taught.map((a) => a.split("/")[0] === ".config" ? "opencode" : a.slice(1)).join(", ")}`);
  try { putSkills(); } catch (e) { console.error(`The skills of your mods weren't added: ${e.message}`); }
  // The first time a chat names MnM, its agent is told to load the skill. Never stands in the way of the rest of setup.
  try { for (const n of hookUp(os.homedir(), path.join(app, "swarm/mnm/contact/mention.mjs"))) console.log(`  ${n}`); } catch (e) { console.error(`MnM's prompt hook wasn't added: ${e.message}`); }
  // Start the local panel server at login so the panel stays live without manual restarts.
  try { if (installService({ app }).installed) console.log("  MnM server autostart is on"); } catch (e) { console.error(`MnM's autostart entry wasn't added: ${e.message}`); }

  if (made) await handOver(made.from, { ...stamp, full: made.full }, false);
  else if (is) {
    const { tried, tries, why, ...now } = panelNow(); // asked by hand, so a full panel that failed gets another chance
    if (!U.updating()) note({ ...now, pinned });
  } else note({ ...stamp, print: "", full: false });
  if (!U.updating()) U.showSafely(trusted(distOf(t3code)));
  if (unbuilt) {
    failed(version, stamp.print, unbuilt);
    console.log(`The full panel couldn't be built, so ${made ? "you get the quick one" : "the one you have stays"}. Everything else is updated.`);
  }
  U.settled();
  if (U.updating()) return;

  const now = have(version, t3code), byHand = args.includes("--wait") || !now;
  console.log(`  Custom frontend: ${distOf(t3code)}`);
  if (!now) console.log("This T3 Code can't be copied, so the panel is built from source. That takes about 10 minutes.");
  else if (now !== "full") console.log(byHand ? "Building the full panel (about 10 minutes)" : `The full panel is being built in the background. Keep the computer on for about 10 minutes.${now === "quick" ? " T3 Code's window refreshes once when it is there and you pause." : " It comes in by itself when you pause in T3 Code."}`);
  return byHand ? () => finish({ ...how, byHand }) : io.later;
}

// ---- what only the user can do

/** The one step that is next for the user, as a list, or an empty one. The panel itself asks for all that comes after it is open. */
export function stepsLeft() {
  const dist = distOf(panelNow()?.t3code ?? at("t3code")), menu = process.platform === "darwin" ? "open the View menu" : "tap the Alt key and open the View menu";
  if (!trusted(dist)) {
    return [{ name: "panel", done: "The MnM panel is open, on the right in T3 Code. It asks you the rest.",
      text: `In T3 Code, ${menu}, then choose "Use Custom Frontend…". Paste this and click "Trust and Use":\n     ${dist}\n     The MnM panel opens on the right and asks the rest.` }];
  }
  if (workflowsOn()) return [];
  return [{ name: "workflows", done: "Workflows is on.", text: 'In the MnM panel in T3 Code, click "Show me the switch" and turn on Workflows. (It is under Settings > Labs.)' }];
}

/** Prints what is left. `wait` stays until the user has done it. False when they took too long. */
export async function steps({ wait = false, left = stepsLeft, pause = 1000, patience = 30 * 60000 } = {}) {
  const [step] = left();
  if (!step) { console.log("MNM SWARM READY. Nothing left to do: type a job in the MnM panel in T3 Code."); return true; }
  console.log(`MNM SWARM READY, except for one step only the user can do:\n  ${step.text}`);
  if (!wait) return false;
  console.log("\nWaiting for that. You can also close this; nothing else needs to run.");
  for (let t = 0; t < patience; t += pause) {
    await new Promise((r) => setTimeout(r, pause));
    if (left()[0]?.name !== step.name) { console.log(`Done. ${step.done}`); return true; }
  }
  return false;
}
