#!/usr/bin/env node
/**
 * MnM (Make No Mistake) — zero-dependency cross-agent skill installer & doctor.
 *
 * Usage:
 *   npx -y github:8bitgfx/mnm install [--agent claude-code|codex|antigravity|gemini|cursor|opencode|all] [--dry-run]
 *   npx -y github:8bitgfx/mnm uninstall [--agent <name|all>]
 *   npx -y github:8bitgfx/mnm doctor
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const SKILL_SRC = path.join(REPO_ROOT, "skills", "mnm");
const HOME = os.homedir();

function findAntigravityT3Dirs() {
  const base = path.join(HOME, ".t3", "userdata", "providers", "antigravity");
  const out = [];
  if (!fs.existsSync(base)) return out;
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const cfg = path.join(base, entry.name, "config");
    if (fs.existsSync(cfg)) {
      out.push(path.join(cfg, "skills", "mnm"));
    }
  }
  return out;
}

const HOSTS = {
  "claude-code": {
    label: "Claude Code",
    detect: () => fs.existsSync(path.join(HOME, ".claude")),
    targets: () => [path.join(HOME, ".claude", "skills", "mnm")],
  },
  codex: {
    label: "Codex",
    detect: () => fs.existsSync(path.join(HOME, ".codex")),
    targets: () => [path.join(HOME, ".codex", "skills", "mnm")],
  },
  antigravity: {
    label: "Antigravity",
    detect: () =>
      fs.existsSync(path.join(HOME, ".gemini", "config")) ||
      findAntigravityT3Dirs().length > 0,
    targets: () => {
      const dirs = [path.join(HOME, ".gemini", "config", "skills", "mnm")];
      for (const d of findAntigravityT3Dirs()) dirs.push(d);
      return [...new Set(dirs)];
    },
  },
  gemini: {
    label: "Gemini CLI",
    detect: () => fs.existsSync(path.join(HOME, ".gemini")),
    targets: () => [path.join(HOME, ".gemini", "skills", "mnm")],
  },
  cursor: {
    label: "Cursor",
    detect: () => fs.existsSync(path.join(HOME, ".cursor")),
    targets: () => [path.join(HOME, ".cursor", "skills", "mnm")],
  },
  opencode: {
    label: "OpenCode",
    detect: () => fs.existsSync(path.join(HOME, ".config", "opencode")),
    targets: () => [path.join(HOME, ".config", "opencode", "skills", "mnm")],
  },
};

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === "__pycache__" || entry.name.endsWith(".pyc")) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDir(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const cmd = args[0] && !args[0].startsWith("-") ? args[0] : "help";
  let agent = null;
  let dryRun = false;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--agent" && args[i + 1]) {
      agent = args[++i];
    } else if (args[i].startsWith("--agent=")) {
      agent = args[i].slice("--agent=".length);
    } else if (args[i] === "--dry-run") {
      dryRun = true;
    }
  }
  return { cmd, agent, dryRun };
}

function detectAgents() {
  const found = Object.entries(HOSTS)
    .filter(([, h]) => h.detect())
    .map(([id]) => id);
  return found.length ? found : ["claude-code"];
}

function resolveAgents(agentFlag) {
  if (!agentFlag) return detectAgents();
  if (agentFlag === "all") return Object.keys(HOSTS);
  if (!HOSTS[agentFlag]) {
    console.error(`Unknown --agent "${agentFlag}". Supported: ${Object.keys(HOSTS).join(", ")}, all`);
    process.exit(2);
  }
  return [agentFlag];
}

function checkPythonBin() {
  for (const bin of ["python3", "python"]) {
    const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
    if (r.status === 0) {
      return { bin, version: (r.stdout || r.stderr || "").trim() };
    }
  }
  return null;
}

function checkPython() {
  const found = checkPythonBin();
  return found ? found.version : null;
}

function smokeCheckScripts(pyBin) {
  const scripts = ["audit.py", "ledger.py", "memory.py", "chat.py"];
  const results = [];
  for (const name of scripts) {
    const full = path.join(SKILL_SRC, "scripts", name);
    if (!fs.existsSync(full)) {
      results.push({ name, ok: false, detail: "missing" });
      continue;
    }
    const r = spawnSync(pyBin, [full, "--help"], { encoding: "utf8" });
    results.push({ name, ok: r.status === 0, detail: r.status === 0 ? "ok" : (r.stderr || "failed").trim() });
  }
  return results;
}

function cmdInstall(agentFlag, dryRun) {
  if (!fs.existsSync(SKILL_SRC)) {
    console.error(`ERROR: Skill source not found at ${SKILL_SRC}`);
    process.exit(1);
  }
  const agents = resolveAgents(agentFlag);
  const installed = [];
  for (const id of agents) {
    const host = HOSTS[id];
    for (const target of host.targets()) {
      if (dryRun) {
        console.log(`[dry-run] Would copy ${SKILL_SRC} -> ${target}`);
      } else {
        fs.rmSync(target, { recursive: true, force: true });
        copyDir(SKILL_SRC, target);
        console.log(`[ok] ${host.label}: ${target}`);
      }
    }
    installed.push(id);
  }
  const py = checkPython();
  if (!py) {
    console.warn("[warn] Python 3.9+ not found on PATH (needed for ledger.py, audit.py, and iOS viewer).");
  }
  console.log(`MNM INSTALLED for ${installed.join(", ")}${dryRun ? " (dry-run)" : ""}`);
}

function cmdUninstall(agentFlag, dryRun) {
  const agents = resolveAgents(agentFlag || "all");
  for (const id of agents) {
    const host = HOSTS[id];
    for (const target of host.targets()) {
      if (fs.existsSync(target)) {
        if (dryRun) {
          console.log(`[dry-run] Would remove ${target}`);
        } else {
          fs.rmSync(target, { recursive: true, force: true });
          console.log(`[removed] ${host.label}: ${target}`);
        }
      }
    }
  }
}

function cmdDoctor() {
  const pyInfo = checkPythonBin();
  const py = pyInfo ? pyInfo.version : null;
  console.log(`[${py ? "ok  " : "warn"}] Python: ${py || "not found (Python 3.9+ required for scripts)"}`);
  console.log(`[ok  ] Node.js: ${process.version}`);
  console.log(`[ok  ] Skill source: ${SKILL_SRC}`);
  if (pyInfo) {
    const checks = smokeCheckScripts(pyInfo.bin);
    const failed = checks.filter((c) => !c.ok);
    console.log(
      `[${failed.length ? "warn" : "ok  "}] Scripts: ${checks.map((c) => `${c.name}=${c.detail}`).join(", ")}`
    );
  }
  for (const [id, host] of Object.entries(HOSTS)) {
    const targets = host.targets();
    const present = targets.filter((t) => fs.existsSync(path.join(t, "SKILL.md")));
    const status = present.length ? "ok  " : host.detect() ? "info" : "skip";
    console.log(
      `[${status}] ${host.label} (${id}): ${
        present.length ? `installed (${present.join(", ")})` : host.detect() ? "detected, not installed" : "not detected"
      }`
    );
  }
}

function cmdHelp() {
  console.log(`MnM — Make No Mistake (ML research council skill)

Commands:
  mnm install [--agent <name|all>] [--dry-run]   Install the MnM skill into your coding agent(s)
  mnm uninstall [--agent <name|all>] [--dry-run] Remove installed MnM skill folders
  mnm doctor                                     Check Python, Node, and installed agent hosts

Supported --agent values:
  claude-code, codex, antigravity, gemini, cursor, opencode, all
`);
}

const { cmd, agent, dryRun } = parseArgs(process.argv);
if (cmd === "install") cmdInstall(agent, dryRun);
else if (cmd === "uninstall") cmdUninstall(agent, dryRun);
else if (cmd === "doctor") cmdDoctor();
else cmdHelp();
