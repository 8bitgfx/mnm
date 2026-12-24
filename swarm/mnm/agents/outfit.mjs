// What an AI of MnM starts with: MnM's own system prompt, the tools its part needs, and nothing of the user's own setup (skills, plugins, hooks,
// personal instructions, other tool servers). It lies in the first commit of the copy T3 Code makes for it (`outfit` in repo.mjs), and never
// reaches the work. Measured with a job of two turns: 22,793 tokens a turn before, 8,820 after, and every later turn reads them again.
import os from "node:os";
import path from "node:path";
import { named } from "../computer/around.mjs";
import { bareFiles } from "./bare.mjs";
import { shellEnv } from "../kit/hook.mjs";
import { roleOf } from "./roles.mjs";

export const SETTINGS = ".claude/settings.local.json", PROMPT = ".claude/agents/mnm.md", JOB = ".claude/job.md";
/** Tokens an AI's memory may hold before it is summed up. Every step reads all of it again: in a run of 392 million tokens what lay above this was a quarter of Claude's. */
const MEMORY = 130000;

const LOOK = ["Read", "Glob", "Grep", "Bash"], WRITE = ["Edit", "Write"], WEB = ["WebSearch", "WebFetch"];
const HAND_IN = "mcp__t3-code__t3_submit_output", WAIT = "mcp__t3-code__t3_background_wait";
/** Builders look things up in the installed packages (kit docs). The web is for a job that says so. */
const ONLINE = /https?:|\bpapers?\b|\barxiv\b|\bliterature\b|\bstate of the art\b|\bresearch\b|\bpublished\b|\bweb ?site\b|\bonline\b/i;
const TOOLS = {
  Explainer: [], "Question check": [], Approver: [], Dispatcher: LOOK, Librarian: LOOK, Aristotle: LOOK,
  Questioner: [...LOOK, ...WEB], Lead: [...LOOK, ...WRITE, ...WEB], Wildcard: [...LOOK, ...WRITE, ...WEB], Helper: [...LOOK, ...WRITE, ...WEB], Checker: [...LOOK, ...WRITE, ...WEB],
  Worker: [...LOOK, ...WRITE],
};

const prompt = (role, tools) => `---
name: mnm
description: The ${role} of an MnM run
tools: ${tools.join(", ")}
---

You are the ${role} in MnM, a team of AIs. The message you get is the whole job.

- Code and other AIs read you, no human does. No text between tool calls.
${tools.includes("Read") ? "- Calls that don't depend on each other go in one message. Search first, then read the lines around the hit. Read nothing twice, and print only what decides something: a tool's output is paid for again on every later step.\n" : ""}${tools.includes("Edit") ? "- Read a file before you edit it. Edit changes a part, Write makes a whole file.\n" : ""}${tools.includes("Read") ? `- Your memory was summed up? Read ${JOB} first: the job, word for word.\n` : ""}- You are done when the fields the job asks for are submitted.
`;

/** Where those files are, said to the AI: the first one that looked for "the shortest file of this project" named one of them. */
export const setupNote = (driver) => { const at = { claudeAgent: `${SETTINGS}, ${PROMPT} and ${JOB}`, codex: ".codex/config.toml", opencode: ".opencode/opencode.json", antigravity: "_agents/" }[driver]; return at ? `\n\n(${at} here: your setup, not the project's.)` : ""; };

/** Files for the start of `who`'s copy: { path: content }. `text`: the job, because a tool or skill of the user's comes along only when the job names it, or when they switched it on for MnM. */
export function outfit(items, { who, driver = "claudeAgent", text = "", brief = "", ...opts }) {
  const asked = new Set(named(items.filter((x) => x.mode === "demand").map((x) => x.name), text)), picked = items.map((x) => ({ ...x, mode: x.mode === "on" || asked.has(x.name) ? "on" : "off" }));
  return driver === "claudeAgent" ? claude(picked, who, text, brief, opts) : bareFiles(picked, driver, { ...opts, brief });
}

function claude(items, who, text, brief, { userHome = os.homedir() }) {
  const role = TOOLS[who] ? who : roleOf(who), tools = [...TOOLS[role]];
  const has = (x) => tools.length && x.name !== "mnm-swarm" && x.mode === "on"; // nobody in a run starts a run
  const of = (kind, yes) => items.filter((x) => x.kind === kind && !!has(x) === yes && x.name !== "t3-code").map((x) => x.name);
  if (role === "Worker" && ONLINE.test(text)) tools.push(...WEB);
  if (/\.ipynb\b|\bnotebooks?\b/i.test(text) && tools.includes("Edit")) tools.push("NotebookEdit");
  tools.push(...of("mcp", true).map((n) => `mcp__${n}`), HAND_IN);
  if (tools.includes("Bash")) tools.push(WAIT);
  const skills = of("skill", true), plugins = of("plugin", true);
  if (skills.length || plugins.length) tools.push("Skill");
  const settings = {
    agent: "mnm", disableAllHooks: true, autoMemoryEnabled: false, disableBundledSkills: true, disableClaudeAiConnectors: true, includeGitInstructions: false, autoCompactWindow: MEMORY,
    claudeMdExcludes: ["CLAUDE.md", "rules/**"].map((f) => path.join(userHome, ".claude", f).replace(/\\/g, "/")),
    deniedMcpServers: of("mcp", false).map((serverName) => ({ serverName })),
    enabledPlugins: Object.fromEntries(of("plugin", false).map((n) => [n, false])),
    skillOverrides: Object.fromEntries(of("skill", false).map((n) => [n, "off"])),
    env: { CLAUDE_CODE_ENABLE_CFC: "0", ...(tools.includes("Bash") && shellEnv(brief)) },
  };
  return { [SETTINGS]: `${JSON.stringify(settings, null, 2)}\n`, [PROMPT]: prompt(role, tools), ...(brief && tools.includes("Read") && { [JOB]: brief }) };
}
