// mnm swarm setup: everything an agent can do by itself, safe to run again. Ends with what only the user can do.
import { execSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { home, t3Home } from "./mnm/config.mjs";
import { readJson, readText } from "./mnm/files.mjs";
import { getTools } from "./mnm/tools.mjs";
import * as U from "./update.mjs";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const T3_HOME = t3Home(), MNM = home();
const REPO = "https://github.com/pingdotgg/t3code";
const OLDEST = [0, 1, 16]; // the first T3 Code with View > Use Custom Frontend
const LAYOUT = "apps/web/src/components/AppSidebarLayout.tsx";
/** What the panel needs to start the server later, when the folder this runs from may be gone. Folders are copied whole. */
const APP = [
  "package.json", "swarm/cli.mjs", "swarm/server.mjs", "swarm/setup.mjs", "swarm/update.mjs", "swarm/improve.mjs", "swarm/mnm-swarm.ts", "swarm/SKILL.md", "swarm/panel.html", "swarm/mnm",
  "skills/mnm/scripts/vault.py",
];

export function checkVersion(text) {
  const v = text?.trim().replace(/^v/, "");
  if (!v) {
    throw new Error("T3 Code was not found on this computer. Ask the user to install it from https://t3.codes and open it once, or pass --t3-version <version>.");
  }
  const m = /^(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?$/.exec(v);
  if (!m) throw new Error(`"${v}" is not a T3 Code version`);
  const diff = OLDEST.map((n, i) => Number(m[i + 1]) - n).find((n) => n !== 0) ?? 0;
  if (diff < 0) throw new Error(`T3 Code ${v} is too old for the panel. Ask the user to update it to ${OLDEST.join(".")} or newer, then run this again.`);
  return v;
}

/** Changes in the checkout that are not the panel's own. */
export const foreignChanges = (status) => status.split("\n").map((l) => l.slice(3).trim())
  .filter((f) => f && f !== LAYOUT && !f.startsWith("apps/web/src/mnm/") && f !== "apps/web/vite.mnm.config.ts");

/** Where the agents on this computer look for skills. Only those that are installed. */
const AGENTS = [".claude", ".codex", ".gemini/config", ".gemini", ".cursor", ".config/opencode"];
/** Tells every agent how to hand work to MnM, with the command as it is on this computer. */
export function teach(user = os.homedir(), app = path.join(home(), "app")) {
  const command = `node "${path.join(app, "swarm/cli.mjs").replace(/\\/g, "/")}"`;
  const text = readText(path.join(SRC, "SKILL.md")).replace("{{MNM}}", command);
  const found = AGENTS.filter((a) => fs.existsSync(path.join(user, a)));
  for (const a of found) {
    const to = path.join(user, a, "skills/mnm-swarm");
    fs.mkdirSync(to, { recursive: true });
    fs.writeFileSync(path.join(to, "SKILL.md"), text);
  }
  return found;
}

function fingerprint(dir) {
  const hash = crypto.createHash("sha256");
  for (const sub of ["src", "t3", "package-lock.json"]) {
    const at = path.join(dir, sub);
    const files = fs.statSync(at).isDirectory() ? fs.readdirSync(at).sort().map((f) => path.join(at, f)) : [at];
    for (const f of files) hash.update(path.basename(f)).update(fs.readFileSync(f));
  }
  return hash.digest("hex").slice(0, 16);
}

/** `exec`, `tools` and `start` are there for tests: they run commands, download the tools, and use the installed app. */
export async function setup(args, how) {
  if (U.updating()) return put(args, how); // the update holds the lock
  if (!U.lock()) throw new Error("MnM is updating itself right now. Run this again in a few minutes.");
  try { await put(args, how); } finally { U.unlock(); }
}

/** Builds first and replaces last, so that the version that is there keeps working when something fails. */
async function put(args, { install, exec = execSync, tools: download = getTools, start }) {
  const flag = (name) => {
    const i = args.indexOf(name);
    if (i < 0) return null;
    if (!args[i + 1]) throw new Error(`${name} needs a value`);
    return args[i + 1];
  };
  fs.mkdirSync(MNM, { recursive: true });
  const log = path.join(MNM, "t3-setup.log"), stamp = path.join(MNM, "t3-panel.json");
  fs.writeFileSync(log, "");
  const run = (cmd, cwd) => {
    try {
      const out = exec(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, windowsHide: true });
      fs.appendFileSync(log, `> ${cmd}\n${out}\n`);
      return out;
    } catch (e) {
      const out = `${e.stdout ?? ""}${e.stderr ?? ""}` || e.message;
      fs.appendFileSync(log, `> ${cmd}\n${out}\n`);
      throw new Error(`"${cmd}" failed:\n${out.trim().split("\n").slice(-15).join("\n")}\nFull log: ${log}. It is safe to fix this and run setup again.`);
    }
  };

  const version = checkVersion(flag("--t3-version") ?? readText(path.join(T3_HOME, "userdata/desktop-last-started-version")));
  const old = readJson(stamp);
  const t3code = path.resolve(flag("--t3code") ?? old?.t3code ?? path.join(MNM, "t3code"));
  const dist = path.join(t3code, "apps/web/dist");
  const panel = path.join(SRC, "panel"), print = fingerprint(panel);

  const built = path.join(MNM, "t3-built");
  fs.rmSync(built, { recursive: true, force: true });
  if (old?.version === version && old.print === print && old.t3code === t3code && fs.existsSync(path.join(dist, "index.html"))) {
    console.log(`1/5 and 2/5 The panel for T3 Code ${version} is already built`);
  } else {
    console.log(`1/5 Getting T3 Code ${version} and its parts (a few minutes the first time)`);
    if (!fs.existsSync(path.join(t3code, ".git"))) {
      if (fs.existsSync(t3code) && fs.readdirSync(t3code).length) {
        throw new Error(`${t3code} is not a T3 Code checkout and not empty. Pass another folder with --t3code.`);
      }
      run(`git -c core.longpaths=true clone --quiet --depth 1 --branch "v${version}" ${REPO} "${t3code}"`);
      run("git config core.longpaths true", t3code);
    } else {
      const theirs = foreignChanges(run("git status --porcelain -uall", t3code));
      if (theirs.length) {
        throw new Error(`${t3code} has other changes (${theirs.slice(0, 3).join(", ")}). Commit them or pass another folder with --t3code.`);
      }
      fs.rmSync(path.join(t3code, "apps/web/src/mnm"), { recursive: true, force: true });
      run(`git checkout --quiet -- ${LAYOUT}`, t3code);
      run(`git fetch --quiet --depth 1 ${REPO} "refs/tags/v${version}:refs/tags/v${version}"`, t3code);
      run(`git checkout --quiet --detach "v${version}"`, t3code);
    }
    const pnpm = readJson(path.join(t3code, "package.json"))?.packageManager?.split("+")[0] ?? "pnpm";
    run(`npx -y ${pnpm} install --frozen-lockfile --ignore-scripts --filter "@t3tools/web..."`, t3code);

    console.log("2/5 Building the panel into it (about 3 minutes)");
    // A copy, because npx may run MnM from a folder that gets cleaned up.
    const work = path.join(MNM, "t3-panel");
    for (const f of ["src", "t3"]) fs.rmSync(path.join(work, f), { recursive: true, force: true });
    for (const f of ["src", "t3", "package.json", "package-lock.json"]) fs.cpSync(path.join(panel, f), path.join(work, f), { recursive: true });
    run("npm ci --ignore-scripts --no-audit --no-fund", work);
    run(`node "${path.join(work, "t3/build.mjs")}" "${t3code}" "${built}"`);
  }

  console.log("3/5 Downloading the tools the agents use, into ~/.mnm/tools");
  const { tools, missing } = await download();
  const without = missing.length ? `. Could not run here, so agents do without: ${missing.join(", ")}` : "";
  console.log(`  Ready: ${tools.map((t) => t.name).join(", ") || "none"}${without}`);

  // A build takes minutes. A run that started meanwhile must not get its workflow changed under it.
  if (U.updating() && await U.running()) { process.exitCode = U.BUSY; return; }
  console.log("4/5 Adding the swarm to T3 Code's workflows, and starting the panel's server");
  // The panel starts the server from here. npx may clean up the folder this runs from.
  const app = path.join(MNM, "app"), top = path.join(SRC, "..");
  const from = U.updating() ? { commit: process.env.MNM_UPDATE, clean: true } : await U.sourceOf(top);
  await U.swap(app, {
    workflow: install, run: start,
    fill(to) {
      for (const f of path.resolve(top) === path.resolve(app) ? fs.readdirSync(app) : APP) fs.cpSync(path.join(top, f), path.join(to, f), { recursive: true });
      if (path.resolve(top) !== path.resolve(app)) fs.writeFileSync(path.join(to, "installed.json"), JSON.stringify(from, null, 2));
    },
  });
  const taught = teach();
  if (taught.length) console.log(`  Agents that now know how to use MnM: ${taught.map((a) => a.split("/")[0] === ".config" ? "opencode" : a.slice(1)).join(", ")}`);

  console.log("5/5 Putting the panel in its place");
  if (fs.existsSync(built)) {
    fs.rmSync(U.aside(), { recursive: true, force: true });
    await U.move(built, U.aside());
    fs.writeFileSync(stamp, JSON.stringify({ version, print, t3code }, null, 2));
  }
  if (!U.updating()) U.showPanel();
  U.settled();

  const menu = process.platform === "darwin" ? "" : " (tap Alt to see the menu)";
  const left = [`In T3 Code choose View > Use Custom Frontend${menu}, paste this folder, then click Trust and Use:\n     ${dist}`];
  const settings = readText(path.join(T3_HOME, "userdata/settings.json"));
  if (!/"workflowsEnabled"\s*:\s*true/.test(settings)) left.unshift("In T3 Code open Settings > Labs and turn on Workflows.");
  console.log(`\nMNM SWARM READY\nOnly the user can do the rest. Tell them:\n${left.map((t, i) => `  ${i + 1}. ${t}`).join("\n")}`);
  console.log("If the panel is already showing, they only need to restart T3 Code.\nThe panel starts MnM by itself when T3 Code opens. After a T3 Code update: run this setup again.");
}
