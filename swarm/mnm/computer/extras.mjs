// Optional agent-speed extras installed alongside MnM: Workmaxxing (CLI) and fastsh MCP (Windows).
// Node 22+ built-ins only. Never throws during setup; always reports clearly what was installed or missed.
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { onPath } from "../models/direct.mjs";
import { readJson, readText } from "../basics/files.mjs";

export const WORKMAXXING_REPO = "git+https://github.com/8bitgfx/Workmaxxing.git";
export const FASTSH_VERSION = "v2.0.0";
const FASTSH_BASE = `https://github.com/QwinkleTee/fastsh/releases/download/${FASTSH_VERSION}`;
/** Pinned release digests from QwinkleTee/fastsh v2.0.0 SHA256SUMS.txt. */
export const FASTSH_SHA256 = {
  "fastsh-windows-x86_64.exe": "9a58a9bb64dac6a0e8df35fc98d16717a91bc7a3e1fb02db9f92b5c8c613aed9",
  "fastsh-windows-arm64.exe": "d923724834c7de55171008a8aec72fea34f608222ae61942b65ba75536c92201",
};

const fastshDir = () => path.join(home(), "tools", "fastsh");
export const fastshExePath = () => path.join(fastshDir(), "fastsh.exe");

/** Parses a standard `sha256sum` file into `{ [filename]: hexDigest }`. */
export function parseSha256Sums(text) {
  const out = {};
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(line.trim());
    if (m) out[m[2]] = m[1].toLowerCase();
  }
  return out;
}

/** Verifies that `buffer` matches `expectedHex` (SHA-256). */
export function verifySha256(buffer, expectedHex) {
  if (!expectedHex || !/^[0-9a-f]{64}$/i.test(expectedHex)) return false;
  const got = crypto.createHash("sha256").update(buffer).digest("hex");
  return got.toLowerCase() === expectedHex.toLowerCase();
}

const defaultRun = (bin, args, opts = {}) =>
  spawnSync(bin, args, { encoding: "utf8", windowsHide: true, timeout: 180000, ...opts });

const writeJsonAtomic = (file, obj) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + "\n");
  fs.renameSync(tmp, file);
};

const readJsonOrEmpty = (file) => {
  const raw = readText(file).trim();
  return raw ? JSON.parse(raw) : {};
};

const hasFastshMcp = (userHome = os.homedir()) => {
  const claude = readJson(path.join(userHome, ".claude.json"))?.mcpServers?.fastsh;
  const codex = /\[mcp_servers\.fastsh\]/.test(readText(path.join(userHome, ".codex", "config.toml")));
  const opencode = readJson(path.join(userHome, ".config", "opencode", "opencode.json"))?.mcp?.fastsh;
  const gemini = readJson(path.join(userHome, ".gemini", "settings.json"))?.mcpServers?.fastsh;
  const antigravity = readJson(path.join(userHome, ".gemini", "config", "mcp_config.json"))?.mcpServers?.fastsh;
  const cursor = readJson(path.join(userHome, ".cursor", "mcp.json"))?.mcpServers?.fastsh;
  return {
    claude: Boolean(claude),
    codex,
    opencode: Boolean(opencode),
    gemini: Boolean(gemini),
    antigravity: Boolean(antigravity),
    cursor: Boolean(cursor),
  };
};

/** Checks installed status of Workmaxxing and fastsh without network or side effects (for `doctor`). */
export function checkExtras({ env = process.env, platform = process.platform, userHome = os.homedir() } = {}) {
  const wm = onPath("workmaxxing", env);
  const onWindows = platform === "win32";
  const localFastsh = fs.existsSync(fastshExePath()) ? fastshExePath() : null;
  const fastsh = onWindows ? (onPath("fastsh", env) ?? localFastsh) : null;
  const mcp = onWindows
    ? hasFastshMcp(userHome)
    : { claude: false, codex: false, opencode: false, gemini: false, antigravity: false, cursor: false };
  return {
    workmaxxing: { ok: Boolean(wm), path: wm },
    fastsh: onWindows
      ? { supported: true, ok: Boolean(fastsh), path: fastsh, mcp }
      : { supported: false, ok: true, path: null, mcp },
  };
}

/** Installs `workmaxxing` if missing and Python 3.10+ is available. Never modifies global prompts unasked. */
export async function ensureWorkmaxxing({ exec = defaultRun, env = process.env } = {}) {
  const found = onPath("workmaxxing", env);
  if (found) return { ok: true, installed: false, path: found, note: "Workmaxxing is already installed." };
  const attempts = [
    ["uv", ["tool", "install", WORKMAXXING_REPO]],
    ["python", ["-m", "pip", "install", "--user", "--quiet", WORKMAXXING_REPO]],
    ["python3", ["-m", "pip", "install", "--user", "--quiet", WORKMAXXING_REPO]],
  ];
  for (const [bin, args] of attempts) {
    if (!onPath(bin, env)) continue;
    const r = exec(bin, args);
    if (r?.status === 0) {
      const after = onPath("workmaxxing", env);
      return {
        ok: true,
        installed: true,
        path: after,
        note: "Installed Workmaxxing. Turn it on for your own chats with: workmaxxing on --tools claude,codex,opencode",
      };
    }
  }
  return {
    ok: false,
    installed: false,
    path: null,
    note: "Could not install Workmaxxing automatically (needs Python 3.10+ or uv). Run: pip install git+https://github.com/8bitgfx/Workmaxxing.git",
  };
}

/** Registers `fastsh` as a user-level MCP server for every installed coding agent (Claude Code, Codex, OpenCode, Gemini CLI, Antigravity, Cursor). */
export function registerFastshMcp(exe, { exec = defaultRun, env = process.env, userHome = os.homedir() } = {}) {
  if (env.MNM_SKIP_MCP_REGISTER) return [];
  const added = [], mcp = hasFastshMcp(userHome);
  if (!mcp.claude && onPath("claude", env) && fs.existsSync(path.join(userHome, ".claude.json"))) {
    const r = exec("claude", ["mcp", "add", "--scope", "user", "fastsh", exe, "mcp"], { shell: process.platform === "win32" });
    if (r?.status === 0) added.push("claude");
  }
  if (!mcp.codex && onPath("codex", env) && fs.existsSync(path.join(userHome, ".codex", "config.toml"))) {
    const r = exec("codex", ["mcp", "add", "fastsh", "--", exe, "mcp"], { shell: process.platform === "win32" });
    if (r?.status === 0) added.push("codex");
  }
  const ocFile = path.join(userHome, ".config", "opencode", "opencode.json");
  if (!mcp.opencode && fs.existsSync(ocFile)) {
    try {
      const oc = readJsonOrEmpty(ocFile);
      writeJsonAtomic(ocFile, { ...oc, mcp: { ...oc.mcp, fastsh: { type: "local", command: [exe, "mcp"], enabled: true } } });
      added.push("opencode");
    } catch {}
  }
  for (const [name, rel, dir] of [
    ["gemini", ".gemini/settings.json", ".gemini"],
    ["antigravity", ".gemini/config/mcp_config.json", ".gemini/config"],
    ["cursor", ".cursor/mcp.json", ".cursor"],
  ]) {
    if (mcp[name]) continue;
    const file = path.join(userHome, rel);
    if (!fs.existsSync(file) && !fs.existsSync(path.join(userHome, dir))) continue;
    try {
      const cfg = readJsonOrEmpty(file);
      writeJsonAtomic(file, { ...cfg, mcpServers: { ...cfg.mcpServers, fastsh: { command: exe, args: ["mcp"] } } });
      added.push(name);
    } catch {}
  }
  return added;
}

/** Downloads and SHA-256-verifies `fastsh.exe` on Windows, then registers its MCP server for installed agents. */
export async function ensureFastsh({
  fetchImpl = fetch,
  exec = defaultRun,
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  userHome = os.homedir(),
  dest = fastshExePath(),
} = {}) {
  if (platform !== "win32") return { ok: true, skipped: true, installed: false, path: null, mcpAdded: [], note: "fastsh is Windows-only." };
  const asset = arch === "arm64" ? "fastsh-windows-arm64.exe" : arch === "x64" ? "fastsh-windows-x86_64.exe" : null;
  if (!asset) return { ok: false, skipped: true, installed: false, path: null, mcpAdded: [], note: `Unsupported Windows arch for fastsh: ${arch}` };

  let exe = onPath("fastsh", env) ?? (fs.existsSync(dest) ? dest : null);
  let installed = false;
  if (!exe) {
    try {
      const sumsRes = await fetchImpl(`${FASTSH_BASE}/SHA256SUMS.txt`, { signal: AbortSignal.timeout(30000) });
      const expected = sumsRes?.ok ? (parseSha256Sums(await sumsRes.text())[asset] ?? FASTSH_SHA256[asset]) : FASTSH_SHA256[asset];
      const binRes = await fetchImpl(`${FASTSH_BASE}/${asset}`, { signal: AbortSignal.timeout(120000) });
      if (!binRes?.ok) throw new Error(`HTTP ${binRes?.status ?? "error"} downloading ${asset}`);
      const buf = Buffer.from(await binRes.arrayBuffer());
      if (!verifySha256(buf, expected)) throw new Error(`SHA-256 checksum mismatch for ${asset}`);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, dest);
      const check = exec(dest, ["--version"], { timeout: 15000 });
      if (check?.status !== 0) {
        fs.rmSync(dest, { force: true });
        throw new Error(`fastsh.exe failed to run (--version exited ${check?.status})`);
      }
      exe = dest;
      installed = true;
    } catch (e) {
      return { ok: false, skipped: false, installed: false, path: null, mcpAdded: [], note: `Could not install fastsh: ${e.message}` };
    }
  }
  const mcpAdded = registerFastshMcp(exe, { exec, env, userHome });
  return {
    ok: true,
    skipped: false,
    installed,
    path: exe,
    mcpAdded,
    note: mcpAdded.length ? `Registered fastsh MCP for: ${mcpAdded.join(", ")}` : "fastsh is ready.",
  };
}

/** Installs all optional agent-speed extras (`workmaxxing` and Windows `fastsh` MCP). Safe to repeat. */
export async function ensureExtras(opts = {}) {
  if (process.env.MNM_SKIP_EXTRAS === "1") return null;
  const workmaxxing = await ensureWorkmaxxing(opts);
  const fastsh = await ensureFastsh(opts);
  return { workmaxxing, fastsh };
}
