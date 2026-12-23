// What plain code notices and only a reader can judge: code that already exists, copies, leaked keys, weakened checks.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { doubles, index, line, search } from "../kit/code.mjs";
import { readJson } from "../basics/files.mjs";
import { detect, excused, isTest, touched } from "./gates.mjs";
import { EVIL } from "../run/repo.mjs";
import { git } from "../basics/shell.mjs";
import { use } from "../computer/tools.mjs";

const NOT_EVIL = ["--", ".", `:(exclude)${EVIL}`];
const slashes = (f) => f.replaceAll("\\", "/");

/** What the project already has that fits a job, so nobody writes it again. Plain text, a few lines. */
export async function similar(dir, text, n = 6) {
  const found = search(await index(dir), text, n);
  return found.filter((s) => s.named && s.score > found[0].score * 0.35).map((s) => `${line(s)}${s.doc ? ` (${s.doc.slice(0, 80)})` : ""}`);
}

/** Earlier tests and check commands that this work changed. */
export async function changedChecks(dir, base) {
  const pkg = (at) => git(dir, "show", `${at}:package.json`).catch(() => "");
  return touched(await git(dir, "diff", "--name-status", `${base}..HEAD`, ...NOT_EVIL), await pkg(base), await pkg("HEAD"));
}

/** Everything else worth a second look in the finished work. */
export async function hints(dir, base) {
  const files = (await git(dir, "diff", "--name-only", "--diff-filter=d", `${base}..HEAD`, ...NOT_EVIL)).split("\n").filter(Boolean);
  const twice = (await doubles(dir, base, 6)).map((t) => `These two look like the same job written twice: ${line(t.a)} AND ${line(t.b)}`);
  const soft = excused(await git(dir, "diff", `${base}..HEAD`, ...NOT_EVIL)).slice(0, 12).map((x) => `Is there a good reason for this? ${x}`);
  const out = [...soft, ...await leaks(dir, files), ...await pasted(dir, base, files), ...twice];
  // When the project has no linter, ours looks at the changed files.
  return detect(dir).checks.some((c) => c.name === "lint") ? out : [...out, ...await mistakes(dir, files)];
}

/** Passwords and keys in the changed files. The tool hides their values. */
async function leaks(dir, files) {
  const r = files.length ? await use("secretlint", ["--format", "unix", ...files.slice(0, 200)], dir) : { ok: true };
  if (r.ok || r.missing) return [];
  return r.out.split("\n").filter((l) => /\[Error/.test(l)).slice(0, 5)
    .map((l) => `A real-looking password or key is in the code: ${slashes(l).replaceAll(`${slashes(dir)}/`, "").trim().slice(0, 160)}`);
}

/** Blocks this work copied, in any language. Same text or only other names; `doubles` finds the same job in other words. */
async function pasted(dir, base, files) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-copies-"));
  try {
    const r = await use("jscpd", ["--baseline-from-ref", base, "--ignore-identifiers", "--min-lines", "8", "--formats-exts", "lua:lua,luau",
      "--reporters", "json", "--output", out, "--no-tips", "--silent", "."], dir);
    if (r.missing) return [];
    const at = (f) => `${slashes(f.name)}:${f.start}-${f.end}`;
    const ours = (f) => files.includes(slashes(f.name)) && !isTest(slashes(f.name));
    return readJson(path.join(out, "jscpd-report.json")).duplicates
      .filter((d) => d.isNew && [d.firstFile, d.secondFile].some(ours))
      .sort((a, b) => b.lines - a.lines).slice(0, 4).map((d) => `${d.lines} lines were copied: ${at(d.firstFile)} AND ${at(d.secondFile)}`);
  } catch { return []; } finally { fs.rmSync(out, { recursive: true, force: true }); }
}

/** Likely mistakes only, no style. */
const LINTERS = [
  { name: "oxlint", files: /\.([cm]?[jt]sx?)$/, args: ["--quiet", "-D", "correctness", "-A", "no-unused-vars", "-A", "no-control-regex",
    "--disable-unicorn-plugin", "--format", "unix"] },
  { name: "ruff", files: /\.py$/, args: ["check", "--isolated", "--no-cache", "--select", "E9,F63,F7,F82,E722,S301,S506,S602,S608",
    "--output-format", "concise"] },
];
async function mistakes(dir, files) {
  const out = [];
  for (const l of LINTERS) {
    const theirs = files.filter((f) => l.files.test(f)).slice(0, 200);
    const r = theirs.length ? await use(l.name, [...l.args, ...theirs], dir) : { ok: true };
    if (r.ok || r.missing) continue;
    out.push(...r.out.split("\n").filter((x) => /:\d+:\d+:/.test(x)).slice(0, 6).map((x) => `${l.name}: ${x.trim().slice(0, 200)}`));
  }
  return out;
}
