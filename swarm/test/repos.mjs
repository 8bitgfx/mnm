// Small git repositories for the tests, in one temporary folder.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tempDir } from "./helpers.mjs";
import path from "node:path";

export const tmp = tempDir("mnm-code-");
let n = 0;
export const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", "-c", "maintenance.auto=false", ...a], { cwd, encoding: "utf8" }).trim();
export function repo(files) {
  const d = path.join(tmp, `r${n++}`);
  fs.mkdirSync(d); git(d, "init", "-q"); git(d, "config", "core.autocrlf", "false"); put(d, files); git(d, "commit", "-qm", "one");
  return d;
}
export const put = (d, files) => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); } git(d, "add", "-A"); };
