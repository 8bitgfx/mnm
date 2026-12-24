// Runs only some of a project's test files: those that reach a change, or those where something just failed. Null wherever
// that can't be done surely, and then everything runs.
import fs from "node:fs";
import path from "node:path";
import { langOf, reach, sources } from "../kit/code.mjs";
import { parseJson, readText } from "../basics/files.mjs";

const MOST = 40; // files on one command line. More than that is nearly everything anyway
/** Files that can change what any test does, without a test importing them. */
export const WIDE = /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|requirements[^/]*\.txt|pyproject\.toml|pytest\.ini|setup\.cfg|tox\.ini|conftest\.py|tsconfig[^/]*\.json|\.env[^/]*|[^/]+\.config\.\w+)$/;
const testFile = (f) => /\.(test|spec)\.\w+$|(^|\/)test_[^/]+\.py$|_test\.py$/.test(f);

/** The check `cmd` for these test files alone, or null. A project with a runner of its own says how in a script "test:files". */
export function only(dir, cmd, files) {
  // The names go on a command line, so nothing in them may mean something to a shell.
  if (!files.length || files.length > MOST || !files.every((f) => /^[\w@+][\w@+./-]*$/.test(f))) return null;
  const list = files.join(" ");
  if (/^python -m pytest -q\b/.test(cmd)) return `${cmd} ${list}`;
  const own = /^python -m unittest discover -s (\w+)$/.exec(cmd);
  if (own) return files.length === 1 && path.posix.dirname(files[0]) === own[1] ? `${cmd} -p ${path.posix.basename(files[0])}` : null;
  const pm = /^(npm|pnpm|yarn|bun) run test$/.exec(cmd)?.[1], scripts = parseJson(readText(path.join(dir, "package.json")))?.scripts;
  if (!pm || !scripts?.test) return null;
  const rest = `${pm === "npm" ? " --" : ""} ${list}`;
  if (scripts["test:files"]) return `${pm} run test:files${rest}`;
  // Only a runner without files of its own in the script: next to those, more files would run more, not less.
  return /^(node --test|vitest run|jest)( --[\w-]+(=[\w./-]+)?)*$/.test(scripts.test.trim()) ? `${cmd}${rest}` : null;
}

/** pytest for exactly these failed tests, by the names it printed, or null. A whole file of slow tests can take as long as the suite. */
export function exactly(dir, cmd, names) {
  if (!/^python -m pytest -q\b/.test(cmd) || !names.length || names.length > MOST) return null;
  // In quotes, and only with signs that mean nothing to a shell inside them.
  if (!names.every((n) => /^[\w@+][\w@+./-]*\.py::[\w.:[\]=,+-]+$/.test(n) && fs.existsSync(path.join(dir, n.split("::")[0])))) return null;
  const all = `${cmd} ${names.map((n) => `"${n}"`).join(" ")}`;
  return all.length < 7000 ? all : null; // cmd.exe takes 8191
}

/** The check for the tests that reach these changed files, or null when all of them have to run. */
export async function near(dir, cmd, changed) {
  if (!changed?.length || changed.some((f) => WIDE.test(f))) return null;
  const files = (await reach(dir, changed)).filter((f) => testFile(f) && !f.startsWith("tests/evil/"));
  // unittest takes one file at a time. The first that fails ends it, which is enough for a no.
  const each = files.length > 1 && files.length <= MOST ? files.map((f) => only(dir, cmd, [f])) : [];
  return only(dir, cmd, files) ?? (/^python -m unittest /.test(cmd) && each.length && each.every(Boolean) ? each.join(" && ") : null);
}

/** The files with these failed tests, or null when one of them can't be found. */
export async function filesOf(dir, names) {
  const tests = [...await sources(dir)].filter(([f]) => testFile(f) && langOf(f)), files = new Set();
  for (const name of names) {
    const place = name.split("::")[0], title = name.replace(/ \([\w.]+\)$/, ""); // pytest names the file, unittest adds the class
    const found = tests.filter(([f, text]) => f === place || (title.length > 3 && text.includes(title)));
    if (!found.length || found.length > 3) return null;
    for (const [f] of found) files.add(f);
  }
  return [...files];
}

/** The check for just the files with these failed tests, or null when one of them can't be found. */
export async function where(dir, cmd, names) {
  const files = await filesOf(dir, names);
  return files && only(dir, cmd, files);
}
