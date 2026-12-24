// A Python project's own environment for its checks. It isn't in git, so a fresh copy has none, and plain `python` would be the computer's.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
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

/** The first file called `name` on this PATH, or null. */
const onPath = (name, at) => (at ?? "").split(path.delimiter).filter(Boolean).map((d) => path.join(d, name)).find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } }) ?? null;

/**
 * Ubuntu, Debian and macOS have `python3` and no `python`, and most checks say `python`. There it gets a folder at the end of PATH
 * in which `python` is that python3. Null where there is a `python`, or none at all.
 */
function aliased(at) {
  if (process.platform === "win32" || onPath("python", at)) return null;
  const real = onPath("python3", at), dir = path.join(home(), "python"), link = path.join(dir, "python");
  if (!real) return null;
  try {
    // A small script and not a link: python finds its libraries by the name it was started with.
    const text = `#!/bin/sh\nexec '${real.replaceAll("'", "'\\''")}' "$@"\n`;
    if (readText(link) !== text) {
      fs.mkdirSync(dir, { recursive: true });
      const next = `${link}.${process.pid}`;
      fs.writeFileSync(next, text, { mode: 0o755 });
      fs.renameSync(next, link); // two checks can start at the same moment
    }
    return dir;
  } catch { return null; }
}

/**
 * What to add to a command's environment so that `python` is the project's own. The copy's code goes before everything that is
 * installed: a project that installed itself in there (pip install -e) would otherwise have the original tested, not the copy.
 */
export function venvEnv(dir, base = process.env) {
  const v = venvOf(dir), key = Object.keys(base).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  if (!v) {
    const extra = aliased(base[key]);
    return extra ? { [key]: [base[key], extra].filter(Boolean).join(path.delimiter) } : {};
  }
  const code = [path.join(dir, "src"), dir].filter((d) => fs.existsSync(d));
  return { [key]: [v.bin, base[key]].filter(Boolean).join(path.delimiter), VIRTUAL_ENV: v.top, PYTHONPATH: [...code, base.PYTHONPATH].filter(Boolean).join(path.delimiter) };
}
