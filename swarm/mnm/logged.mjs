// Runs a script with its output in a log: node logged.mjs <log> <script> [args]. For background jobs on Windows, where `cmd >> log` locks
// the file, so the job itself and the next one can't write to it. Node 22+ built-ins only.
import { spawn } from "node:child_process";
import fs from "node:fs";

/** The log, open to add to. One that grew past 256 KB starts again. */
export const openLog = (log) => fs.openSync(log, fs.existsSync(log) && fs.statSync(log).size > 256 * 1024 ? "w" : "a");

if (import.meta.main ?? process.argv[1]?.endsWith("logged.mjs")) {
  const [log, ...args] = process.argv.slice(2), fd = openLog(log);
  const child = spawn(process.execPath, args, { stdio: ["ignore", fd, fd], windowsHide: true });
  child.on("error", (e) => { fs.writeSync(fd, `${e.stack}\n`); process.exitCode = 1; });
  child.on("exit", (code) => { process.exitCode = code ?? 1; });
}
