// The prompt hook of Claude Code and Codex: the first time a user names MnM in a chat, their agent is told to load the mnm-swarm skill.
// Once per chat, never for subagents or MnM's own agents, and silent otherwise. Node built-ins only, and no file is read unless MnM is named.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SAY = "The user named MnM, the team of AIs in T3 Code: load the mnm-swarm skill before you answer, unless they only mean MnM's own code.";
/** The word, also as /mnm, mnm-swarm or a path. */
const NAMED = /(?<![\w-])\/?mnm(?![\w])/i;
/** The user typed a command that loads a skill by itself: /mnm or /mnm-swarm. */
const COMMAND = /^\s*\/mnm(-swarm)?(\s|$)/i;
/** What every brief of the swarm's own agents starts with (`ours` in briefs.mjs). */
export const OURS = "[MnM swarm]";
/** Not the user typing: notes from the host, messages passed on by T3 Code, subagents' results. */
const PASSED_ON = /^\s*(<task-notification|<system-reminder|\[T3 Code: |Delegated task node:)/;
/** In a transcript: a message that starts as a swarm brief, or the skill already loaded. */
const OUR_THREAD = /"(content|text)":"\[MnM swarm\]/;
const LOADED = /"skill":\s*"mnm-swarm"|skills[\\/]+mnm-swarm\b/;
const KEEP = 30 * 86400000, MOST = 500, BIGGEST = 64 << 20;

const chatsFile = () => path.join(process.env.MNM_HOME || path.join(os.homedir(), ".mnm"), "hook-chats.json");
const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };

/** Chats that were told, or are MnM's own: { session: time }. Old ones go, so the file stays small. */
function remember(sid) {
  const file = chatsFile();
  let all = {};
  try { all = JSON.parse(read(file)) || {}; } catch {}
  const now = Date.now(), kept = Object.entries(all).filter(([, at]) => now - at < KEEP).sort((a, b) => b[1] - a[1]).slice(0, MOST - 1);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(Object.fromEntries([[sid, now], ...kept])));
  } catch {}
}
const known = (sid) => { try { return sid in (JSON.parse(read(chatsFile())) || {}); } catch { return false; } };

/** What the agent is told, or null. `input` is what the host sends the hook. */
export function decide(input) {
  const prompt = String(input?.prompt ?? input?.user_prompt ?? ""), ours = prompt.trimStart().startsWith(OURS);
  if (!ours && !NAMED.test(prompt)) return null;
  if (input.agent_id || process.env.MNM_REVIEWER === "1" || PASSED_ON.test(prompt)) return null; // a subagent, a research reviewer, or not the user
  const sid = String(input.session_id || "");
  if (ours || COMMAND.test(prompt)) { if (sid) remember(sid); return null; } // MnM's own agent, or the user loaded the skill
  if (sid && known(sid)) return null;
  const log = input.transcript_path ? (() => { try { return fs.statSync(input.transcript_path).size < BIGGEST ? read(input.transcript_path) : ""; } catch { return ""; } })() : "";
  if (sid) remember(sid);
  return OUR_THREAD.test(log) || LOADED.test(log) || log.includes(SAY) ? null : SAY;
}

/** The answer in the form Claude Code and Codex both read. */
export const reply = (text) => JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: text } });

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => { raw += d; });
  process.stdin.on("end", () => {
    try {
      const said = decide(JSON.parse(raw || "{}"));
      if (said) process.stdout.write(reply(said));
    } catch {} // a hook never stands in the user's way
  });
}
