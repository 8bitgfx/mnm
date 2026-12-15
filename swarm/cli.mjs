// mnm swarm setup | install | uninstall | models | start | notes | ui
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { home, loadConfig } from "./mnm/config.mjs";
import * as N from "./mnm/notes.mjs";
import { readModels } from "./mnm/providers.mjs";
import { menu, rank } from "./mnm/router.mjs";
import { credits, loadAA, readRecord } from "./mnm/scores.mjs";
import { t3 } from "./mnm/t3.mjs";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const T3 = process.env.T3CODE_HOME || path.join(os.homedir(), ".t3");
const DIR = process.env.T3CODE_WORKFLOWS || path.join(T3, "workflows");

function install() {
  fs.mkdirSync(path.join(DIR, "mnm"), { recursive: true });
  // Helpers first: T3 loads the workflow file as soon as it appears.
  for (const f of fs.readdirSync(path.join(SRC, "mnm"))) fs.copyFileSync(path.join(SRC, "mnm", f), path.join(DIR, "mnm", f));
  fs.copyFileSync(path.join(SRC, "../skills/mnm/scripts/vault.py"), path.join(DIR, "mnm", "vault.py"));
  fs.copyFileSync(path.join(SRC, "mnm-swarm.ts"), path.join(DIR, "mnm-swarm.ts"));
  console.log(`MNM SWARM INSTALLED (${DIR})`);
}

function uninstall() {
  fs.rmSync(path.join(DIR, "mnm-swarm.ts"), { force: true });
  fs.rmSync(path.join(DIR, "mnm"), { recursive: true, force: true });
  console.log("MNM SWARM REMOVED");
}

async function models() {
  const config = loadConfig(), all = readModels(), aa = await loadAA(), record = readRecord();
  for (const [role, difficulty] of [["council"], ["manager"], ["worker", "easy"], ["worker", "medium"], ["worker", "hard"]]) {
    console.log(`\n${role}${difficulty ? `, ${difficulty} jobs` : ""}`);
    console.log(menu(rank({ role, difficulty, config, models: all, aa, record })) || "  none available");
  }
  console.log(Object.keys(aa).length ? `\nBenchmarks: ${credits().join("; ")}` : "\nNo benchmark data. Add a free Artificial Analysis key named AA_API_KEY.");
}

const PARTS = { questions: { ask: false }, debate: { council: { debate: false } }, tests: { harshTests: false }, checks: { laneReview: false }, review: { review: false }, score: { improve: false }, free: { freeModels: false } };

async function start(args) {
  const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const [, v] = args.splice(i, 2); if (!v) throw new Error(`${name} needs a value`); return v; };
  const project = path.resolve(flag("--project") ?? ".");
  const only = flag("--models"), without = flag("--without"), size = flag("--size"), off = flag("--off")?.split(",").map((x) => x.trim()) ?? [];
  const odd = off.find((x) => !PARTS[x]);
  if (odd) throw new Error(`--off doesn't know "${odd}". It takes ${Object.keys(PARTS).join(", ")}`);
  const picked = Object.assign({}, ...off.map((x) => PARTS[x]), only && { only: only.split(",").map((x) => x.trim()) }, size && { size },
    without && { off: [...loadConfig().off, ...without.split(",").map((x) => x.trim())] });
  const options = Object.keys(picked).length ? (await import("./server.mjs")).runOptions(picked) : undefined;
  const goal = args.join(" ").trim() || (process.stdin.isTTY ? "" : fs.readFileSync(0, "utf8").trim());
  if (!goal) throw new Error('Say what to build: mnm swarm start "<goal>" [--project <folder>] | ui [--port <n>] [--background]');
  process.stdout.write(t3(["workflow", "start", "mnm-swarm", "--key", `mnm-${Date.now()}`, "--input", JSON.stringify({ project, goal, options })]));
  console.log("Follow it in T3 Code: command palette > Open workflows.");
}

/** What earlier runs noted about a project. */
function notes(args) {
  const i = args.indexOf("--forget"), id = i >= 0 ? args.splice(i, 2)[1] : null;
  const root = path.resolve(execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: args[0] ?? ".", encoding: "utf8" }).trim());
  const book = N.all(root);
  if (id) {
    if (!book.some((n) => n.id === id)) throw new Error(`No note ${id}`);
    N.forget(root, id, "the user removed it");
    return console.log(`FORGOTTEN ${id}`);
  }
  for (const n of book) console.log(`${n.id}  ${N.KINDS[n.kind]}${n.proven ? "" : " (unchecked)"}: ${n.text}${n.why ? ` Why: ${n.why}` : ""}`);
  console.log(book.length ? `\n${N.bookFile(root)}` : "No notes yet. Runs write them.");
}

/** The panel's server. Says so and stops when one is already running. */
async function ui(args) {
  const at = args.indexOf("--port");
  const port = Number(at >= 0 ? args[at + 1] : 47821);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("--port needs a number from 1 to 65535");
  const { healthy, retire, startServer } = await import("./server.mjs");
  const url = `http://127.0.0.1:${port}`;
  if (!(await retire(port))) throw new Error(`An older panel server is still running on ${url}. Stop it (or restart the computer), then run this again.`);
  if (await healthy(port)) return console.log(`MNM SWARM PANEL SERVER ALREADY RUNNING (${url})`);
  if (args.includes("--background")) {
    fs.mkdirSync(home(), { recursive: true });
    const log = fs.openSync(path.join(home(), "server.log"), "w"); // says why, if it ever stops
    spawn(process.execPath, [path.join(SRC, "server.mjs"), "--port", String(port)], { cwd: home(), detached: true, stdio: ["ignore", log, log], windowsHide: true }).unref();
    for (let i = 0; i < 30; i++) { if (await healthy(port)) return console.log(`MNM SWARM PANEL SERVER STARTED (${url})`); await new Promise((r) => setTimeout(r, 100)); }
    throw new Error(`The server did not come up on ${url}. Run "mnm swarm ui" to see why.`);
  }
  await startServer(port);
  console.log(`MNM SWARM PANEL SERVER (${url}). Ctrl+C stops it.`);
}

const [cmd, ...rest] = process.argv.slice(2).filter((a, i) => !(i === 0 && a === "swarm"));
try {
  if (cmd === "setup") await (await import("./setup.mjs")).setup(rest, { install, ui });
  else if (cmd === "install") { install(); console.log("Turn on Settings > Labs > Workflows in T3 Code. After an update, restart T3 Code to load the new helpers.\nThe panel: mnm swarm setup puts it inside T3 Code, mnm swarm ui --background serves it on http://127.0.0.1:47821"); }
  else if (cmd === "uninstall") uninstall();
  else if (cmd === "tools") { const r = await (await import("./mnm/tools.mjs")).getTools(); console.log(`MNM SWARM TOOLS READY: ${r.tools.map((t) => t.name).join(", ") || "none"}${r.missing.length ? `\nCould not run here: ${r.missing.join(", ")}` : ""}`); }
  else if (cmd === "models") await models();
  else if (cmd === "start") await start(rest);
  else if (cmd === "notes") notes(rest);
  else if (cmd === "ui") await ui(rest);
  else { console.log('mnm swarm setup [--t3code <folder>] [--t3-version <version>] | install | uninstall | models | tools | start "<goal>" [--project <folder>] [--models a,b] [--without c] [--off tests,debate] [--size small] | notes [<folder>] [--forget <id>] | ui [--port <n>] [--background]'); process.exitCode = cmd ? 2 : 0; }
} catch (e) { console.error(`mnm swarm: ${(e.stderr || e.message).toString().trim()}`); process.exit(1); }
