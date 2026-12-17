#!/usr/bin/env node
/**
 * MnM (Make No Mistake) - the `mnm` command. Without arguments it sets up the team of AIs (bin/setup.mjs); `--research` also adds the deprecated research skill.
 *
 * Usage:
 *   npx -y github:8bitgfx/mnm
 *   npx -y github:8bitgfx/mnm install   [--agent <name|all>] [--dry-run]
 *   npx -y github:8bitgfx/mnm setup     the same as no arguments; with an option it only saves settings (--ask: asks them all)
 *                                       [--ask] [--yes] [--hosts a,b] [--viewer side|browser|off]
 *                                       [--frontier "a,b"] [--cheap "a,b"|none] [--cheap-roles scout|none] [--routing cross-family|same]
 *   npx -y github:8bitgfx/mnm doctor
 *   npx -y github:8bitgfx/mnm uninstall [--agent <name|all>] [--dry-run]
 *
 * Hosts: claude-code, codex, antigravity, gemini, cursor, opencode
 * Config: ~/.mnm/config.json (written by setup)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { everything, swarm } from "./setup.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const SKILL_SRC = path.join(REPO_ROOT, "skills", "mnm");
const HOME = os.homedir();
const CONFIG_DIR = path.join(HOME, ".mnm");
const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");
const CLI = "npx -y github:8bitgfx/mnm";
const TTY = Boolean(process.stdout.isTTY);
const b = (t) => (TTY ? `\x1b[1m${t}\x1b[0m` : t);
const dim = (t) => (TTY ? `\x1b[2m${t}\x1b[0m` : t);
const DEFAULTS = { hosts: null, viewer: "browser", routing: "cross-family" };
const CHOICES = {
  viewer: ["browser", "side", "off"],
  routing: ["cross-family", "same"],
};

// Model lists are free text: ids or names as the user's hosts know them, best first.
function parseModels(value) {
  if (value == null) return null;
  const v = String(value).trim();
  if (!v || v.toLowerCase() === "none") return [];
  return [...new Set(v.split(",").map((x) => x.trim()).filter(Boolean))];
}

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

// Enforcement per host: the MnM MCP server plus guard hooks (SessionStart, UserPromptSubmit, PreToolUse, Stop).
// Hooks point at the installed copy of the skill. Entries are recognised by "mnm" + "guard.py".
const ENFORCE = {
  "claude-code": {
    settings: () => path.join(HOME, ".claude", "settings.json"),
    events: { SessionStart: ["session", null], UserPromptSubmit: ["prompt", null], PreToolUse: ["pretool", "Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell"], PostToolUse: ["posttool", null], Stop: ["stop", null] },
    host: "claude",
    mcpAdd: (py, server) => ["claude", ["mcp", "add", "--scope", "user", "mnm", "--", py, server]],
    mcpRemove: () => ["claude", ["mcp", "remove", "--scope", "user", "mnm"]],
  },
  codex: {
    settings: () => path.join(HOME, ".codex", "hooks.json"),
    events: { SessionStart: ["session", null], UserPromptSubmit: ["prompt", null], PreToolUse: ["pretool", "Bash|apply_patch"], PostToolUse: ["posttool", null], Stop: ["stop", null] },
    host: "codex",
    mcpAdd: (py, server) => ["codex", ["mcp", "add", "mnm", "--", py, server]],
    mcpRemove: () => ["codex", ["mcp", "remove", "mnm"]],
    note: "Codex asks you to trust new hooks once: open codex and run /hooks.",
  },
  gemini: {
    settings: () => path.join(HOME, ".gemini", "settings.json"),
    events: { SessionStart: ["session", null], BeforeAgent: ["prompt", null], BeforeTool: ["pretool", "write_file|replace|run_shell_command"], AfterTool: ["posttool", null], AfterAgent: ["stop", null] },
    host: "gemini",
    mcpJson: true,
  },
};

const isMnmHook = (h) => typeof h?.command === "string" && h.command.includes("guard.py") && /mnm/i.test(h.command);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, file + ".mnm-backup");
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n");
}

function stripMnmHooks(obj) {
  for (const ev of Object.keys(obj.hooks || {})) {
    obj.hooks[ev] = (obj.hooks[ev] || [])
      .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isMnmHook(h)) }))
      .filter((g) => g.hooks.length);
    if (!obj.hooks[ev].length) delete obj.hooks[ev];
  }
}

function runQuiet(bin, args) {
  return spawnSync(bin, args, { encoding: "utf8", shell: process.platform === "win32" });
}

// --scoped-hooks: the guard runs only inside an MnM project (the files guard.py's find_state looks for, here or above). Elsewhere the hook is
// a few shell builtins, so other agents on the machine pay nothing. POSIX shells only.
const SCOPE_GATE = `sh -c 'd=$PWD; while :; do for f in project.json audits.jsonl memory.jsonl; do [ -f "$d/.mnm/$f" ] && exec "$0" "$@"; done; [ -z "$d" ] || [ "$d" = / ] && exit 0; d=\${d%/*}; done'`;

function installEnforcement(id, skillDir, py, dryRun, scoped = false) {
  const e = ENFORCE[id];
  if (!e) return `${HOSTS[id].label}: skill only (this host has no hook support MnM can use; nothing is enforced)`;
  const guard = path.join(skillDir, "scripts", "guard.py");
  const server = path.join(skillDir, "scripts", "mcp_server.py");
  const file = e.settings();
  if (dryRun) return `[dry-run] Would add MnM hooks to ${file} and register the mnm MCP server`;
  const obj = readJson(file);
  obj.hooks = obj.hooks || {};
  stripMnmHooks(obj);
  for (const [ev, [kind, matcher]] of Object.entries(e.events)) {
    const run = `"${py}" "${guard}" ${kind} --host ${e.host}`;
    const group = { hooks: [{ type: "command", command: scoped && process.platform !== "win32" ? `${SCOPE_GATE} ${run}` : run, timeout: 60 }] };
    if (matcher) group.matcher = matcher;
    obj.hooks[ev] = [...(obj.hooks[ev] || []), group];
  }
  if (e.mcpJson) {
    obj.mcpServers = obj.mcpServers || {};
    obj.mcpServers.mnm = { command: py, args: [server] };
  }
  writeJson(file, obj);
  let mcp = e.mcpJson ? "MCP server in settings.json" : "";
  if (e.mcpAdd && !process.env.MNM_SKIP_MCP_REGISTER) {
    const [rb, ra] = e.mcpRemove();
    runQuiet(rb, ra);
    const [bin, args] = e.mcpAdd(py, server);
    const r = runQuiet(bin, args);
    mcp = r.status === 0 ? "MCP server registered" : `MCP server NOT registered (${bin} missing?): run ${bin} ${args.join(" ")}`;
  }
  return `${HOSTS[id].label}: hooks in ${file}; ${mcp}${e.note ? ". " + e.note : ""}`;
}

function removeEnforcement(id, dryRun) {
  const e = ENFORCE[id];
  if (!e || dryRun) return;
  const file = e.settings();
  if (fs.existsSync(file)) {
    const obj = readJson(file);
    stripMnmHooks(obj);
    if (obj.mcpServers) delete obj.mcpServers.mnm;
    writeJson(file, obj);
  }
  if (e.mcpRemove && !process.env.MNM_SKIP_MCP_REGISTER) {
    const [rb, ra] = e.mcpRemove();
    runQuiet(rb, ra);
  }
}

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
  const o = { cmd, agent: null, dryRun: false, yes: false, noHooks: false, hosts: null, viewer: null, routing: null, frontier: null, cheap: null, cheapRoles: null };
  const valued = {
    "--agent": "agent", "--hosts": "hosts", "--viewer": "viewer", "--routing": "routing",
    "--frontier": "frontier", "--cheap": "cheap", "--cheap-roles": "cheapRoles",
  };
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    const eq = a.indexOf("=");
    const flag = eq > 0 ? a.slice(0, eq) : a;
    if (valued[flag]) o[valued[flag]] = eq > 0 ? a.slice(eq + 1) : args[++i];
    else if (a === "--dry-run") o.dryRun = true;
    else if (a === "--yes" || a === "-y") o.yes = true;
    else if (a === "--no-hooks") o.noHooks = true;
    else if (a === "--scoped-hooks") o.scopedHooks = true;
  }
  return o;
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
  const scripts = ["audit.py", "checks.py", "ledger.py", "memory.py", "chat.py", "council.py", "asks.py", "vault.py", "jsonl.py", "sessions.py", "replies.py", "panelpage.py", "watchdog.py"];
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

/** For an update: the new skill goes wherever the old one is, and nothing else changes. The hooks already point at these files. */
function cmdRefresh() {
  for (const host of Object.values(HOSTS)) {
    for (const target of host.targets()) {
      if (!fs.existsSync(path.join(target, "SKILL.md"))) continue;
      copyDir(SKILL_SRC, target);
      console.log(`[ok] ${host.label}: the skill is up to date`);
    }
  }
}

/** `say` gets each line; without it they are printed, with what to do next. Returns what only the user can do. */
function cmdInstall(agentFlag, dryRun, noHooks, scoped = false, say = null) {
  const tell = say ?? console.log;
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
        tell(`[ok] ${host.label}: ${target}`);
      }
    }
    installed.push(id);
  }
  const pyInfo = checkPythonBin();
  if (!pyInfo) {
    console.warn("[warn] Python 3.9+ not found on PATH (needed for ledger.py, audit.py and the chat panel).");
  }
  if (!noHooks && pyInfo) {
    const pyPath = (spawnSync(pyInfo.bin, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout || pyInfo.bin).trim();
    for (const id of installed) {
      tell(`[ok] ${installEnforcement(id, HOSTS[id].targets()[0], pyPath, dryRun, scoped)}`);
    }
    if (scoped && process.platform === "win32") console.log("[info] --scoped-hooks needs a POSIX shell: on Windows the hooks run everywhere.");
  } else if (noHooks) {
    console.log("[info] --no-hooks: MnM is installed as a skill only; nothing is enforced.");
  }
  tell(`MNM INSTALLED for ${installed.join(", ")}${dryRun ? " (dry-run)" : ""}`);
  if (!say) printNextSteps();
  return installed.flatMap((id) => ENFORCE[id]?.note ?? []);
}

function printNextSteps() {
  const py = checkPythonBin();
  const pyName = py ? py.bin : "python";
  console.log(`
${b("Next steps")}
  1. Verify the install
       ${b(`${CLI} doctor`)}
  2. Pick your reviewer models (you choose; agents may not)
       ${b(`${CLI} setup --ask`)}  ${dim("or answer the form MnM shows on first use")}
  3. The chat panel opens in your browser when the agent calls mnm_start
       ${dim(`manual: ${pyName} <skill_dir>/scripts/chat.py start --dir .mnm`)}
  4. First prompt to give your agent
       ${b('"Use mnm. Help me prove, measure or test <your question>."')}
`);
}

function cmdUninstall(agentFlag, dryRun) {
  const agents = resolveAgents(agentFlag || "all");
  for (const id of agents) {
    const host = HOSTS[id];
    removeEnforcement(id, dryRun);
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
  const cfg = readConfig();
  if (cfg) {
    console.log(`[ok  ] Config: ${CONFIG_PATH}`);
    for (const [k, v] of Object.entries(cfg)) {
      const shown = Array.isArray(v) ? v.join(", ") : v && typeof v === "object"
        ? Object.entries(v).map(([kk, vv]) => `${kk}=${(vv || []).join(", ") || "-"}`).join("  ") : v;
      console.log(`         ${k}: ${shown}`);
    }
    if (!cfg.models || !(cfg.models.frontier || []).length) {
      console.log(`[info] No frontier models set; MnM asks you on first use (agents may not choose). Or set them now: ${CLI} setup --ask`);
    }
  } else {
    console.log(`[info] No reviewer models chosen yet; MnM asks you on first use. Or choose now: ${CLI} setup --ask`);
  }
  for (const [id, e] of Object.entries(ENFORCE)) {
    if (!HOSTS[id].detect()) continue;
    const obj = readJson(e.settings());
    const evs = Object.keys(e.events).filter((ev) => (obj.hooks?.[ev] || []).some((g) => (g.hooks || []).some(isMnmHook)));
    const full = evs.length === Object.keys(e.events).length;
    console.log(`[${full ? "ok  " : "warn"}] ${HOSTS[id].label} enforcement: ${full ? "guard hooks on" : `hooks missing (${Object.keys(e.events).filter((x) => !evs.includes(x)).join(", ")}); run ${CLI} install`}`);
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

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch {
    return null;
  }
}

function pick(name, value, fallback) {
  if (value == null) return fallback;
  if (!CHOICES[name].includes(value)) {
    console.error(`Invalid --${name} "${value}". Options: ${CHOICES[name].join(", ")}`);
    process.exit(2);
  }
  return value;
}

function parseHosts(value) {
  if (value == null) return null;
  const ids = value === "all" ? Object.keys(HOSTS) : value.split(",").map((x) => x.trim()).filter(Boolean);
  const bad = ids.filter((x) => !HOSTS[x]);
  if (bad.length) {
    console.error(`Unknown host(s): ${bad.join(", ")}. Supported: ${Object.keys(HOSTS).join(", ")}, all`);
    process.exit(2);
  }
  return ids;
}

async function ask(rl, title, options, defIdx) {
  console.log(`\n${b(title)}`);
  options.forEach((o, i) => console.log(`  ${i + 1}. ${o.label}${i === defIdx ? dim("  (default)") : ""}`));
  for (;;) {
    const a = (await rl.question(`Choose [${defIdx + 1}]: `)).trim();
    if (!a) return defIdx;
    const n = Number(a);
    if (Number.isInteger(n) && n >= 1 && n <= options.length) return n - 1;
    const byName = options.findIndex((o) => o.value === a);
    if (byName >= 0) return byName;
    console.log("  Enter a number from the list.");
  }
}

async function askHosts(rl, detected) {
  const ids = Object.keys(HOSTS);
  console.log(`\n${b("1/5  Which hosts should MnM be installed for?")}`);
  ids.forEach((id, i) => console.log(`  ${i + 1}. ${HOSTS[id].label}${detected.includes(id) ? dim("  (detected)") : ""}`));
  const defStr = detected.map((id) => ids.indexOf(id) + 1).join(",");
  for (;;) {
    const a = (await rl.question(`Numbers, comma-separated, or "all" [${defStr}]: `)).trim();
    if (!a) return detected;
    if (a === "all") return ids;
    const picks = a.split(",").map((x) => ids[Number(x.trim()) - 1]);
    if (picks.length && picks.every(Boolean)) return [...new Set(picks)];
    console.log("  Enter numbers from the list.");
  }
}

/** The saved settings with these options on top. */
function configWith(o) {
  const prev = readConfig() || {};
  const prevModels = prev.models || {};
  return {
    ...prev, // keep keys nobody asks about
    hosts: parseHosts(o.hosts) || prev.hosts || detectAgents(),
    viewer: pick("viewer", o.viewer, prev.viewer || DEFAULTS.viewer),
    models: {
      frontier: parseModels(o.frontier) ?? prevModels.frontier ?? [],
      cheap: parseModels(o.cheap) ?? prevModels.cheap ?? [],
    },
    routing: pick("routing", o.routing, prev.routing || DEFAULTS.routing),
    // Roles allowed on the cheap models. Only the Scout may be; reviewers and the Questioner stay frontier.
    cheap_roles: o.cheapRoles == null ? prev.cheap_roles || []
      : o.cheapRoles.split(",").map((x) => x.trim()).filter((x) => x === "scout"),
  };
}

function writeConfig(cfg) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + "\n");
}

async function cmdSetup(o) {
  const cfg = configWith(o);
  const interactive = !o.yes && process.stdin.isTTY && process.stdout.isTTY;
  if (interactive) {
    const { createInterface } = await import("node:readline/promises");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    console.log(`${b("MnM setup")}  ${dim("5 questions. Enter keeps the value in brackets.")}`);
    cfg.hosts = o.hosts ? cfg.hosts : await askHosts(rl, cfg.hosts);
    const q = async (key, title, opts) => {
      if (o[key]) return;
      const defIdx = Math.max(0, opts.findIndex((x) => x.value === cfg[key]));
      cfg[key] = opts[await ask(rl, title, opts, defIdx)].value;
    };
    await q("viewer", "2/5  Where should the chat panel open? (http://127.0.0.1:8765)", [
      { value: "side", label: "side     open in the agent's built-in browser/preview pane when available" },
      { value: "browser", label: "browser  open in the system browser" },
      { value: "off", label: "off      do not start the viewer" },
    ]);
    const list = async (key, title, help, example) => {
      if (o[key] != null) return;
      console.log(`\n${b(title)}`);
      for (const line of help) console.log(`  ${dim(line)}`);
      const cur = cfg.models[key];
      const a = (await rl.question(`Models, comma-separated, best first [${cur.length ? cur.join(", ") : example}]: `)).trim();
      if (a) cfg.models[key] = parseModels(a);
    };
    await list("frontier", "3/5  Your frontier models",
      [
        "The strongest models you can run, best first. They do the Builder, Reviewer and Socratic Questioner",
        "work and any hard Scout reasoning. Use the names your agent CLIs know them by.",
        "Example: Opus 5.5 (Claude CLI), Neon 4. Reviews cannot run until you name at least one.",
      ], "e.g. claude:opus, codex:default");
    await list("cheap", "4/5  Cheaper models, if any",
      [
        "Used only for bulk, low-risk work: Scout searches, summaries, formatting.",
        "OpenCode models work too, free ones included: opencode:<provider>/<model>.",
        "Type none to always use frontier models.",
      ], "none");
    if (cfg.models.cheap.length && o.cheapRoles == null) {
      const a = (await rl.question(`Let the Scout run on ${cfg.models.cheap[0]}? Reviewers stay frontier. [y/N]: `)).trim();
      cfg.cheap_roles = /^y/i.test(a) ? ["scout"] : [];
    }
    await q("routing", "5/5  Reviewer and Socratic Questioner model family", [
      { value: "cross-family", label: "cross-family  a different family than the Builder when your list allows (recommended)" },
      { value: "same", label: "same          the Builder's model" },
    ]);
    rl.close();
  }
  writeConfig(cfg);
  if (interactive) {
    console.log(`\n${b("Saved")} ${CONFIG_PATH}`);
    console.log(`  hosts     ${cfg.hosts.join(", ")}`);
    console.log(`  viewer    ${cfg.viewer}`);
    console.log(`  frontier  ${cfg.models.frontier.join(", ") || "none yet (MnM will ask on first use)"}`);
    console.log(`  cheap     ${cfg.models.cheap.join(", ") || "none (frontier everywhere)"}`);
    console.log(`  on cheap  ${cfg.cheap_roles.join(", ") || "no role (frontier everywhere)"}`);
    console.log(`  routing   ${cfg.routing}`);
    console.log(`
${b("Next")}`);
    for (const h of cfg.hosts) console.log(`  ${b(`${CLI} install --agent ${h}`)}`);
  } else {
    console.log(JSON.stringify(cfg, null, 2));
    if (!cfg.models.frontier.length) {
      console.log("MNM_NEEDS_USER: no models saved. Ask the user which models MnM's reviewers should use, best first, " +
        `then run: ${CLI} setup --yes --frontier "<their answer>". Do not choose for them.`);
      process.exitCode = 3;
      return;
    }
    console.log(`MNM SETUP OK (${CONFIG_PATH})`);
  }
}

const HELP = `MnM: Make No Mistake. A team of AIs in T3 Code, and the older research skill.

  ${CLI} [--research]
Sets up the team of AIs as far as it fits this computer, and says what is left for you. Safe to run again.
The research skill is deprecated and not added unless you pass --research (or run install).

Commands:
  install   [--agent <name|all>] [--dry-run] [--no-hooks] [--scoped-hooks]
                                               Deprecated research skill: copy the skill, register the mnm MCP server and the
                                               guard hooks that enforce it (--no-hooks: skill only)
  setup                                        The same as no command. With an option it only saves settings:
            [--ask] [--yes] [--hosts a,b] [--viewer side|browser|off]
            [--frontier "a,b"] [--cheap "a,b"|none] [--cheap-roles scout|none] [--routing cross-family|same]
                                               Write ~/.mnm/config.json (--ask goes through every
                                               setting, --yes never asks)
  doctor                                       What works, what doesn't, and what to do about it
  uninstall [--agent <name|all>] [--dry-run]   Remove the skill, its hooks and its MCP server
  update    [--check]                          Get the newest MnM for T3 Code now (--check only looks)
  swarm     ask "<question>" | build "<goal>" [--project <folder>] | status | rules | notes | uninstall | ...
                                               The team of AIs in T3 Code. Alone it lists everything

Hosts: ${Object.keys(HOSTS).join(", ")}, all
Run via: ${CLI} <command>
`;

function cmdHelp(unknown) {
  if (unknown) console.error(`Unknown command "${unknown}".\n`);
  console.log(HELP);
  if (unknown) process.exitCode = 2;
}

const o = parseArgs(process.argv);
const known = process.argv[2];
// `mnm guard <event>` and `mnm mcp` let plugin manifests start the Python parts through Node,
// which is installed everywhere MnM runs, whatever the Python command is called.
function runPython(script, args) {
  const py = checkPythonBin();
  if (!py) {
    console.error("MnM needs Python 3.9+ on PATH.");
    process.exit(0); // never brick the host over a missing interpreter
  }
  const r = spawnSync(py.bin, [path.join(SKILL_SRC, "scripts", script), ...args], { stdio: "inherit" });
  process.exit(r.status ?? 0);
}

if (known === "update") process.exitCode = swarm(["update", ...process.argv.slice(3)]) ? 0 : 1;
else if (known === "swarm") await import("../swarm/cli.mjs");
else if (o.cmd === "guard") runPython("guard.py", process.argv.slice(3));
else if (o.cmd === "mcp") runPython("mcp_server.py", []);
else if (o.cmd === "install" && process.argv.includes("--only-update")) cmdRefresh();
else if (o.cmd === "install") cmdInstall(o.agent, o.dryRun, o.noHooks, o.scopedHooks || process.env.MNM_SCOPED_HOOKS === "1");
else if (o.cmd === "uninstall") cmdUninstall(o.agent, o.dryRun);
else if (o.cmd === "doctor") {
  cmdDoctor();
  console.log("\nThe team of AIs in T3 Code");
  swarm(["doctor"]);
} else if (!known || known === "--research" || (known === "setup" && process.argv.slice(3).every((a) => a === "--research"))) {
  await everything({
    cli: CLI,
    research: process.argv.includes("--research"),
    agents: Object.keys(HOSTS).filter((id) => HOSTS[id].detect()),
    labels: (ids) => ids.map((id) => HOSTS[id].label).join(", "),
    python: checkPython,
    install: (say) => cmdInstall(null, false, false, process.env.MNM_SCOPED_HOOKS === "1", say),
  });
} else if (o.cmd === "setup") await cmdSetup(o);
else cmdHelp(known && !known.startsWith("-") && known !== "help" ? known : null);
