// A Python project's own environment for its checks. It isn't in git, so a fresh copy has none, and plain `python` would be the computer's.
import fs from "node:fs";
import path from "node:path";
import { readText } from "../basics/files.mjs";

/** The folder this copy was made from, as git wrote it down in the copy, or null when it is no copy. */
export const origin = (dir) => /^gitdir: (.+?)[\\/]\.git[\\/]worktrees[\\/]/.exec(readText(path.join(dir, ".git")))?.[1] ?? null;

/** Where the environment is: in the folder itself, or in the project it is a copy of. Null when there is none. */
export function venvOf(dir) {
  for (const at of [dir, origin(dir)]) for (const name of at ? [".venv", "venv"] : []) {
    const bin = path.resolve(dir, at, name, process.platform === "win32" ? "Scripts" : "bin");
    if (["python.exe", "python"].some((f) => fs.existsSync(path.join(bin, f)))) return { bin, top: path.dirname(bin) };
  }
  return null;
}

/**
 * What to add to a command's environment so that `python` is the project's own. The copy's code goes before everything that is
 * installed: a project that installed itself in there (pip install -e) would otherwise have the original tested, not the copy.
 */
export function venvEnv(dir, base = process.env) {
  const v = venvOf(dir);
  if (!v) return {};
  const key = Object.keys(base).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const code = [path.join(dir, "src"), dir].filter((d) => fs.existsSync(d));
  return { [key]: [v.bin, base[key]].filter(Boolean).join(path.delimiter), VIRTUAL_ENV: v.top, PYTHONPATH: [...code, base.PYTHONPATH].filter(Boolean).join(path.delimiter) };
}
