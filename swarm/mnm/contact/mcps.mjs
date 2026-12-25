// Which MCP servers the user's agents have, from the settings file of each. Only reads.
import os from "node:os";
import path from "node:path";
import { readJson, readText } from "../basics/files.mjs";

const names = (o) => (o && typeof o === "object" ? Object.keys(o) : []);
/** { claude: ["fastsh"], codex: [], ... }: the names of the servers for all projects. */
export function mcps(user = os.homedir()) {
  const at = (...p) => path.join(user, ...p);
  return {
    claude: names(readJson(at(".claude.json"))?.mcpServers),
    codex: [...readText(at(".codex", "config.toml")).matchAll(/^\s*\[mcp_servers\.(?:"([^"]+)"|([\w-]+))\]/gm)].map((m) => m[1] ?? m[2]),
    opencode: names(readJson(at(".config", "opencode", "opencode.json"))?.mcp),
    gemini: names(readJson(at(".gemini", "settings.json"))?.mcpServers),
    antigravity: names(readJson(at(".gemini", "config", "mcp_config.json"))?.mcpServers),
    cursor: names(readJson(at(".cursor", "mcp.json"))?.mcpServers),
  };
}
