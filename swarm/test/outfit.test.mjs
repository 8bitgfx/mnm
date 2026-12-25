// What an AI starts with: only what its part needs, nothing of the user's own setup, and no trace of it in the work.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { outfit, PROMPT, SETTINGS } from "../mnm/agents/outfit.mjs";
import { collect, dressed, undressed } from "../mnm/run/repo.mjs";
import { git, project, tmp, write } from "./fake-swarm.mjs";

const ITEMS = [["mcp", "t3-code", "on"], ["mcp", "fastsh", "on"], ["mcp", "meshy", "demand"], ["mcp", "roblox-studio", "off"], ["plugin", "drip@x", "off"], ["skill", "mnm-swarm", "on"], ["skill", "apple-design", "off"]]
  .map(([kind, name, mode]) => ({ kind, name, mode }));
const of = (who, text) => { const f = outfit(ITEMS, { who, text, userHome: "/home/u" }); return { settings: JSON.parse(f[SETTINGS]), tools: /^tools: (.*)$/m.exec(f[PROMPT])[1].split(", "), prompt: f[PROMPT] }; };

test("each part gets its own prompt and tools, and the user's setup stays out", () => {
  const w = of("Build the parser", "Write src/parse.js");
  assert.deepEqual(w.tools, ["Read", "Glob", "Grep", "Bash", "Edit", "Write", "mcp__fastsh", "mcp__t3-code__t3_submit_output", "mcp__t3-code__t3_background_wait"]);
  assert.match(w.prompt, /You are the Worker in MnM/);
  assert.equal(w.settings.agent, "mnm"); assert.equal(w.settings.disableAllHooks, true); assert.equal(w.settings.autoMemoryEnabled, false);
  assert.ok(outfit(ITEMS, { who: "Checker", brief: "The whole job" })[".claude/job.md"].includes("The whole job") && w.prompt.includes(".claude/job.md"), "a summed-up memory finds its job again");
  assert.deepEqual(w.settings.claudeMdExcludes, ["/home/u/.claude/CLAUDE.md", "/home/u/.claude/rules/**"].map((f) => f));
  assert.deepEqual(w.settings.deniedMcpServers.map((x) => x.serverName), ["meshy", "roblox-studio"]);
  assert.deepEqual(w.settings.enabledPlugins, { "drip@x": false });
  assert.ok(of("Make the model", "Make the chair with meshy").tools.includes("mcp__meshy"), "the job names it");
  assert.ok(of("Read up", "Port the published method from the paper").tools.includes("WebSearch"));
  assert.deepEqual(of("Explainer").tools, ["mcp__t3-code__t3_submit_output"], "only words: no tools");
  assert.ok(!of("Questioner").tools.includes("Edit") && of("Lead").tools.includes("WebSearch"));
});

const FILES = { [SETTINGS]: "{}\n", [PROMPT]: "x\n" };
const start = async (dir) => {
  const br = await dressed(dir, "r1", "HEAD", FILES), copy = path.join(fs.mkdtempSync(path.join(tmp, "copy-")), "c");
  git(dir, "worktree", "add", "-q", "--detach", copy, br);
  return copy;
};
const clean = (dir, head) => { assert.doesNotMatch(git(dir, "log", "--name-only", "--format=%s", head).toString(), /\.claude|starts with/); assert.doesNotMatch(git(dir, "ls-tree", "-r", "--name-only", head).toString(), /\.claude/); };

test("the outfit is there from the start and never in the work, also when the AI commits, merges or goes on later", async () => {
  const dir = project(), base = git(dir, "rev-parse", "HEAD").toString().trim(), copy = await start(dir);
  assert.ok(fs.existsSync(path.join(copy, PROMPT)));
  let c = await collect(dir, copy, base, "nothing", []);
  assert.deepEqual([c.changed, c.head], [[], base]);
  write(copy, "one.js", "1\n");
  c = await collect(dir, copy, base, "one", []);
  assert.deepEqual(c.changed, ["one.js"]); clean(dir, c.head);
  assert.ok(fs.existsSync(path.join(copy, PROMPT)), "it may go on in there");
  write(copy, "two.js", "2\n");
  c = await collect(dir, copy, base, "two", []);
  assert.deepEqual(c.changed, ["one.js", "two.js"]); clean(dir, c.head);

  const other = await start(dir), me = ["-c", "user.name=t", "-c", "user.email=t@t"];
  git(dir, "branch", "side", c.head);
  write(other, "three.js", "3\n"); git(other, "add", "-A"); git(other, ...me, "commit", "-qm", "mine");
  git(other, ...me, "merge", "-q", "--no-ff", "-m", "join", "side");
  c = await collect(dir, other, "side", "three", []);
  assert.deepEqual(c.changed, ["three.js"]); clean(dir, c.head);
  assert.match(git(dir, "merge-base", c.head, "side").toString(), new RegExp(git(dir, "rev-parse", "side").toString().trim()), "what it merged in counts as merged");
  await undressed(dir, "r1");
  assert.equal(git(dir, "branch", "--list", "mnm/r1/*").toString(), "");
});

test("no command fills an AI's memory: each program gets a limit, where it has a setting for one", () => {
  const files = (driver) => Object.values(outfit([], { who: "Checker", driver, userHome: "/home/u", t3: "/none" }))[0];
  assert.equal(of("Checker").settings.env.BASH_MAX_OUTPUT_LENGTH, "12000");
  assert.match(files("codex"), /^tool_output_token_limit = 3000$/m); assert.ok(files("codex").indexOf("tool_output") < files("codex").indexOf("["), "above the first section, or it belongs to that");
  assert.equal(JSON.parse(files("opencode")).tool_output.max_bytes, 12000);
});

test("a settings file the project has itself is left alone", async () => {
  const dir = project(); write(dir, SETTINGS, "{\"theirs\":1}\n"); git(dir, "add", "-Af"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x");
  const copy = await start(dir);
  assert.match(fs.readFileSync(path.join(copy, SETTINGS), "utf8"), /theirs/);
  write(copy, "one.js", "1\n");
  assert.deepEqual((await collect(dir, copy, "HEAD", "one", [])).changed, ["one.js"]);
});

test("every file of a setup is in the note that says it isn't the project's", async () => {
  const { setupNote } = await import("../mnm/agents/outfit.mjs");
  for (const driver of ["claudeAgent", "codex", "opencode"]) for (const f of Object.keys(outfit([], { who: "Lead", driver, text: "x", brief: "y" }))) assert.ok(setupNote(driver).includes(f), `${driver}: ${f}`);
  assert.match(setupNote("antigravity"), /_agents\//);
  assert.equal(setupNote("cursor"), "", "nothing is put there for a program MnM can't dress");
});
