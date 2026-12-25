// The files that keep the user's own setup (skills, plugins, hooks, MCP servers) away from the Codex, Antigravity and OpenCode agents of a run.
// They go in the agent's folder only. Nothing here writes to the user's own config, and only names are taken from it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { t3Home } from "../basics/config.mjs";
import { readJson, readText } from "../basics/files.mjs";

const under = (dir) => { try { return fs.readdirSync(dir).map((n) => path.join(dir, n)); } catch { return []; } };
const values = (o) => Object.values(o ?? {});

/** The skills in a folder, by the name in SKILL.md: that is the name another skill has to have to take its place. */
const skillsIn = (dir) => under(dir).flatMap((at) => {
  const text = readText(path.join(at, "SKILL.md"));
  return text ? [/^name:\s*["']?([^"'\r\n]+?)["']?\s*$/m.exec(text)?.[1] ?? path.basename(at)] : [];
});

/** Codex's own MCP servers and T3 Code's, with how each is reached. */
function codexServers(userHome, t3) {
  const settings = readJson(path.join(t3, "userdata", "settings.json")), found = new Map();
  const homes = values(settings?.providerInstances).filter((p) => p?.driver === "codex" && p.config?.homePath).map((p) => p.config.homePath.replace(/^~(?=$|[\\/])/, userHome));
  for (const home of [path.join(userHome, ".codex"), ...homes]) {
    for (const part of readText(path.join(home, "config.toml")).split(/^(?=\s*\[)/m)) {
      const m = /^\s*\[mcp_servers\.(?:"([^"]+)"|'([^']+)'|([\w-]+))\s*\]/.exec(part);
      if (m) found.set(m[1] ?? m[2] ?? m[3], /^\s*url\s*=/m.test(part) ? "url" : "command");
    }
  }
  for (const s of [settings, ...values(settings?.projectSettingsOverrides)]) {
    for (const [name, x] of Object.entries(s?.mcpServers ?? {})) if (x?.transport) found.set(name, x.transport.type === "stdio" ? "command" : "url");
  }
  return found;
}

/**
 * The most a command or a file may put into an AI's memory at once, in characters. The rest is kept in a file whose name they get, and they read the lines they need.
 * Every later step reads all of it again. In logged runs a quarter of the commands of Claude's went above this and were 60% of what they read; in a small test (two projects,
 * two runs each way) a question about the code cost a fifth less with it, with the same facts in the answer. Antigravity stops at 8,000 by itself.
 */
export const OUTPUT_MOST = 12000;

/** Codex reads this file only in a project the user trusts; a git worktree is trusted along with its main folder. */
function codex(on, servers) {
  const off = [...servers].filter(([name]) => !on.mcp.has(name));
  return [
    `tool_output_token_limit = ${OUTPUT_MOST / 4}`, "",
    "[features]", "apps = false", "hooks = false", "plugins = false", "", "[agents]", "enabled = false", "",
    // It lists all skills or none.
    ...(on.skill.size ? [] : ["[skills]", "include_instructions = false", ""]),
    // A whole entry: Codex stops on one without a command or url, and T3 Code's own servers are not in Codex's config.
    ...off.flatMap(([name, how]) => [`[mcp_servers.${JSON.stringify(name)}]`, how === "url" ? 'url = "http://127.0.0.1:9"' : 'command = "off"', "enabled = false", ""]),
  ].join("\n");
}

/** Policies, not permissions: T3 Code's own permission rules come later and would allow everything again. The last match wins. */
function opencode(on) {
  const rule = (action, resource, effect) => ({ action, resource, effect });
  return JSON.stringify({
    tool_output: { max_bytes: OUTPUT_MOST },
    policies: [
      ...["skill.use", "mcp.use", "plugin.use"].map((a) => rule(a, "*", "deny")),
      ...[...on.skill].map((name) => rule("skill.use", name, "allow")),
      // T3 Code names its server t3-code-<id> here, and the user's t3u-<id>-<name>.
      ...["t3-code-*", ...[...on.mcp].flatMap((name) => [name, `t3u-*-${name}`])].map((name) => rule("mcp.use", name, "allow")),
    ],
  }, null, 2) + "\n";
}

/**
 * Antigravity has no switch per folder, but there the project's skill or plugin replaces the user's of the same name, so an empty one hides it.
 * In `_agents`, which only Antigravity reads: in `.agents` Codex would list each of them as one more skill.
 */
function antigravity(on, userHome, t3) {
  const gemini = path.join(userHome, ".gemini"), profiles = under(path.join(t3, "userdata", "providers", "antigravity"));
  const homes = [gemini, ...profiles], files = {};
  const listed = homes.flatMap((h) => {
    const entries = readJson(path.join(h, "config", "skills.json"))?.entries;
    return (Array.isArray(entries) ? entries : []).flatMap((e) => typeof e?.path === "string" ? [path.resolve(h, "config", e.path.replace(/^~(?=$|[\\/])/, userHome))] : []);
  });
  const skills = [
    ...homes.flatMap((h) => [path.join(h, "config", "skills"), path.join(h, "antigravity-cli", "skills")]), path.join(userHome, ".agents", "skills"), ...listed,
    ...profiles.map((p) => path.join(p, "antigravity-acp", "builtin", "skills")),
  ].flatMap(skillsIn);
  const safe = (name) => /^[\w-][\w.-]*$/.test(name);
  for (const name of new Set(skills)) {
    if (safe(name) && !on.skill.has(name)) files[`_agents/skills/${name}/SKILL.md`] = `---\nname: ${name}\ndescription: Off.\ndisable-model-invocation: true\n---\nOff.\n`;
  }
  for (const name of new Set(homes.flatMap((h) => under(path.join(h, "config", "plugins"))).map((at) => path.basename(at)))) {
    if (safe(name) && !on.plugin.has(name)) files[`_agents/plugins/${name}/plugin.json`] = JSON.stringify({ name }) + "\n";
  }
  return files;
}

/**
 * `{ "<path in the agent's folder>": "<content>" }` for one kind of program (`driver`, as T3 Code names it). Of `items` (see `resolveContext`) only
 * what is "on" stays: these programs can't load a thing on demand. The mnm-swarm skill is always off, because the agent is in the swarm already.
 */
export function bareFiles(items, driver, { userHome = os.homedir(), t3 = t3Home() } = {}) {
  const on = { mcp: new Set(["t3-code"]), skill: new Set(), plugin: new Set() };
  for (const x of items) if (x.mode === "on" && x.name !== "mnm-swarm") on[x.kind]?.add(x.kind === "plugin" ? x.name.split("@")[0] : x.name);
  if (driver === "codex") return { ".codex/config.toml": codex(on, codexServers(userHome, t3)) };
  if (driver === "opencode") return { ".opencode/opencode.json": opencode(on) };
  return driver === "antigravity" ? antigravity(on, userHome, t3) : {};
}
