// mnm swarm doctor: is MnM ready, which commit is installed, what works, what doesn't, and the one thing to do about each. Changes nothing.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { findT3 } from "./frontend.mjs";
import { home, t3Home } from "../mnm/basics/config.mjs";
import { checkExtras } from "../mnm/computer/extras.mjs";
import { readJson } from "../mnm/basics/files.mjs";
import { serviceInstalled } from "../mnm/computer/service.mjs";
import { aside, exists, installed, owedNote, reloadSeen } from "./update.mjs";
import { building, checkVersion, distOf, panelNow, stepsLeft, TRIES } from "./setup.mjs";

const SETUP = "Run: npx -y github:8bitgfx/mnm";
const hasGit = () => { try { execFileSync("git", ["--version"], { stdio: "ignore", windowsHide: true }); return true; } catch { return false; } };

/** [{ ok, what, fix }]. ok is null for something that will sort itself out. */
export async function look({ t3 = findT3(), git = hasGit(), alive } = {}) {
  const out = [], add = (ok, what, fix) => out.push({ ok, what, ...(!ok && fix && { fix }) });
  try { add(true, `T3 Code ${checkVersion(t3.version)}`); } catch (e) { add(false, "T3 Code", e.message); return out; }
  add(git, "git", "Install it from https://git-scm.com/downloads. MnM keeps each job on its own branch.");
  const flow = path.join(process.env.T3CODE_WORKFLOWS || path.join(t3Home(), "workflows"), "mnm-swarm.ts");
  add(fs.existsSync(flow), "MnM is one of T3 Code's workflows", SETUP);
  if (owedNote()) add(null, owedNote(), "Nothing to do. Runs go on meanwhile with the version they have.");
  const now = panelNow(), dist = now && distOf(now.t3code);
  if (!now || !fs.existsSync(path.join(dist, "index.html"))) add(false, "The panel", SETUP);
  else if (now.version !== t3.version && !now.pinned) add(null, `The panel was made for T3 Code ${now.version}`, "Restart T3 Code and it is made again. If it isn't: npx -y github:8bitgfx/mnm");
  else if (exists(aside(), "index.html")) add(null, `The panel works (${dist}), and a newer one is ready`, "It comes in by itself when you pause in T3 Code, or click \"Show it now\" in the panel. No restart needed.");
  else if (reloadSeen() === false) add(null, `A new panel is in place (${dist}), but T3 Code's window hasn't loaded it yet`, "Restart T3 Code to see it.");
  else if (now.full && now.tries) add(null, `The panel works (${dist}), but it is an older one, because the new one couldn't be built: ${now.why}`, `You can leave it like this: everything else is up to date. To try again: ${SETUP.slice(5)}`);
  else if (now.full) add(true, `The panel (${dist})`);
  else if (building()) add(null, `The panel works (${dist}). The full one is still being built`, "Nothing to do. It takes about 10 minutes.");
  else if (now.tries >= TRIES) add(null, `The panel works (${dist}), but the full one couldn't be built: ${now.why}`, `You can leave it like this: only what an AI is doing right now is missing, and MnM doesn't start by itself. To try again: ${SETUP.slice(5)}`);
  else add(null, `The panel works (${dist}). The full one isn't built yet`, SETUP);
  alive ??= await (await import("./server.mjs")).healthy();
  add(alive, "The panel's server", "Run: npx -y github:8bitgfx/mnm swarm ui --background");
  if (!serviceInstalled()) add(null, "Server autostart isn't set up", SETUP);
  else add(true, "Server autostart");
  const toolsState = readJson(path.join(home(), "tools", "ready.json"));
  if (!toolsState) add(null, "Agent helper tools", "Not downloaded yet. Run: npx -y github:8bitgfx/mnm swarm tools");
  else if (toolsState.missing?.length) add(null, `Agent helper tools missing: ${toolsState.missing.join(", ")}`, "Run: npx -y github:8bitgfx/mnm swarm tools");
  else add(true, "Agent helper tools");
  const extras = checkExtras();
  if (extras.workmaxxing.ok) add(true, "Workmaxxing");
  else add(null, "Workmaxxing", "Optional: run npx -y github:8bitgfx/mnm swarm tools (or pip install git+https://github.com/8bitgfx/Workmaxxing.git)");
  if (extras.fastsh.supported) {
    const reg = Object.entries(extras.fastsh.mcp).filter(([, on]) => on).map(([k]) => k);
    if (extras.fastsh.ok) add(true, `fastsh MCP${reg.length ? ` (${reg.join(", ")})` : " (installed, not yet registered)"}`);
    else add(null, "fastsh MCP (Windows shell accelerator)", "Run: npx -y github:8bitgfx/mnm swarm tools");
  }
  for (const s of stepsLeft()) add(false, s.name === "panel" ? "T3 Code shows the panel" : "Workflows is on in T3 Code", s.text);
  return out;
}

/** One line: ready or not, and the commit that is installed. */
export function verdict(all, have = installed()) {
  const todo = all.filter((x) => x.ok === false).length;
  const which = have?.commit ? `commit ${have.commit}${have.clean ? "" : ", with changes of its own"}` : "which commit is installed isn't known";
  return `${todo ? `MNM SWARM NOT READY: ${todo} to fix` : "MNM SWARM READY"} (${which})`;
}

export async function report(found) {
  const all = found ?? await look();
  console.log(verdict(all));
  for (const { ok, what, fix } of all) console.log(`[${ok ? "ok  " : ok === null ? "info" : "fix "}] ${what}${fix ? `\n       ${fix}` : ""}`);
  if (all.some((x) => x.ok === false)) process.exitCode = 1;
}
