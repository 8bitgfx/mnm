// Branches, commits and merges. Agents write files; only this code commits and merges.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { home } from "./config.mjs";
import { doubles, index, line, search } from "./code.mjs";
import { git } from "./shell.mjs";
import { use } from "./tools.mjs";
import { ciFile, detect, dodges, isTest, runChecks, touched } from "./gates.mjs";

const ME = ["-c", "user.name=MnM", "-c", "user.email=mnm@localhost", "-c", "commit.gpgsign=false"];
export const EVIL = "tests/evil";
const treeDir = (run, name) => path.join(home(), "trees", run, name);
const same = (a, b) => { const n = (p) => fs.realpathSync.native(p).replace(/\\/g, "/").toLowerCase(); try { return n(a) === n(b); } catch { return false; } };

const queues = new Map();
/** One git change at a time per repository: parallel merges would trip over each other's locks. */
function locked(key, fn) {
  const p = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  queues.set(key, p.catch(() => {}));
  return p;
}

export const rootOf = (project) => git(project, "rev-parse", "--show-toplevel");

export async function open(project, run) {
  if (!fs.existsSync(project)) throw new Error(`No folder at ${project}`);
  const root = await git(project, "rev-parse", "--show-toplevel").catch(() => { throw new Error(`${project} is not a git repository. Run "git init" and make a first commit.`); });
  const base = await git(root, "rev-parse", "HEAD").catch(() => { throw new Error(`${project} has no commits yet. Make a first commit, so there is something to branch from.`); });
  const dirty = (await git(root, "status", "--porcelain")).split("\n").filter(Boolean).length;
  return { root, base, dirty, trees: await copies(root), state: await state(root), main: await branch(root, run, "main", base) };
}

export function branch(root, run, name, from) {
  return locked(root, async () => {
    const dir = treeDir(run, name), br = `mnm/${run}/${name}`;
    if (!fs.existsSync(dir)) {
      await git(root, "worktree", "prune");
      const exists = await git(root, "rev-parse", "--verify", "-q", `refs/heads/${br}`).then(() => true, () => false);
      await git(root, "worktree", "add", "-q", ...(exists ? [dir, br] : ["-b", br, dir, from]));
    }
    return { dir, branch: br };
  });
}

const copies = async (root) => (await git(root, "worktree", "list", "--porcelain")).split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
/** Changes when anything in the user's own folder does. */
export const state = async (root) => `${await git(root, "rev-parse", "HEAD")}\n${await git(root, "status", "--porcelain")}`;
/** The project's files with their git ids, so a note can tell whether its files changed. */
export const blobs = async (dir) => Object.fromEntries((await git(dir, "ls-tree", "-r", "HEAD")).split("\n").filter(Boolean).map((l) => { const [a, f] = l.split("\t"); return [f, a.split(" ")[2]]; }));
export const changedChecks = async (dir, base) => touched(
  await git(dir, "diff", "--name-status", `${base}..HEAD`, "--", ".", `:(exclude)${EVIL}`),
  await git(dir, "show", `${base}:package.json`).catch(() => ""), await git(dir, "show", "HEAD:package.json").catch(() => ""));

/**
 * Commits what an agent left in its own copy. Refuses a folder that isn't a copy of this project, one that was
 * there before the run (`mine`, which may hold the user's own work) and the copies this code merges in.
 */
export async function collect(root, worktree, base, message, mine = []) {
  const dir = (await copies(root)).find((t) => same(t, worktree));
  if (!dir) throw new Error(`The agent reported ${worktree}, which is not a copy of this project.`);
  if (same(dir, root)) throw new Error("The agent worked in your own folder instead of its copy.");
  const ours = path.relative(path.join(home(), "trees"), path.resolve(dir));
  if (mine.some((t) => same(t, dir)) || (!ours.startsWith("..") && !path.isAbsolute(ours))) throw new Error(`The agent worked in ${worktree}, which is not its own copy.`);
  await git(dir, "add", "-A", "--", ".", ":(exclude).mnm", ":(exclude).drip");
  if (await git(dir, "status", "--porcelain", "--untracked-files=no")) await git(dir, ...ME, "commit", "-q", "-m", message);
  const head = await git(dir, "rev-parse", "HEAD");
  const from = await git(dir, "merge-base", head, base);
  return { dir, head, from, changed: (await git(dir, "diff", "--name-only", `${from}..${head}`)).split("\n").filter(Boolean) };
}

/** Commit, look for dodged checks, then run the real ones. */
export async function inspect(root, worktree, base, message, opts) {
  const c = await collect(root, worktree, base, message, opts.mine);
  if (!c.changed.length) return { ...c, ok: false, problem: "Nothing was changed." };
  const bad = dodges(await git(c.dir, "diff", `${c.from}..${c.head}`), await git(c.dir, "diff", "--name-status", `${c.from}..${c.head}`));
  if (bad.length) return { ...c, ok: false, problem: `These changes dodge the checks. Fix the cause instead:\n${bad.join("\n")}` };
  const g = await runChecks(c.dir, opts);
  return { ...c, ok: g.ok, failed: g.results.find((r) => !r.ok && !r.known)?.name ?? "", problem: g.ok ? "" : g.results.filter((r) => !r.ok && !r.known).map((r) => `### ${r.name} failed\n${r.log}`).join("\n\n") };
}

export function mergeInto(target, commit, message) {
  return locked(target, async () => {
    try {
      await git(target, ...ME, "merge", "--no-ff", "-q", "-m", message, commit);
      return { ok: true, problem: "" };
    } catch (e) {
      const files = await git(target, "diff", "--name-only", "--diff-filter=U").catch(() => "");
      await git(target, "merge", "--abort").catch(() => {});
      return { ok: false, problem: files ? `It conflicts with newer work in: ${files.replace(/\n/g, ", ")}` : e.message };
    }
  });
}

/** What the project already has that fits a job, so nobody writes it again. Plain text, a few lines. */
export async function similar(dir, text, n = 6) {
  const found = search(await index(dir), text, n);
  return found.filter((s) => s.named && s.score > found[0].score * 0.35).map((s) => `${line(s)}${s.doc ? ` (${s.doc.slice(0, 80)})` : ""}`);
}

/** Things plain code noticed about the finished work that only a reader can judge. */
/** Passwords and keys in the changed files. The tool hides their values. */
async function leaks(dir, files) {
  const r = files.length ? await use("secretlint", ["--format", "unix", ...files.slice(0, 200)], dir) : { ok: true };
  return r.ok || r.missing ? [] : r.out.split("\n").filter((l) => /\[Error/.test(l)).slice(0, 5).map((l) => `A real-looking password or key is in the code: ${l.replaceAll("\\", "/").replaceAll(`${dir.replaceAll("\\", "/")}/`, "").trim().slice(0, 160)}`);
}

/** Blocks this work copied, in any language. Same text or only other names; `doubles` finds the same job in other words. */
async function pasted(dir, base, files) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-copies-"));
  try {
    const r = await use("jscpd", ["--baseline-from-ref", base, "--ignore-identifiers", "--min-lines", "8", "--formats-exts", "lua:lua,luau", "--reporters", "json", "--output", out, "--no-tips", "--silent", "."], dir);
    if (r.missing) return [];
    const at = (f) => `${f.name.replaceAll("\\", "/")}:${f.start}-${f.end}`;
    return JSON.parse(fs.readFileSync(path.join(out, "jscpd-report.json"), "utf8")).duplicates
      .filter((d) => d.isNew && [d.firstFile, d.secondFile].some((f) => files.includes(f.name.replaceAll("\\", "/")) && !isTest(f.name.replaceAll("\\", "/"))))
      .sort((a, b) => b.lines - a.lines).slice(0, 4).map((d) => `${d.lines} lines were copied: ${at(d.firstFile)} AND ${at(d.secondFile)}`);
  } catch { return []; } finally { fs.rmSync(out, { recursive: true, force: true }); }
}

export async function hints(dir, base) {
  const files = (await git(dir, "diff", "--name-only", "--diff-filter=d", `${base}..HEAD`, "--", ".", `:(exclude)${EVIL}`)).split("\n").filter(Boolean);
  const { checks } = detect(dir), out = (await doubles(dir, base, 6)).map((t) => `These two look like the same job written twice: ${line(t.a)} AND ${line(t.b)}`);
  out.unshift(...await leaks(dir, files), ...await pasted(dir, base, files));
  if (checks.some((c) => c.name === "lint")) return out;
  const js = files.filter((f) => /\.([cm]?[jt]sx?)$/.test(f)), py = files.filter((f) => f.endsWith(".py"));
  // The project has no linter, so ours looks at the changed files, for likely mistakes only.
  for (const [name, xs, args] of [["oxlint", js, ["--quiet", "-D", "correctness", "-A", "no-unused-vars", "-A", "no-control-regex", "--disable-unicorn-plugin", "--format", "unix"]], ["ruff", py, ["check", "--isolated", "--no-cache", "--select", "E9,F63,F7,F82,E722,S301,S506,S602,S608", "--output-format", "concise"]]]) {
    if (!xs.length) continue;
    const r = await use(name, [...args, ...xs.slice(0, 200)], dir);
    if (!r.ok && !r.missing) out.push(...r.out.split("\n").filter((l) => /:\d+:\d+:/.test(l)).slice(0, 6).map((l) => `${name}: ${l.trim().slice(0, 200)}`));
  }
  return out;
}

/** Puts the hidden tests, exactly as their author wrote them, onto a branch. */
export async function plantEvil(dir, commit, drop = []) {
  await git(dir, "rm", "-rqf", "--ignore-unmatch", EVIL);
  await git(dir, "checkout", commit, "--", EVIL);
  for (const f of drop) if (f.startsWith(EVIL + "/")) await git(dir, "rm", "-qf", "--ignore-unmatch", "--", f);
  if (await git(dir, "status", "--porcelain", "--untracked-files=no")) await git(dir, ...ME, "commit", "-q", "-m", "Add harsh tests");
  return fs.existsSync(path.join(dir, EVIL)) ? fs.readdirSync(path.join(dir, EVIL)).length : 0;
}

/** The numbers of the promises (P1, P2...) that the planted hidden tests name. */
export function promises(dir) {
  const at = path.join(dir, EVIL), files = fs.existsSync(at) ? fs.readdirSync(at, { recursive: true }).map((f) => path.join(at, String(f))).filter((f) => fs.statSync(f).isFile()) : [];
  return [...new Set(files.flatMap((f) => [...fs.readFileSync(f, "utf8").matchAll(/(?<![A-Za-z0-9])P(\d{1,2})(?!\d)/gi)].map((m) => Number(m[1]))))];
}

export async function addCi(dir) {
  if (!detect(dir).missing.includes("ci")) return false;
  const text = ciFile(dir);
  if (!text) return false;
  fs.mkdirSync(path.join(dir, ".github/workflows"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".github/workflows/ci.yml"), text);
  await git(dir, "add", ".github/workflows/ci.yml");
  await git(dir, ...ME, "commit", "-q", "-m", "Add CI");
  return true;
}

/** Drops findings that point at nothing: a wrong file, or a line past its end. Something missing has no line to point at. */
export function realFindings(dir, findings) {
  return findings.filter((f) => {
    if (f.missing) return true;
    const p = path.resolve(dir, f.file);
    if (!p.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) return false;
    return f.line >= 1 && f.line <= fs.readFileSync(p, "utf8").split("\n").length;
  });
}

export async function close(root, run) {
  const dir = path.join(home(), "trees", run);
  if (!fs.existsSync(dir)) return;
  for (const d of fs.readdirSync(dir)) await git(root, "worktree", "remove", "--force", path.join(dir, d)).catch(() => {});
  // Best effort: a program an agent left running can hold a folder open, and that must not fail a finished run.
  await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

export const stat = (dir, base) => git(dir, "diff", "--shortstat", `${base}..HEAD`);

/** Messages between parts, oldest first: for one lane, or all of them. They live in the event log, so the panel shows them too. */
export function board(run, lane) {
  let text = "";
  try { text = fs.readFileSync(path.join(home(), "runs", `${run}.jsonl`), "utf8"); } catch {}
  const all = text.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  return [...new Set(all.filter((e) => e.type === "debate" && e.lanes && (!lane || e.lanes.includes(lane))).map((e) => `${e.from}: ${e.text}`))];
}

/** One line per event. The board reads this file. */
export function note(run, event) {
  const dir = path.join(home(), "runs"); fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${run}.jsonl`), JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n");
}
