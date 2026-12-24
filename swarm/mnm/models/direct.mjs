// Asks one model one question without T3 Code: starts its own command line program bare, without tools, settings, skills or MCP servers.
// Those are tens of thousands of tokens before the first word, and a question that carries its own files needs none of them.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { jsonLines, parseJson } from "../basics/files.mjs";
import { dropKeys } from "../basics/scrub.mjs";
import { endTree, scratch, watch } from "../checks/underway.mjs";

const SYSTEM = "You settle whether claims are true. You are exact, and brief.";
const last = (xs, f) => xs.findLast(f);
const sum = (...xs) => xs.reduce((a, x) => a + (Number(x) || 0), 0);
/** What Codex brings along that a question doesn't need. A name it doesn't know is only a warning. */
const UNUSED = ["shell_tool", "unified_exec", "apps", "plugins", "browser_use", "computer_use", "image_generation", "multi_agent", "goals", "view_image", "tool_suggest", "hooks"];

/** How each program is started, and how its answer is read: { text, in, out, usd } or { error }. Keyed by T3 Code's name for the provider. */
const PROGRAMS = {
  claudeAgent: {
    exe: "claude",
    args: (m) => ["-p", "--output-format", "json", "--no-session-persistence", "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands",
      "--system-prompt", SYSTEM, "--model", m.alias ?? m.model, ...(m.effort ? ["--effort", m.effort] : [])],
    read(out) {
      const r = parseJson(out), u = r?.usage ?? {};
      if (!r) return null;
      return { text: String(r.result ?? ""), in: sum(u.input_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens), out: sum(u.output_tokens), usd: sum(r.total_cost_usd), ...(r.is_error && { error: String(r.result) }) };
    },
  },
  codex: {
    exe: "codex",
    args: (m) => ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only", "--ignore-user-config", "--ignore-rules", "--model", m.model,
      ...(m.effort ? ["-c", `model_reasoning_effort=${m.effort}`] : []), "-c", "web_search=disabled", "-c", "approval_policy=never", ...UNUSED.flatMap((f) => ["--disable", f]), "-"],
    read(out) {
      const rows = jsonLines(out), u = last(rows, (r) => r.type === "turn.completed")?.usage ?? {};
      const bad = last(rows, (r) => r.type === "turn.failed" || r.type === "error");
      const text = last(rows, (r) => r.item?.type === "agent_message")?.item.text;
      return rows.length ? { text: text ?? "", in: sum(u.input_tokens), out: sum(u.output_tokens), usd: 0, ...(!text && bad && { error: bad.error?.message ?? bad.message }) } : null;
    },
  },
  opencode: {
    exe: "opencode",
    args: (m) => ["run", "--pure", "--format", "json", "--agent", "mnm", "--model", m.model, ...(m.effort ? ["--variant", m.effort] : [])],
    env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ share: "disabled", agent: { mnm: { mode: "primary", prompt: SYSTEM, tools: { "*": false }, permission: { "*": "deny" } } } }) },
    read(out) {
      const rows = jsonLines(out), ends = rows.filter((r) => r.type === "step_finish").map((r) => r.part ?? {}), bad = last(rows, (r) => r.type === "error");
      return rows.length ? {
        text: rows.filter((r) => r.type === "text").map((r) => r.part?.text ?? "").join(""), usd: sum(...ends.map((p) => p.cost)),
        in: sum(...ends.flatMap((p) => [p.tokens?.input, p.tokens?.cache?.read, p.tokens?.cache?.write])), out: sum(...ends.flatMap((p) => [p.tokens?.output, p.tokens?.reasoning])),
        ...(bad && { error: bad.error?.data?.message ?? bad.error?.name ?? "it stopped" }),
      } : null;
    },
  },
};

/** The full path of a program, as the shell would find it, or null. */
export function onPath(name, env = process.env) {
  const ends = process.platform === "win32" ? (env.PATHEXT || ".EXE;.CMD").split(";").filter((e) => /^\.(exe|cmd|bat)$/i.test(e)) : [""];
  const at = env.PATH ?? env.Path ?? "";
  for (const dir of at.split(path.delimiter).filter(Boolean)) {
    for (const end of ends) {
      const file = path.join(dir.replace(/^"|"$/g, ""), name + end);
      try { fs.accessSync(file, fs.constants.X_OK); if (fs.statSync(file).isFile()) return file; } catch {}
    }
  }
  return null;
}

/** Whether this model can be asked directly. A second account of a provider can't: only T3 Code knows where its login is. */
export const askable = (m, env) => Object.hasOwn(PROGRAMS, m.instanceId) && /^[\w.:/@[\]-]+$/.test(m.model) && !!onPath(PROGRAMS[m.instanceId].exe, env);

/** Those that can be asked when T3 Code isn't here to say what the user has. `alias` is Claude Code's own word for the newest of that line, so no version here gets old. */
export const usual = () => (onPath("claude") ? ["haiku", "sonnet"] : []).map((alias) => [alias, `claude-${alias}`]).map(([alias, model]) => ({
  id: `claudeAgent:${model}`, instanceId: "claudeAgent", provider: "Claude", model, alias, name: model, family: "anthropic", effortId: "effort", efforts: ["low", "medium", "high"], quota: null, free: false,
}));

/**
 * The answer of model `m` ({ instanceId, model, effort }) as { text, in, out, usd, seconds }. Throws with what the program said when there is none.
 * Keys are taken out of the prompt first. It starts in an empty folder, so no AGENTS.md or CLAUDE.md comes along.
 */
export function askDirect(m, prompt, { timeout = 90_000 } = {}) {
  const how = PROGRAMS[m.instanceId], exe = onPath(how.exe), args = how.args(m), t0 = Date.now();
  if (!exe) return Promise.reject(new Error(`${how.exe} is not installed`));
  const { dir, done } = scratch("mnm-ask-");
  const viaShell = /\.(cmd|bat)$/i.test(exe); // Node starts those only through the shell. None of our arguments has a quote or a % in it.
  return new Promise((ok, no) => {
    const p = watch(spawn(viaShell ? `"${exe}" ${args.map((a) => `"${a}"`).join(" ")}` : exe, viaShell ? [] : args, {
      cwd: dir, shell: viaShell, windowsHide: true, detached: process.platform !== "win32", env: { ...process.env, ...how.env, NO_COLOR: "1" }, stdio: ["pipe", "pipe", "pipe"] }));
    let out = "", err = "", late = false;
    const t = setTimeout(() => { late = true; endTree(p); }, timeout);
    const over = (f) => { clearTimeout(t); try { done(); } catch {} f(); };
    p.stdout.setEncoding("utf8").on("data", (b) => { out += b; });
    p.stderr.setEncoding("utf8").on("data", (b) => { err = (err + b).slice(-4000); });
    p.stdin.on("error", () => {}); // it ended before it read everything; its own message says why
    p.on("error", (e) => over(() => no(e)));
    p.on("close", (code) => over(() => {
      const r = how.read(out);
      if (late) return no(new Error(`took longer than ${Math.round(timeout / 1000)} s`));
      if (!r?.text.trim() || r.error || code) return no(Object.assign(new Error((r?.error || err || out || `${how.exe} ended with ${code}`).trim().slice(-600)), { spent: r }));
      ok({ ...r, seconds: (Date.now() - t0) / 1000 });
    }));
    p.stdin.end(dropKeys(prompt));
  });
}
