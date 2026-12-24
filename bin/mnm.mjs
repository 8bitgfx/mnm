#!/usr/bin/env node
/**
 * MnM (Make No Mistake) - the `mnm` command. Without arguments it sets up the team of AIs (bin/setup.mjs).
 * The research skill of older versions is gone: setup and `uninstall` take away what it left (its copies, hooks and MCP server).
 *
 * Usage:
 *   npx -y github:8bitgfx/MNM-Singularity
 *   npx -y github:8bitgfx/MNM-Singularity doctor
 *   npx -y github:8bitgfx/MNM-Singularity uninstall [--agent <name|all>] [--dry-run]
 *   npx -y github:8bitgfx/MNM-Singularity swarm ...
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { everything, swarm } from "./setup.mjs";

const HOME = os.homedir();
const CLI = "npx -y github:8bitgfx/MNM-Singularity";

// ---- what the old research skill left behind

function findAntigravityT3Dirs() {
  const base = path.join(HOME, ".t3", "userdata", "providers", "antigravity");
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(base, e.name, "config")))
    .map((e) => path.join(base, e.name, "config", "skills", "mnm"));
}

/** Where the skill was copied to, per agent. */
const HOSTS = {
  "claude-code": { label: "Claude Code", targets: () => [path.join(HOME, ".claude", "skills", "mnm")] },
  codex: { label: "Codex", targets: () => [path.join(HOME, ".codex", "skills", "mnm")] },
  antigravity: { label: "Antigravity", targets: () => [...new Set([path.join(HOME, ".gemini", "config", "skills", "mnm"), ...findAntigravityT3Dirs()])] },
  gemini: { label: "Gemini CLI", targets: () => [path.join(HOME, ".gemini", "skills", "mnm")] },
  cursor: { label: "Cursor", targets: () => [path.join(HOME, ".cursor", "skills", "mnm")] },
  opencode: { label: "OpenCode", targets: () => [path.join(HOME, ".config", "opencode", "skills", "mnm")] },
};

const readText = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; }
}
/** Its guard hooks ran `guard.py`, its MCP server `mcp_server.py` (or `mnm.mjs mcp`, for the plugin). */
const isSkillServer = (s) => /mcp_server\.py|mnm\.mjs"?\s*,?\s*"?mcp\b/.test(JSON.stringify(s ?? ""));

/** Where it put its guard hooks and its MCP server, per agent. */
const ENFORCE = {
  "claude-code": {
    settings: () => path.join(HOME, ".claude", "settings.json"),
    mcpFound: () => isSkillServer(readJson(path.join(HOME, ".claude.json")).mcpServers?.mnm),
    mcpRemove: () => ["claude", ["mcp", "remove", "--scope", "user", "mnm"]],
  },
  codex: {
    settings: () => path.join(HOME, ".codex", "hooks.json"),
    mcpFound: () => /\[mcp_servers\.mnm\][^[]*mcp_server\.py/.test(readText(path.join(HOME, ".codex", "config.toml"))),
    mcpRemove: () => ["codex", ["mcp", "remove", "mnm"]],
  },
  gemini: { settings: () => path.join(HOME, ".gemini", "settings.json"), mcpFound: () => false },
};

const isMnmHook = (h) => typeof h?.command === "string" && h.command.includes("guard.py") && /mnm/i.test(h.command);
const hasMnmHooks = (obj) => Object.values(obj.hooks || {}).some((groups) => (groups || []).some((g) => (g.hooks || []).some(isMnmHook)));

function stripMnmHooks(obj) {
  for (const ev of Object.keys(obj.hooks || {})) {
    obj.hooks[ev] = (obj.hooks[ev] || [])
      .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isMnmHook(h)) }))
      .filter((g) => g.hooks.length);
    if (!obj.hooks[ev].length) delete obj.hooks[ev];
  }
}

/** What is left of the skill for one agent: its copies, whether its hooks are in the settings, whether its MCP server is registered. */
function leftOf(id) {
  const e = ENFORCE[id], settings = e ? readJson(e.settings()) : {};
  return {
    dirs: HOSTS[id].targets().filter((t) => fs.existsSync(path.join(t, "SKILL.md"))),
    hooks: !!e && (hasMnmHooks(settings) || isSkillServer(settings.mcpServers?.mnm)),
    mcp: !!e && e.mcpFound(),
  };
}
const anything = (left) => left.dirs.length > 0 || left.hooks || left.mcp;

/** Takes away what is left for one agent. Returns what was taken, as words. */
function removeLeft(id, left, dryRun, say) {
  const e = ENFORCE[id], did = [];
  for (const dir of left.dirs) {
    if (!dryRun) fs.rmSync(dir, { recursive: true, force: true });
    say(`${dryRun ? "[dry-run] would remove" : "[removed]"} ${HOSTS[id].label}: ${dir}`);
  }
  if (left.dirs.length) did.push("the skill");
  if (left.hooks) {
    const file = e.settings();
    if (!dryRun) {
      const obj = readJson(file);
      stripMnmHooks(obj);
      if (isSkillServer(obj.mcpServers?.mnm)) delete obj.mcpServers.mnm;
      fs.copyFileSync(file, file + ".mnm-backup");
      fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n");
    }
    say(`${dryRun ? "[dry-run] would remove" : "[removed]"} ${HOSTS[id].label}: its hooks in ${file}`);
    did.push("hooks");
  }
  if (left.mcp) {
    const [bin, args] = e.mcpRemove();
    if (!dryRun && !process.env.MNM_SKIP_MCP_REGISTER) spawnSync(bin, args, { encoding: "utf8", shell: process.platform === "win32", windowsHide: true });
    say(`${dryRun ? "[dry-run] would remove" : "[removed]"} ${HOSTS[id].label}: the mnm MCP server (${bin} ${args.join(" ")})`);
    did.push("MCP server");
  }
  return did;
}

/** Takes away every leftover of the skill. Returns the agents it was found for, by name. */
function cleanUp(ids, dryRun, say) {
  const found = [];
  for (const id of ids) {
    const left = leftOf(id);
    if (anything(left)) { removeLeft(id, left, dryRun, say); found.push(HOSTS[id].label); }
  }
  return found;
}

function cmdUninstall({ agent: agentFlag, dryRun, odd }) {
  // A mistyped --dry-run must not remove what was only to be listed.
  if (odd.length) {
    console.error(`uninstall doesn't know "${odd[0]}", so nothing was removed. It takes --agent <name|all> and --dry-run.`);
    process.exit(2);
  }
  if (agentFlag !== null && agentFlag !== "all" && !HOSTS[agentFlag]) {
    console.error(`Unknown --agent "${agentFlag}", so nothing was removed. Supported: ${Object.keys(HOSTS).join(", ")}, all`);
    process.exit(2);
  }
  const found = cleanUp(agentFlag && agentFlag !== "all" ? [agentFlag] : Object.keys(HOSTS), dryRun, console.log);
  console.log(found.length ? `The old research skill is ${dryRun ? "still here" : "gone"}: its copies, hooks and MCP server.` : "Nothing of the old research skill is here.");
  console.log(`The team of AIs stays. To remove it too: ${CLI} swarm uninstall`);
}

// ---- the command

const HELP = `MnM: Make No Mistake. A team of AIs in T3 Code.

  ${CLI}
Sets up the team of AIs as far as it fits this computer, and says what is left for you. Safe to run again.
It also takes away what the old research skill left behind.

Commands:
  doctor                                       What works, what doesn't, and what to do about it
  uninstall [--agent <name|all>] [--dry-run]   Take away the old research skill: its copies, hooks and MCP server
  update    [--check]                          Get the newest MnM for T3 Code now (--check only looks)
  swarm     check "<claim>" <files> | ask "<question>" | build "<goal>" [--project <folder>] | status | rules | notes | uninstall | ...
                                               The team of AIs in T3 Code. Alone it lists everything
`;

function parseArgs(args) {
  const o = { agent: null, dryRun: false, odd: [] };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--agent") o.agent = args[++i] ?? "";
    else if (args[i].startsWith("--agent=")) o.agent = args[i].slice(8);
    else if (args[i] === "--dry-run") o.dryRun = true;
    else o.odd.push(args[i]);
  }
  return o;
}

const cmd = process.argv[2];
// Any other option still means setup, so that an old install command keeps working. These two ask for no change at all.
if (cmd === "--version" || cmd === "-v") console.log(readJson(new URL("../package.json", import.meta.url)).version);
else if (cmd === "--dry-run") { console.error(`Setup has no dry run, so nothing was changed. To set up: ${CLI}`); process.exitCode = 2; }
else if (cmd === "update") process.exitCode = swarm(["update", ...process.argv.slice(3)]) ? 0 : 1;
else if (cmd === "swarm") await import("../swarm/cli.mjs");
else if (cmd === "uninstall" && !process.argv.slice(3).some((a) => ["-h", "--help"].includes(a))) cmdUninstall(parseArgs(process.argv.slice(3)));
else if (cmd === "doctor") {
  const found = Object.keys(HOSTS).filter((id) => anything(leftOf(id))).map((id) => HOSTS[id].label);
  if (found.length) console.log(`[info] The old research skill is still in ${found.join(", ")}. To take it away: ${CLI} uninstall\n`);
  console.log("The team of AIs in T3 Code");
  swarm(["doctor"]);
} else if (!cmd || cmd === "setup" || (cmd.startsWith("-") && !["-h", "--help"].includes(cmd))) {
  await everything({
    cli: CLI,
    // The research skill is gone. What it left would go on running hooks in every chat.
    clean: () => {
      const found = cleanUp(Object.keys(HOSTS), false, () => {});
      return found.length ? `Took away the old research skill (its copies, hooks and MCP server) from ${found.join(", ")}.` : null;
    },
  });
} else {
  const unknown = cmd && !["help", "-h", "--help", "uninstall"].includes(cmd) ? cmd : null;
  if (unknown) { console.error(`Unknown command "${unknown}".\n`); process.exitCode = 2; }
  console.log(HELP);
}
