// `mnm` without arguments: looks at what is on this computer, sets up the swarm as far as it fits, and ends with what
// only the user can do. The research skill is deprecated: only `--research` adds it, and an install that is there stays as it is.
// The one thing it asks, and only in a terminal, is whether it may install a missing program. Every choice is left to the panel and to first use.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SWARM = fileURLToPath(new URL("../swarm/cli.mjs", import.meta.url));
const WIN = process.platform === "win32", MAC = process.platform === "darwin";

/** What each program is for, and how to get it: one command where there is one, else a page. */
export const NEEDS = {
  t3: { name: "T3 Code", for: "the team of AIs and its panel", winget: "T3Tools.T3Code", brew: "--cask t3-code", page: "https://t3.codes" },
  git: { name: "git", for: "keeping each job of the team on its own branch", winget: "Git.Git", brew: "git", page: "https://git-scm.com/downloads" },
  node: { name: "Node 22 or newer", for: "the team of AIs", winget: "OpenJS.NodeJS.LTS", brew: "node", page: "https://nodejs.org" },
  python: { name: "Python 3.9 or newer", for: "the research skill's checks", winget: "Python.Python.3.13", brew: "python", page: "https://www.python.org/downloads" },
};

const works = (bin, ...args) => spawnSync(bin, args, { stdio: "ignore", windowsHide: true }).status === 0;
/** True when a version such as "Python 3.12.1" or "v22.0.0" is at least a.b. */
export function atLeast(text, a, b) {
  const [x = 0, y = 0] = (/(\d+)\.(\d+)/.exec(text ?? "") ?? []).slice(1).map(Number);
  return x > a || (x === a && y >= b);
}

/** The command that installs it here, or null when there is only the page. */
export function command(need, { win = WIN, mac = MAC, has = works } = {}) {
  if (win && has("winget", "--version")) return `winget install -e --id ${need.winget}`;
  if (mac && has("brew", "--version")) return `brew install ${need.brew}`;
  return null;
}

/** An installer changes the PATH of new terminals only, so look where it puts things. */
function refreshPath() {
  const local = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData/Local"), files = process.env.ProgramFiles ?? "C:/Program Files";
  const python = path.join(local, "Programs/Python");
  const more = WIN
    ? [path.join(files, "Git/cmd"), ...(fs.existsSync(python) ? fs.readdirSync(python).map((d) => path.join(python, d)) : [])]
    : ["/opt/homebrew/bin", "/usr/local/bin"];
  process.env.PATH = [process.env.PATH, ...more.filter((d) => fs.existsSync(d))].join(path.delimiter);
}

/** Runs `mnm swarm ...` as a program of its own. False when it failed, or when this Node is too old for it. */
export function swarm(args) {
  if (!atLeast(process.version, 22, 0)) { console.error(`The team of AIs needs Node 22 or newer. This is ${process.version}.`); return false; }
  return spawnSync(process.execPath, [SWARM, ...args], { stdio: "inherit", windowsHide: true }).status === 0;
}

/** The swarm's own finder also reads the installed app, so T3 Code need not have been opened yet. */
const t3Version = async () => (await import("../swarm/frontend.mjs")).findT3().version;

/**
 * The whole setup. `m` is what bin/mnm.mjs knows about the research skill, and `m.research` whether it was asked for;
 * `io` is the outside world, which tests replace.
 * Returns true when at least one of the two tools works now.
 */
export async function everything(m, io = {}) {
  const { person = !!(process.stdin.isTTY && process.stdout.isTTY), has = works, t3 = t3Version, node = process.version, team = swarm, get = command,
    run = (cmd) => spawnSync(cmd, { stdio: "inherit", shell: true }).status === 0 } = io;
  let rl = null;
  const ask = io.ask ?? (async (q) => {
    rl ??= (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stdout });
    return (await rl.question(q)).trim();
  });
  console.log("Setting up MnM. This takes about a minute.\n");

  const missing = [];
  const check = async (key, look) => {
    let found = await look();
    if (found) return found;
    const need = NEEDS[key], cmd = get(need);
    if (cmd && person && /^y(es)?$/i.test(await ask(`${need.name} is missing. It is for ${need.for}. Install it now with "${cmd}"? [y/N] `))) {
      run(cmd);
      refreshPath();
      found = await look();
      if (!found) console.log(`${need.name} isn't found yet. If it did install, open a new terminal and run this again.`);
    }
    if (!found) missing.push(`${need.name}, for ${need.for}. ${cmd ? `Run: ${cmd}` : `Get it: ${need.page}`}`);
    return found;
  };
  const python = m.research && (await check("python", () => atLeast(m.python(), 3, 9)));
  // Without Node 22 nobody can look for T3 Code, so then that isn't called missing.
  const app = (await check("node", () => atLeast(node, 22, 0))) && (await check("t3", t3));
  if (app) await check("git", () => has("git", "--version"));

  let skill = false, notes = [];
  if (!m.research) console.log(`Research skill: not added. It is deprecated; to add it anyway: ${m.cli} --research`);
  else if (!m.agents.length) console.log("Research skill: skipped. There is no Claude Code, Codex, Gemini CLI, Cursor, Antigravity or OpenCode here yet.");
  else if (python) {
    console.log(`Adding the research skill to ${m.labels(m.agents)}`);
    notes = m.install((line) => { if (line.includes("NOT registered")) console.log(`  ${line.replace("[ok] ", "")}`); });
    skill = true;
  }

  const ready = !!app && team(["setup", "--no-steps"]);

  rl?.close();

  if (missing.length) console.log(`\nStill missing:\n${missing.map((x) => `  - ${x}`).join("\n")}\nAfter that, run this again: ${m.cli}`);
  if (app && !ready) console.log(`\nThe team of AIs isn't set up yet. The message above says why. After that, run this again: ${m.cli}`);
  for (const n of notes) console.log(`\nOnly the user can do this: ${n}`);
  if (skill) console.log('\nMNM SKILL READY. Tell your agent: "Use mnm. <your question>". It asks the user which models may review, at first use.');
  if (ready) {
    console.log("");
    team(["steps", ...(person ? ["--wait"] : [])]);
  }
  if (!skill && !ready) process.exitCode = 1;
  return skill || ready;
}
