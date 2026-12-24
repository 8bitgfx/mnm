// Runs the T3 CLI, without a shell.
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { t3Home } from "./config.mjs";
import { readJson } from "./files.mjs";

/** On Windows it skips cmd.exe, which would mangle quotes and line breaks in the goal. */
function launch(args) {
  if (process.env.MNM_T3) return { exe: process.execPath, args: [process.env.MNM_T3, ...args], env: process.env }; // a stand-in, for tests
  const launcher = path.join(os.homedir(), ".t3", "bin", "t3.cmd");
  if (process.platform === "win32" && fs.existsSync(launcher)) {
    const line = fs.readFileSync(launcher, "utf8").split(/\r?\n/).find((l) => /^"[^"]+\.exe" "/i.test(l));
    if (!line) throw new Error(`Could not read ${launcher}. Open T3 Code once to update it.`);
    const [exe, script] = [...line.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    return { exe, args: [script, ...args], env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", T3CODE_DESKTOP_CLI_LAUNCHER: "1" } };
  }
  return { exe: "t3", args, env: process.env };
}

export function t3(args) {
  const l = launch(args);
  return execFileSync(l.exe, l.args, { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: l.env });
}

/** An error is `late` when T3 Code was cut off after `timeout`: then it may have done what it was asked. `input`: what goes in where an argument is "-", for text that is too long for a command line. */
export function t3Async(args, { timeout = 60000, input } = {}) {
  const l = launch(args);
  return new Promise((resolve, reject) => {
    const p = execFile(l.exe, l.args, { encoding: "utf8", windowsHide: true, timeout, maxBuffer: 1 << 26, env: l.env }, (e, stdout, stderr) =>
      e ? reject(Object.assign(new Error((stderr || e.message).trim()), { late: !!e.killed })) : resolve(stdout));
    if (input !== undefined) { p.stdin.on("error", () => {}); p.stdin.end(input); }
  });
}

/** Whether the user turned on Settings > Labs > Workflows. Null when T3 Code has no settings yet. */
export function workflowsOn() {
  const settings = readJson(path.join(t3Home(), "userdata/settings.json"));
  return settings ? settings.workflowsEnabled === true : null;
}
