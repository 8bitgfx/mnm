// The test command an agent typed, sooner: its files side by side, or with the project's own faster runner. The same tests and the same exit code, or null, and then it runs as it was typed.
import fs from "node:fs";
import path from "node:path";
import { failing, tally } from "./gates.mjs";
import { only } from "./narrow.mjs";
import { topOf } from "./observe.mjs";
import { lanes, perFile, sideBySide } from "./split.mjs";
import { venvOf } from "./venv.mjs";
import { sh } from "../basics/shell.mjs";

/** Settings of pytest that mean the same for each file as for all of them. With any other the command runs as it was typed. */
const EACH = /^(?:-q+|-v+|-r\w+|-l|--tb=\w+|--color=\w+|--no-header|--ignore=[\w./-]+)$/;
const NAME = /^[\w@+][\w@+./-]*$/; // goes on a command line, so nothing in it may mean something to a shell
const LONG = 2 * 60 * 60000; // whoever typed it set no limit, so this is only for what hangs

/** What a runner says at the end, once for all files: whoever cuts the output with `tail` reads the last lines. */
function sum(out, seconds, unittest) {
  const n = tally(out) ?? { passed: 0, failed: 0 }, s = seconds.toFixed(3);
  const left = [...out.matchAll(unittest ? /\bskipped=(\d+)/g : /^=*\s*\d+ \w+.*?\b(\d+) skipped\b.* in [\d.]+s|^=*\s*(\d+) skipped\b.* in [\d.]+s/gm)].reduce((a, m) => a + Number(m[1] ?? m[2]), 0), all = n.passed + n.failed + (unittest ? left : 0);
  if (unittest) return `\n${"-".repeat(70)}\nRan ${all} tests in ${s}s, all files together\n\n${n.failed ? `FAILED (${n.failed})` : "OK"}${left ? ` (skipped=${left})` : ""}`;
  return `===== all files together: ${n.failed ? `${n.failed} failed, ` : ""}${n.passed} passed${left ? `, ${left} skipped` : ""} in ${s}s =====`;
}

/** python -m unittest discover -s tests, or pytest with files, folders or nothing: { cmd, only, unittest }. */
function python(dir, words) {
  const own = venvOf(dir); // `sh` takes the project's environment. Whoever typed `python` with another one gets that other one
  if (own && path.resolve(process.env.VIRTUAL_ENV ?? ".") !== path.resolve(own.top)) return null;
  const direct = words[0] === "pytest", [exe, m, mod] = words;
  if (!direct && !(/^python3?$/.test(exe) && m === "-m")) return null;
  if (mod === "unittest") {
    const cmd = words.join(" "), each = perFile(cmd);
    return each && { cmd, only: each, unittest: true };
  }
  if (!direct && mod !== "pytest") return null;
  const head = direct ? "pytest" : `${exe} -m pytest`, rest = words.slice(direct ? 1 : 3), flags = rest.filter((w) => w.startsWith("-")), files = rest.filter((w) => !w.startsWith("-")).map((f) => f.replace(/\\/g, "/"));
  if (!flags.every((w) => EACH.test(w)) || !files.every((f) => NAME.test(f) && fs.existsSync(path.join(dir, f)))) return null;
  if (files.length === 1 && files[0].endsWith(".py")) return null; // listing its tests would cost more than it can save
  const how = [head, ...flags].join(" ");
  return { cmd: [how, ...files].join(" "), only: (f) => `${how} ${f}` };
}

/** node --test with files, in a project that has a runner of its own for some files (the script "test:files"): { cmd, dir, files }. */
function node(dir, words) {
  if (words[0] !== "node" || words[1] !== "--test") return null;
  const rest = words.slice(2).filter((w) => !/^--test-(?:reporter=spec|concurrency=\d+)$/.test(w)), top = topOf(dir);
  if (!rest.length || !rest.every((f) => /\.(?:test|spec)\.\w+$/.test(f) && fs.existsSync(path.resolve(dir, f)))) return null;
  for (const at of new Set([path.resolve(dir), top])) {
    const files = rest.map((f) => path.relative(at, path.resolve(dir, f)).replace(/\\/g, "/")), cmd = only(at, "npm run test", files);
    if (cmd?.startsWith("npm run test:files ")) return { cmd: cmd.replace("npm run ", "npm run --silent "), dir: at, files }; // npm names the files itself, and that proves nothing
  }
  return null;
}

/** The words of one plain command, also when they came as one text. Null for anything with a sign that means something to a shell. */
export const wordsOf = (words) => (words.length !== 1 ? words : /["'`$%^;&|<>()\n]/.test(words[0]) ? null : words[0].trim().split(/\s+/));

/** { ok, code, out, unittest? } of the test command `words`, or null when there is no sure way that is faster. MNM_PLAIN=1 turns it off. */
export async function quick(dir, words, { began } = {}) {
  if (process.env.MNM_PLAIN === "1" || !words?.length) return null;
  words = words.map((w, i) => (i ? w : w.replace(/\.exe$/i, "")));
  const env = { CI: process.env.CI }, t0 = Date.now(), n = node(dir, words); // CI only when it was set: some tests skip because of it
  if (n) {
    const r = await sh(n.cmd, n.dir, { timeout: LONG, env, began }), bad = r.ok ? [] : failing(r.out, n.dir);
    // A pass has to name every file, and a failure a test. Else that runner did something else than was asked.
    if (r.ok ? !n.files.every((f) => r.out.includes(path.posix.basename(f))) : r.code !== 1 || !bad.length) return null;
    return { ok: r.ok, code: r.code, out: `${r.out.trimEnd()}\n(run with npm run test:files, this project's own way)\n\u2139 fail ${bad.length}` };
  }
  const p = python(dir, words), r = p && await sideBySide(dir, p.cmd, p.only, { timeout: LONG, most: lanes(), env, again: true });
  if (!r || r.late || ![0, 1].includes(r.code)) return null;
  const shy = r.shy?.length ? `\nFailed beside the others and passed alone, so it counts as passed: ${r.shy.join(", ")}` : "";
  return { ok: r.ok, code: r.code, unittest: p.unittest, out: `${r.out.trimEnd()}${shy}\n${sum(r.out, (Date.now() - t0) / 1000, p.unittest)}` };
}
