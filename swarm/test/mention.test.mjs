// The prompt hook: once per chat when the user names MnM, never for subagents or MnM's own agents; and how setup puts it in and takes it out.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { COMMAND, hookUp, unhook } from "../mnm/contact/hookup.mjs";
import { decide, SAY } from "../mnm/contact/mention.mjs";
import { folder, withHome } from "./helpers.mjs";

const SCRIPT = fileURLToPath(new URL("../mnm/contact/mention.mjs", import.meta.url));
const say = (prompt, sid = "chat", more = {}) => decide({ session_id: sid, prompt, ...more });

test("the first mention of MnM in a chat says one line, and nothing after it", () => withHome({}, () => {
  assert.equal(say("what is the weather"), null, "no MnM, no word");
  assert.equal(say("ask mnm whether the cache is worth it"), SAY);
  assert.equal(say("and ask MnM again"), null, "not twice in one chat");
  assert.equal(say("MnM's build looks done", "other"), SAY, "another chat is told once too");
  for (const [i, p] of ["mnmx is a word", "commnm", "the mnms are here"].entries()) assert.equal(say(p, `w${i}`), null, p);
  for (const [i, p] of ["use mnm-swarm", "npx -y github:8bitgfx/MNM-Singularity doctor", "Build With MnM: a game"].entries()) assert.equal(say(p, `y${i}`), SAY, p);
  assert.ok(SAY.length < 200, "one short line");
  assert.ok(fs.existsSync(path.join(process.env.MNM_HOME, "hook-chats.json")));
}));

test("subagents, MnM's own agents and passed-on messages are never told", () => withHome({}, () => {
  assert.equal(say("use mnm here", "sub", { agent_id: "a1" }), null);
  assert.equal(say("[MnM swarm] You are the Lead. Is mnm right here?", "lead"), null);
  assert.equal(say("Tell mnm the numbers", "lead"), null, "a later message to MnM's own agent, in the same chat");
  for (const p of ["[T3 Code: this message came through T3 Code's tools] mnm is done", "<task-notification> mnm", "Delegated task node:1 (mnm) completed"]) assert.equal(say(p, "x"), null, p);
  assert.equal(say("now use mnm", "x"), SAY, "a passed-on message doesn't use up the chat's one line");
  const before = process.env.MNM_REVIEWER;
  process.env.MNM_REVIEWER = "1";
  try { assert.equal(say("mnm", "reviewer"), null, "a research reviewer"); } finally { if (before === undefined) delete process.env.MNM_REVIEWER; else process.env.MNM_REVIEWER = before; }
}));

test("the transcript says when the chat is MnM's own or already has the skill, also after the chat list was lost", () => withHome({}, () => {
  const log = (lines) => { const f = path.join(folder({}), "t.jsonl"); fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n")); return f; };
  const ours = log([{ type: "user", message: { role: "user", content: "[MnM swarm] You are a Worker." } }]);
  const codex = log([{ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "[MnM swarm] You are the Scout." }] } }]);
  const loaded = log([{ type: "assistant", message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "mnm-swarm" } }] } }]);
  const talk = log([{ type: "user", message: { role: "user", content: "a chat that quotes the marker: every brief starts with [MnM swarm]" } }]);
  assert.equal(say("go on, mnm", "t1", { transcript_path: ours }), null);
  assert.equal(say("go on, mnm", "t2", { transcript_path: codex }), null);
  assert.equal(say("go on, mnm", "t3", { transcript_path: loaded }), null);
  assert.equal(say("go on, mnm", "t4", { transcript_path: talk }), SAY);
  assert.equal(say("go on, mnm", "t5", { transcript_path: path.join(folder({}), "gone.jsonl") }), SAY);
}));

test("/mnm and /mnm-swarm load the skill themselves, so the hook only remembers the chat", () => withHome({}, () => {
  assert.equal(say("/mnm build a level editor", "c"), null);
  assert.equal(say("is mnm done?", "c"), null);
  assert.equal(say("/mnm-swarm", "d"), null);
  assert.equal(say("mnm?", "d"), null);
}));

test("the chat list stays small: old chats go", () => withHome({}, () => {
  const file = path.join(process.env.MNM_HOME, "hook-chats.json"), old = Date.now() - 40 * 86400000;
  fs.writeFileSync(file, JSON.stringify(Object.fromEntries([["old", old], ...Array.from({ length: 600 }, (_, i) => [`c${i}`, Date.now() - i])])));
  assert.equal(say("mnm", "new"), SAY);
  const kept = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(Object.keys(kept).length, 500);
  assert.ok(kept.new && !kept.old && kept.c0 && !kept.c599);
  assert.equal(say("mnm", "old"), SAY, "a chat a month old may be told again");
}));

test("the hook as Claude Code and Codex run it: JSON in, one line of JSON out, or nothing, and never a failure", () => withHome({}, () => {
  const run = (input) => execFileSync(process.execPath, [SCRIPT], { input, encoding: "utf8", env: process.env });
  assert.deepEqual(JSON.parse(run(JSON.stringify({ session_id: "s", prompt: "ask MnM" }))), { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: SAY } });
  assert.equal(run(JSON.stringify({ session_id: "s", prompt: "ask MnM" })), "");
  assert.equal(run(JSON.stringify({ session_id: "s2", prompt: "hello" })), "");
  assert.equal(run("not json"), "");
}));

test("setup adds the hook and /mnm next to the user's own hooks, once, and takes only its own out again", () => {
  const user = folder({
    ".claude/settings.json": { model: "x", hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: "mine" }] }], Stop: [{ hooks: [{ type: "command", command: "stop" }] }] } },
    ".claude/commands/other.md": "mine",
    ".codex/config.toml": "",
  });
  const script = path.join(user, "mnm-home/app/swarm/mnm/contact/mention.mjs"), settings = path.join(user, ".claude/settings.json");
  const notes = hookUp(user, script);
  assert.match(notes.join(), /trust/, "Codex asks once");
  const once = fs.readFileSync(settings, "utf8"), cfg = JSON.parse(once);
  assert.equal(cfg.model, "x");
  assert.deepEqual(cfg.hooks.UserPromptSubmit.map((g) => g.hooks[0].command), ["mine", `node "${script.replace(/\\/g, "/")}"`]);
  assert.deepEqual(cfg.hooks.Stop, [{ hooks: [{ type: "command", command: "stop" }] }]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(user, ".codex/hooks.json"), "utf8")).hooks.UserPromptSubmit.length, 1);
  assert.equal(fs.readFileSync(path.join(user, ".claude/commands/mnm.md"), "utf8"), COMMAND);
  assert.match(COMMAND, /mnm-swarm skill/);

  const stamp = fs.statSync(settings).mtimeMs;
  assert.deepEqual(hookUp(user, script), [], "again: nothing to say");
  assert.equal(fs.readFileSync(settings, "utf8"), once);
  assert.equal(fs.statSync(settings).mtimeMs, stamp, "not even written");
  hookUp(user, path.join(user, "elsewhere/swarm/mnm/contact/mention.mjs"));
  assert.equal(JSON.parse(fs.readFileSync(settings, "utf8")).hooks.UserPromptSubmit.length, 2, "a moved MnM replaces its hook");

  unhook(user);
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, "utf8")).hooks, { UserPromptSubmit: [{ hooks: [{ type: "command", command: "mine" }] }], Stop: [{ hooks: [{ type: "command", command: "stop" }] }] });
  assert.equal(JSON.parse(fs.readFileSync(path.join(user, ".codex/hooks.json"), "utf8")).hooks, undefined);
  assert.equal(fs.existsSync(path.join(user, ".claude/commands/mnm.md")), false);
  assert.equal(fs.readFileSync(path.join(user, ".claude/commands/other.md"), "utf8"), "mine");
});

test("setup leaves alone what isn't its own: a broken settings file, the user's own /mnm, an agent that isn't there", () => {
  const user = folder({ ".claude/settings.json": "{ broken", ".claude/commands/mnm.md": "my own mnm command" });
  assert.match(hookUp(user, "/x/mention.mjs").join(), /isn't plain JSON/);
  assert.equal(fs.readFileSync(path.join(user, ".claude/settings.json"), "utf8"), "{ broken");
  assert.equal(fs.readFileSync(path.join(user, ".claude/commands/mnm.md"), "utf8"), "my own mnm command");
  assert.equal(fs.existsSync(path.join(user, ".codex")), false);
  unhook(user);
  assert.equal(fs.readFileSync(path.join(user, ".claude/commands/mnm.md"), "utf8"), "my own mnm command");
});
