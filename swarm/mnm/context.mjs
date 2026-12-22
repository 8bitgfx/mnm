// Discovers MCP servers, plugins, skills, and optional built-in tools; picks off / on-demand / on from real MnM usage (with user overrides).
// Writes per-worktree .claude/settings.local.json so agents skip automatic loading without touching global user settings.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { t3Home } from "./config.mjs";
import { jsonLines, readJson, readText } from "./files.mjs";
import { runsDir } from "./runs.mjs";

/** Always required and locked on inside MnM swarm runs — cannot be set to off or on-demand. */
export const LOCKED = new Set(["t3-code", "mnm-swarm"]);
/** Enabled by default inside MnM swarm runs, though still user-configurable. */
export const CORE = new Set(["fastsh"]);
/** Built-in Claude Code tools that plain swarm workers do not need auto-loaded. */
export const OPTIONAL_TOOLS = ["ScheduleWakeup", "Workflow", "ReportFindings"];
/** Built-in Claude Code artifact tool flag (~9k tokens in interactive sessions). */
export const ARTIFACTS = "claude-artifacts";
export const ARTIFACTS_OFF = "CLAUDE_CODE_DISABLE_ARTIFACT";

const SKIP_SKILLS = new Set([".trash", "synced"]);

/** Normalizes legacy boolean or string context overrides into "on" | "demand" | "off", or null. */
export function normalizeMode(value) {
  if (value === true || value === "on") return "on";
  if (value === false || value === "off") return "off";
  if (value === "demand") return "demand";
  return null;
}

function readTomlSections(text, prefix) {
  const out = [];
  const re = new RegExp(`^\\[${prefix.replace(".", "\\.")}\\.([^\\].\\s]+)\\]`, "gm");
  for (const m of String(text ?? "").matchAll(re)) out.push(m[1].replace(/^"|"$/g, ""));
  return out;
}

/** Discovers installed MCP servers, Claude plugins, user skills, and optional built-in tools (names only, never secrets). */
export function discover({ userHome = os.homedir(), t3 = t3Home() } = {}) {
  const mcps = new Set();
  const addKeys = (obj) => {
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      for (const k of Object.keys(obj)) if (k) mcps.add(k);
    }
  };
  addKeys(readJson(path.join(userHome, ".claude.json"))?.mcpServers);
  addKeys(readJson(path.join(userHome, ".config", "opencode", "opencode.json"))?.mcp);
  addKeys(readJson(path.join(userHome, ".gemini", "settings.json"))?.mcpServers);
  addKeys(readJson(path.join(userHome, ".gemini", "config", "mcp_config.json"))?.mcpServers);
  addKeys(readJson(path.join(userHome, ".cursor", "mcp.json"))?.mcpServers);
  addKeys(readJson(path.join(t3, "userdata", "settings.json"))?.mcpServers);
  for (const name of readTomlSections(readText(path.join(userHome, ".codex", "config.toml")), "mcp_servers")) mcps.add(name);
  mcps.add("t3-code");
  mcps.add("fastsh");

  const claudeSettings = readJson(path.join(userHome, ".claude", "settings.json"));
  const plugins = Object.entries(claudeSettings?.enabledPlugins ?? {})
    .filter(([, on]) => on === true)
    .map(([name]) => name);

  const skills = new Set();
  const skillsDir = path.join(userHome, ".claude", "skills");
  try {
    for (const ent of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || SKIP_SKILLS.has(ent.name)) continue;
      if (fs.existsSync(path.join(skillsDir, ent.name, "SKILL.md"))) skills.add(ent.name);
    }
  } catch {}
  skills.add("mnm-swarm");

  return [
    ...[...mcps].sort().map((name) => ({ name, kind: "mcp" })),
    ...plugins.sort().map((name) => ({ name, kind: "plugin" })),
    ...OPTIONAL_TOOLS.map((name) => ({ name, kind: "tool" })),
    { name: ARTIFACTS, kind: "tool" },
    ...[...skills].sort().map((name) => ({ name, kind: "skill" })),
  ];
}

const normalize = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Collects unique thread ids logged across MnM runs. */
function swarmThreads(dir = runsDir()) {
  const ids = new Set();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")); } catch { return ids; }
  for (const f of files) {
    for (const e of jsonLines(readText(path.join(dir, f)))) {
      if (typeof e?.thread === "string" && e.thread) ids.add(e.thread);
    }
  }
  return ids;
}

/**
 * Counts how often each MCP server, plugin, skill, or optional built-in tool was actually called in MnM swarm threads.
 * Reads T3 Code's SQLite DB read-only; returns an empty map when unavailable.
 */
export async function swarmUsage({ runs = runsDir(), dbFile = path.join(t3Home(), "userdata", "statev2.sqlite") } = {}) {
  const counts = new Map();
  const inc = (key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  const threads = swarmThreads(runs);
  if (!threads.size || !fs.existsSync(dbFile)) return counts;
  let db;
  const warn = process.emitWarning;
  try {
    process.emitWarning = () => {};
    const { DatabaseSync } = await import("node:sqlite");
    db = new DatabaseSync(dbFile, { readOnly: true });
    const q = db.prepare("SELECT json_extract(payload_json, '$.toolName') AS toolName, substr(json_extract(payload_json, '$.input'), 1, 400) AS inp FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'dynamic_tool'");
    for (const tid of threads) {
      for (const r of q.all(tid)) {
        const name = String(r?.toolName ?? "");
        if (!name) continue;
        if (name === "Skill") {
          try {
            const parsed = JSON.parse(String(r.inp ?? "{}"));
            if (typeof parsed?.skill === "string" && parsed.skill) inc(`skill:${parsed.skill.split(":")[0]}`);
          } catch {}
          inc("skill:*");
          continue;
        }
        if (name.startsWith("mcp__")) {
          const server = name.split("__")[1];
          if (server) inc(`server:${normalize(server)}`);
          continue;
        }
        if (name.includes(".")) {
          const server = name.split(".")[0];
          if (server) inc(`server:${normalize(server)}`);
          continue;
        }
        inc(`tool:${name}`);
      }
    }
  } catch {
    // Missing table or unsupported Node sqlite: treat all usage as unknown (0).
  } finally {
    process.emitWarning = warn;
    db?.close();
  }
  return counts;
}

/** Looks up the observed call count for a discovered item. */
export function usesOf(item, counts) {
  if (item.kind === "mcp") return counts.get(`server:${normalize(item.name)}`) ?? 0;
  if (item.kind === "plugin") {
    const short = item.name.split("@")[0];
    return (counts.get(`server:${normalize(short)}`) ?? 0) + (counts.get(`skill:${short}`) ?? 0);
  }
  if (item.kind === "skill") return counts.get(`skill:${item.name}`) ?? 0;
  return counts.get(`tool:${item.name}`) ?? 0;
}

/**
 * Resolves effective mode ("on" | "demand" | "off"):
 * - LOCKED items (`t3-code`, `mnm-swarm`): always "on", cannot be overridden.
 * - Explicit override in `config.context`: wins.
 * - CORE items (`fastsh`): default "on".
 * - Optional items used in MnM: default "demand" (loaded on request, not paid for on every unrelated turn).
 * - Optional items unused in MnM: default "off" (unavailable unless switched to on-demand or on).
 */
export function resolveContext(items, overrides = {}, counts = new Map()) {
  return items.map((item) => {
    const uses = usesOf(item, counts);
    const locked = LOCKED.has(item.name);
    const core = locked || CORE.has(item.name);
    const autoMode = core ? "on" : uses > 0 ? "demand" : "off";
    const override = !locked && Object.hasOwn(overrides ?? {}, item.name) ? normalizeMode(overrides[item.name]) : null;
    const mode = locked ? "on" : (override ?? autoMode);
    return { ...item, uses, locked, core, autoMode, mode, on: mode !== "off" };
  });
}

/** Builds the full view returned by `GET /api/context`. */
export async function contextView(config, opts = {}) {
  const raw = discover(opts);
  const counts = await swarmUsage(opts);
  const items = resolveContext(raw, config?.context ?? {}, counts);
  // Also include any MCP server seen in swarm usage that wasn't found in local config files.
  const seen = new Set(items.map((x) => normalize(x.name)));
  for (const [k, n] of counts.entries()) {
    if (!k.startsWith("server:") || n <= 0) continue;
    const name = k.slice(7);
    if (!name || seen.has(name) || name === "t3code") continue;
    seen.add(name);
    const override = Object.hasOwn(config?.context ?? {}, name) ? normalizeMode(config.context[name]) : null;
    const mode = override ?? "demand";
    items.push({ name, kind: "mcp", uses: n, locked: false, core: false, autoMode: "demand", mode, on: mode !== "off" });
  }
  return {
    items,
    summary: {
      total: items.length,
      on: items.filter((x) => x.mode === "on").length,
      demand: items.filter((x) => x.mode === "demand").length,
      off: items.filter((x) => x.mode === "off").length,
    },
  };
}

/**
 * Computes the per-worktree `.claude/settings.local.json` object:
 * - "off": completely unavailable (`deniedMcpServers`, `enabledPlugins: false`, `permissions.deny` incl. `Skill(name)`, `CLAUDE_CODE_DISABLE_ARTIFACT=1`).
 * - "demand": kept out of automatic loading (`skillOverrides: "user-invocable-only"` for skills; MCPs/plugins/tools omitted from deny lists so agents can load them on request).
 * - "on" (and LOCKED): normal loading.
 */
export function claudeLocalSettings(resolved) {
  const deniedMcpServers = [];
  const enabledPlugins = {};
  const deny = [];
  const skillOverrides = {};
  const env = {};
  for (const item of resolved) {
    if (item.locked || item.mode === "on") continue;
    if (item.mode === "demand") {
      if (item.kind === "skill") skillOverrides[item.name] = "user-invocable-only";
      continue;
    }
    // item.mode === "off"
    if (item.kind === "mcp") {
      deniedMcpServers.push({ serverName: item.name });
    } else if (item.kind === "plugin") {
      enabledPlugins[item.name] = false;
    } else if (item.kind === "skill") {
      skillOverrides[item.name] = "user-invocable-only";
      deny.push(`Skill(${item.name})`);
    } else if (item.name === ARTIFACTS) {
      env[ARTIFACTS_OFF] = "1";
    } else if (item.kind === "tool") {
      deny.push(item.name);
    }
  }
  return {
    ...(deniedMcpServers.length && { deniedMcpServers }),
    ...(Object.keys(enabledPlugins).length && { enabledPlugins }),
    ...(deny.length && { permissions: { deny } }),
    ...(Object.keys(skillOverrides).length && { skillOverrides }),
    ...(Object.keys(env).length && { env }),
  };
}

/** Writes `<worktree>/.claude/settings.local.json` atomically for a disposable swarm worktree. Never throws. */
export async function applyWorktreeContext(dir, config, opts = {}) {
  try {
    const view = await contextView(config, opts);
    const local = claudeLocalSettings(view.items);
    if (!Object.keys(local).length) return null;
    const file = path.join(dir, ".claude", "settings.local.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(local, null, 2) + "\n");
    fs.renameSync(tmp, file);
    return file;
  } catch {
    return null;
  }
}
