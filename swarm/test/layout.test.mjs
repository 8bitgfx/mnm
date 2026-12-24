// Around the swarm: one version everywhere, `npm run bump` all or nothing, docs/ARCHITECTURE.md complete with links that work, and `mnm uninstall`.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { filesIn } from "../mnm/basics/files.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (f, root = ROOT) => fs.readFileSync(path.join(root, f), "utf8");
const PLACES = ["package.json", "README.md"];

test("one version everywhere", () => {
  const { version } = JSON.parse(read("package.json"));
  assert.match(read("README.md"), new RegExp(`badge/version-${version.replaceAll(".", "\\.")}-`));
});

test("no file holds the leftovers of a merge", () => {
  const files = execFileSync("git", ["ls-files", "-z", "*.md", "*.mjs", "*.ts", "*.tsx", "*.css", "*.json", "*.yml", "*.py"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f) => /^(<{7}|>{7}) /m.test(read(f))), []);
});

test("bump raises the version in every place or in none", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-bump-"));
  try {
    for (const f of [...PLACES, "bin/bump.mjs"]) fs.cpSync(path.join(ROOT, f), path.join(tmp, f));
    const [major, minor] = JSON.parse(read("package.json", tmp)).version.split(".");
    const now = `${major}.${Number(minor) + 1}.0`;
    execFileSync(process.execPath, [path.join(tmp, "bin/bump.mjs"), "minor"], { stdio: "ignore" });
    for (const f of PLACES) assert.ok(read(f, tmp).includes(now), f);
    fs.writeFileSync(path.join(tmp, "README.md"), "no number");
    assert.notEqual(spawnSync(process.execPath, [path.join(tmp, "bin/bump.mjs")], { stdio: "ignore" }).status, 0);
    assert.ok(read("package.json", tmp).includes(now), "nothing changed");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("the map names every helper, and links in the docs work", () => {
  const map = read("docs/ARCHITECTURE.md");
  for (const f of filesIn(path.join(ROOT, "swarm/mnm")).filter((f) => /\.(mjs|py)$/.test(f))) {
    const stem = path.basename(f).replace(/\.\w+$/, "");
    assert.match(map, new RegExp(`\`${stem}(\`|\\.)`), `${f} is missing in docs/ARCHITECTURE.md`);
  }
  const docs = ["README.md", "AGENTS.md", ...fs.readdirSync(path.join(ROOT, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)];
  for (const md of docs) {
    for (const [, target] of read(md).matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) {
      assert.ok(fs.existsSync(path.join(ROOT, path.dirname(md), target)), `Broken link ${target} in ${md}`);
    }
  }
});

test("uninstall takes away what the old research skill left, and nothing else", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-old-"));
  const put = (f, v) => { fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true }); fs.writeFileSync(path.join(home, f), typeof v === "string" ? v : JSON.stringify(v)); };
  const guard = { type: "command", command: `"python" "${home}/.claude/skills/mnm/scripts/guard.py" stop --host claude` };
  put(".claude/skills/mnm/SKILL.md", "old");
  put(".claude/skills/mnm-swarm/SKILL.md", "the swarm's");
  put(".codex/skills/mnm/SKILL.md", "old");
  put(".claude/settings.json", { hooks: { Stop: [{ hooks: [guard, { type: "command", command: "mine" }] }], SessionStart: [{ hooks: [guard] }] } });
  put(".gemini/settings.json", { mcpServers: { mnm: { command: "python", args: ["/x/skills/mnm/scripts/mcp_server.py"] }, other: { command: "x" } } });
  const mnm = (...args) => execFileSync(process.execPath, [path.join(ROOT, "bin/mnm.mjs"), ...args], {
    encoding: "utf8", env: { ...process.env, HOME: home, USERPROFILE: home, MNM_SKIP_MCP_REGISTER: "1" },
  });
  try {
    assert.match(mnm("uninstall", "--dry-run"), /would remove[^]*still here/);
    assert.ok(fs.existsSync(path.join(home, ".claude/skills/mnm/SKILL.md")), "a dry run changes nothing");
    assert.match(mnm("uninstall"), /\[removed\][^]*gone/);
    assert.deepEqual(fs.readdirSync(path.join(home, ".claude/skills")), ["mnm-swarm"]);
    assert.equal(fs.existsSync(path.join(home, ".codex/skills/mnm")), false);
    assert.deepEqual(JSON.parse(read(".claude/settings.json", home)).hooks, { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] });
    assert.deepEqual(JSON.parse(read(".gemini/settings.json", home)).mcpServers, { other: { command: "x" } });
    assert.match(mnm("uninstall"), /Nothing of the old research skill is here/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test("an argument mnm doesn't know removes and updates nothing", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-args-"));
  const skill = path.join(home, ".claude/skills/mnm/SKILL.md"), installed = path.join(home, ".mnm/app/swarm/cli.mjs");
  for (const f of [skill, installed]) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, "old"); }
  const mnm = (...args) => spawnSync(process.execPath, [path.join(ROOT, "bin/mnm.mjs"), ...args], {
    encoding: "utf8", timeout: 30000, env: { ...process.env, HOME: home, USERPROFILE: home, MNM_HOME: path.join(home, ".mnm"), T3CODE_HOME: path.join(home, ".t3"), T3CODE_WORKFLOWS: "", MNM_SKIP_MCP_REGISTER: "1" },
  });
  try {
    for (const args of [["uninstall", "--dryrun"], ["uninstall", "claude-code"], ["uninstall", "--agent"], ["swarm", "uninstall", "--dry-run"], ["swarm", "update", "--chek"], ["update", "--dry-run"]]) {
      const r = mnm(...args);
      assert.notEqual(r.status, 0, args.join(" "));
      assert.match(r.stderr, /nothing was (removed|changed)/i, args.join(" "));
      assert.ok(fs.existsSync(skill) && fs.existsSync(installed), args.join(" "));
    }
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test("asking for the version, or for a dry run of setup, sets nothing up", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-ask-"));
  const skill = path.join(home, ".claude/skills/mnm/SKILL.md");
  fs.mkdirSync(path.dirname(skill), { recursive: true });
  fs.writeFileSync(skill, "old"); // setup takes this away first thing
  const mnm = (...args) => spawnSync(process.execPath, [path.join(ROOT, "bin/mnm.mjs"), ...args], {
    encoding: "utf8", timeout: 30000, env: { HOME: home, USERPROFILE: home, MNM_HOME: path.join(home, ".mnm"), PATH: home, MNM_SKIP_MCP_REGISTER: "1" },
  });
  try {
    for (const v of ["--version", "-v"]) assert.equal(mnm(v).stdout.trim(), JSON.parse(read("package.json")).version, v);
    const dry = mnm("--dry-run");
    assert.match(dry.stderr, /nothing was changed/);
    assert.equal(dry.status, 2);
    assert.ok(fs.existsSync(skill));
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
