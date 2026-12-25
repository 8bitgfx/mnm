// Branches, commits and merges. Agents write files; only this code commits and merges.
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readText } from "../basics/files.mjs";
import { hash } from "../memory/notes.mjs";
import { FOLDER, folder, inCommit } from "../memory/share.mjs";
import { git } from "../basics/shell.mjs";
import { apartFromOld, ciFile, detect, dodges, runChecks, stillFailing } from "../checks/gates.mjs";

const ME = ["-c", "user.name=MnM", "-c", "user.email=mnm@localhost", "-c", "commit.gpgsign=false"];
/** Where the hidden tests live. */
export const EVIL = "tests/evil";
const treeDir = (run, name) => path.join(home(), "trees", run, name);
const real = (p) => fs.realpathSync.native(p).replace(/\\/g, "/").toLowerCase();
const same = (a, b) => { try { return real(a) === real(b); } catch { return false; } };
const lines = (text) => text.split("\n").filter(Boolean);

const queues = new Map();
/** One git change at a time per repository: parallel merges would trip over each other's locks. */
function locked(key, fn) {
  const p = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  queues.set(key, p.catch(() => {}));
  return p;
}

/** The user's unsaved changes. Notes that wait for their next commit are no work of theirs. */
const unsaved = (root) => git(root, "status", "--porcelain", ...(folder(root) === "ours" ? ["--", ".", `:(exclude)${FOLDER}`] : []));

export const rootOf = (project) => git(project, "rev-parse", "--show-toplevel");

/** Throws a sentence for the user when a job can't start in this folder. */
export async function startable(project) {
  await rootOf(project).catch((e) => {
    throw new Error(/ENOENT/.test(e.message) ? "MnM needs git, and it isn't on this computer. Install it from https://git-scm.com/downloads."
      : /safe\.directory/.test(e.message) ? "Git doesn't trust this folder, because it belongs to another user of this computer. Choose another one."
        : "This folder isn't a git project. Choose another one.");
  });
  await git(project, "rev-parse", "--verify", "-q", "HEAD").catch(() => { throw new Error("This project has no commits yet. Make a first commit, then start again."); });
}

/** `asIs` starts from the files as they are now, unsaved changes included. Only for work that is never merged back. */
export async function open(project, run, { asIs = false } = {}) {
  if (!fs.existsSync(project)) throw new Error(`No folder at ${project}`);
  const root = await rootOf(project).catch(() => {
    throw new Error(`${project} is not a git repository. Run "git init" and make a first commit.`);
  });
  const base = await git(root, "rev-parse", "HEAD").catch(() => {
    throw new Error(`${project} has no commits yet. Make a first commit, so there is something to branch from.`);
  });
  const dirty = lines(await unsaved(root)).length;
  // `stash create` makes a commit of the changes and leaves the folder, the index and the stash list alone.
  const now = asIs && dirty ? await git(root, ...ME, "stash", "create").catch(() => "") : "";
  return { root, home: await homeOf(root), base, dirty, trees: await copies(root), state: await state(root), main: await branch(root, run, "main", now || base) };
}

export function branch(root, run, name, from) {
  return locked(root, async () => {
    const dir = treeDir(run, name), br = `mnm/${run}/${name}`;
    if (!fs.existsSync(dir)) {
      const add = async () => {
        const exists = await git(root, "rev-parse", "--verify", "-q", `refs/heads/${br}`).then(() => true, () => false);
        await git(root, "worktree", "add", "-q", ...(exists ? [dir, br] : ["-b", br, dir, from]));
      };
      // Pruning helps when git still lists a folder that is gone. Never do it up front: it also deletes
      // the copy of an agent that T3 is creating at this very moment.
      await add().catch(async () => { await git(root, "worktree", "prune"); await add(); });
    }
    return { dir, branch: br };
  });
}

export const OUTFIT = "MnM: what this AI starts with"; // the commit that `strip` takes out again
/**
 * A branch on top of `from` with files an AI needs from its first second on, because T3 Code makes the copy and starts the AI in it at once.
 * A file the project has itself stays as it is. The commit names what the user has installed, so `collect` takes it out of the history too.
 */
export async function dressed(root, run, from, files) {
  const at = await git(root, "rev-parse", `${from}^{commit}`), has = new Set(lines(await git(root, "ls-tree", "-r", "--name-only", at, "--", ...Object.keys(files))));
  const put = Object.entries(files).filter(([f]) => !has.has(f)), br = `mnm/${run}/for-${hash(at + JSON.stringify(put), 12)}`, data = (t) => `data ${Buffer.byteLength(t)}\n${t}\n`;
  // One git command, however many files. Whoever starts alike from the same commit shares the branch.
  await git({ cwd: root, input: `commit refs/heads/${br}\ncommitter MnM <mnm@localhost> 0 +0000\n${data(OUTFIT)}from ${at}\n${put.map(([f, t]) => `M 100644 inline ${f}\n${data(t)}`).join("")}\n` }, "fast-import", "--quiet", "--force");
  return br;
}
/** Takes the outfit off the staged files, and remembers it for the next time: the files stay on the disk, because the AI may go on. */
async function undress(dir, from) {
  const known = path.resolve(dir, await git(dir, "rev-parse", "--git-path", "mnm-outfit"));
  const [commit = ""] = lines(await git(dir, "log", "--format=%H", "--fixed-strings", `--grep=${OUTFIT}`, `${from}..HEAD`));
  if (commit) fs.writeFileSync(known, await git(dir, "diff", "--name-only", `${commit}^`, commit));
  const files = lines(readText(known));
  if (files.length) await git(dir, "rm", "-rqf", "--cached", "--ignore-unmatch", "--", ...files);
  return commit;
}
/** One commit on the real start, with what the AI merged in as its other parents. */
async function strip(dir, commit) {
  const start = await git(dir, "rev-parse", `${commit}^`), merged = lines(await git(dir, "rev-list", "--merges", "--parents", `${commit}..HEAD`)).flatMap((l) => l.split(" ").slice(2));
  const [tree, old, message] = await Promise.all([git(dir, "rev-parse", "HEAD^{tree}"), git(dir, "rev-parse", `${start}^{tree}`), git(dir, "log", "-1", "--format=%B")]);
  const head = tree === old && !merged.length ? start : await git(dir, ...ME, "commit-tree", tree, ...[start, ...new Set(merged)].flatMap((p) => ["-p", p]), "-m", message);
  await git(dir, "reset", "-q", "--soft", head);
}

/** A branch that stays where the run began, for whoever must not see the work. */
export const startOf = (run) => `mnm/${run}/start`;
export const pin = (root, name, at) => git(root, "branch", "-f", name, at);
export const mark = (root, run, at) => pin(root, startOf(run), at).then(() => startOf(run));

const copies = async (root) => lines(await git(root, "worktree", "list", "--porcelain")).filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
/** The project's main folder, also from one of its git worktrees: the one T3 Code has on its list. */
export async function homeOf(project) {
  const root = await rootOf(project), first = (await git(root, "worktree", "list", "--porcelain")).split(/\r?\n\r?\n/)[0].split(/\r?\n/);
  return first.includes("bare") ? root : first[0].slice(9);
}
/** Changes when anything in the user's own folder does. */
export const state = async (root) => `${await git(root, "rev-parse", "HEAD")}\n${await unsaved(root)}`;
/** The project's files with their git ids, so a note can tell whether its files changed. */
export const blobs = async (dir) => Object.fromEntries(lines(await git(dir, "ls-tree", "-r", "HEAD")).map((l) => {
  const [info, file] = l.split("\t"); // "<mode> blob <id>", then the file
  return [file, info.split(" ")[2]];
}));
/** Nothing staged is fine: an agent may have changed nothing. A merge that it left open is finished, also when it changes no file. */
async function commitStaged(dir, message) {
  const merging = await git(dir, "rev-parse", "-q", "--verify", "MERGE_HEAD").catch(() => "");
  if (merging || await git(dir, "status", "--porcelain", "--untracked-files=no")) await git(dir, ...ME, "commit", "-q", "-m", message);
}

/**
 * The agent's own copy, from the folder it reported. Refuses a folder that isn't a copy of this project, one that was
 * there before the run (`mine`, which may hold the user's own work) and the copies this code merges in.
 */
export async function ownCopy(root, worktree, mine = []) {
  const dir = (await copies(root)).find((t) => same(t, worktree));
  if (!dir) throw new Error(`The agent reported ${worktree}, which is not a copy of this project.`);
  if (same(dir, root)) throw new Error("The agent worked in your own folder instead of its copy.");
  const ours = path.relative(path.join(home(), "trees"), path.resolve(dir));
  const merged = !ours.startsWith("..") && !path.isAbsolute(ours);
  if (mine.some((t) => same(t, dir)) || merged) throw new Error(`The agent worked in ${worktree}, which is not its own copy.`);
  return dir;
}

/** Commits what an agent left in its own copy. */
export async function collect(root, worktree, base, message, mine) {
  const dir = await ownCopy(root, worktree, mine);
  const from = await git(dir, "merge-base", "HEAD", base), notes = await inCommit(dir, from);
  await git(dir, "add", "-A", "--", ".");
  // Not with :(exclude): git refuses that when .gitignore names the folder too. At any depth: a tool run in a subfolder leaves one there.
  await git(dir, "reset", "-q", "--", ":(glob)**/.mnm/**", ":(glob)**/.drip/**");
  const outfit = await undress(dir, from);
  // The shared notes are ours to write. Whatever an agent did there is put back.
  if (notes || folder(dir) === "ours") await git(dir, "rm", "-rqf", "--ignore-unmatch", "--", FOLDER);
  if (notes) await git(dir, "checkout", from, "--", FOLDER);
  await commitStaged(dir, message);
  if (outfit) await strip(dir, outfit);
  const head = await git(dir, "rev-parse", "HEAD");
  return { dir, head, from, changed: lines(await git(dir, "diff", "--name-only", `${from}..${head}`)) };
}

/** Commits this one file. */
export async function keep(dir, file, message) {
  await git(dir, "add", "--", file);
  await commitStaged(dir, message);
}

/** The files that changed since `base`. */
export const changedFiles = async (dir, base) => lines(await git(dir, "diff", "--name-only", `${base}..HEAD`));
/** The commit a folder is on. */
export const headOf = (dir) => git(dir, "rev-parse", "HEAD");
/** Whether nothing but the hidden tests changed since `base`: then the work itself is what was checked at `base`. */
export const onlyEvilSince = async (dir, base) => (await changedFiles(dir, base)).every((f) => f.startsWith(EVIL + "/"));

/** Was this commit merged into that branch by `mergeInto`? */
const isMerged = async (dir, branch, head) => lines(await git(dir, "rev-list", "--merges", "--parents", "-n", "500", branch)).some((l) => l.split(" ").slice(2).includes(head));

/** Which of these tests already fail at `commit`, in a copy made for it that is gone afterwards. */
export async function failedAt(root, commit, names) {
  const dir = path.join(home(), "trees", `before-${commit.slice(0, 8)}-${crypto.randomUUID().slice(0, 8)}`);
  await locked(root, () => git(root, "worktree", "add", "-q", "--detach", dir, commit));
  try { return await stillFailing(dir, names); } finally {
    await locked(root, () => git(root, "worktree", "remove", "--force", dir)).catch(() => {});
  }
}

/** Commit, look for dodged checks, then run the real ones. `opts.packs(dir)`: the results of the checks that mods brought, on that folder. */
export async function inspect(root, worktree, base, message, opts) {
  const c = await collect(root, worktree, base, message, opts.mine);
  // Merged already, when T3 Code was closed before it could write that down.
  if (!c.changed.length && await isMerged(c.dir, base, c.head)) return { ...c, ok: true, checks: [] };
  if (!c.changed.length) return { ...c, ok: false, problem: "Nothing was changed." };
  const range = `${c.from}..${c.head}`;
  const bad = dodges(await git(c.dir, "diff", range), await git(c.dir, "diff", "--name-status", range));
  if (bad.length) return { ...c, ok: false, problem: `These changes dodge the checks. Fix the cause instead:\n${bad.join("\n")}\nAllowed: a skip with a real condition (something this computer doesn't have), and one named rule on one line, with the reason beside it.` };
  // Every gate puts the hidden tests back as their author wrote them, so a change to them would be lost and the same failure back.
  if (c.changed.some((f) => f.startsWith(EVIL + "/"))) return { ...c, ok: false, problem: `You changed the hidden tests in ${EVIL}/. Put them back as they were: they aren't yours to change. If one is wrong, say which and why in already, and the Checker looks at it.` };
  const g = await runChecks(c.dir, { changed: c.changed, near: true, ...opts });
  // The copy began later than the run: what other work broke by then isn't this work's fault. The gates still find it.
  const mine = g.results.findIndex((r) => r.name === "test" && !r.ok && !r.known && !r.cut && r.failing?.length);
  if (mine >= 0 && opts.began && c.from !== opts.began) {
    const old = await failedAt(root, c.from, g.results[mine].failing.filter((n) => !opts.known?.test?.includes(n))).catch(() => []);
    if (old.length) g.results[mine] = apartFromOld(g.results[mine], [...old, ...(opts.known?.test ?? [])]);
    g.ok = g.results.every((r) => r.ok || r.known);
  }
  g.results.push(...await opts.packs?.(c.dir) ?? []); // after the others, so that nothing writes in the folder meanwhile
  g.ok = g.results.every((r) => r.ok || r.known);
  const bust = g.results.filter((r) => !r.ok && !r.known);
  const checks = g.results.map((r) => ({ name: r.name, ok: r.ok, ...(r.known && { known: true }), ...(r.broken && { broken: true, said: r.said }), ...(r.cached && { cached: true }) }));
  return { ...c, ok: g.ok, checks, failed: bust[0]?.name ?? "", failing: [...new Set(bust.flatMap((r) => r.failing ?? []))].slice(0, 20), problem: bust.map((r) => `### ${r.name} failed\n${r.log}`).join("\n\n") };
}

/** The branch of a run when there is work on it that the project doesn't have, else "". */
export async function builtSoFar(root, run) {
  const at = `mnm/${run}/main`;
  return (await git(root, "log", "--oneline", "-1", at, "--not", "HEAD")) ? at : "";
}

/** What the hidden tests at commit `before` had that is gone at `after`: names of tests, and assertions by number. By what is written in the files, for every language. */
export async function lostTests(root, before, after) {
  const read = async (at) => (await Promise.all(lines(await git(root, "ls-tree", "-r", "--name-only", at, "--", EVIL)).map((f) => git(root, "show", `${at}:${f}`)))).join("\n");
  const names = (text) => [...text.matchAll(/^\s*(?:async\s+)?def (test\w*)|\b(?:test|it)(?:\.\w+)?\(\s*(["'`])(.+?)\2|^func (Test\w+)|^\s*fn (\w+)/gm)].map((m) => m[1] ?? m[3] ?? m[4] ?? m[5]);
  const asserts = (text) => text.match(/\bassert|\bexpect\s*\(|\braises\s*\(|\bt\.(?:Error|Fatal)/g)?.length ?? 0;
  const [old, now] = [await read(before), await read(after)], left = names(now), fewer = asserts(old) - asserts(now);
  return [...names(old).filter((n) => { const i = left.indexOf(n); if (i >= 0) left.splice(i, 1); return i < 0; }), ...(fewer > 0 ? [`${fewer} assertions`] : [])];
}

/** Keeps what somebody had when their time was up on a branch of its own, so that the next one goes on from there. Its name, or "" when there is nothing to keep. */
export async function keepBegun(root, worktree, base, run, name, mine) {
  const c = await collect(root, worktree, base, `Unfinished: ${name}`, mine);
  if (!c.changed.length || c.changed.some((f) => f.startsWith(EVIL + "/"))) return "";
  const at = `mnm/${run}/begun-${name}`;
  await git(root, "branch", "-f", at, c.head);
  return at;
}

export function mergeInto(target, commit, message) {
  return locked(target, async () => {
    try {
      await git(target, ...ME, "merge", "--no-ff", "-q", "-m", message, commit);
      return { ok: true, problem: "" };
    } catch (e) {
      const files = await git(target, "diff", "--name-only", "--diff-filter=U").catch(() => "");
      await git(target, "merge", "--abort").catch(() => {});
      return { ok: false, conflict: !!files, problem: files ? `It conflicts with newer work in: ${files.replace(/\n/g, ", ")}` : e.message };
    }
  });
}

/** Makes `target` exactly what `commit` is, on top of its own history. For work that was measured as a whole and may have begun at an earlier version, where a merge would mix the two. */
export const become = (target, commit, message) => locked(target, async () => {
  const at = await git(target, ...ME, "commit-tree", `${commit}^{tree}`, "-p", "HEAD", "-p", commit, "-m", message);
  await git(target, "reset", "-q", "--hard", at);
});

/** Takes `target` back to `commit`, which it had before. */
export const backTo = (target, commit) => locked(target, () => git(target, "reset", "-q", "--hard", commit));

/** Puts the hidden tests, exactly as their author wrote them, onto a branch. */
export async function plantEvil(dir, commit, drop = []) {
  await git(dir, "rm", "-rqf", "--ignore-unmatch", EVIL);
  await git(dir, "checkout", commit, "--", EVIL);
  for (const f of drop) if (f.startsWith(EVIL + "/")) await git(dir, "rm", "-qf", "--ignore-unmatch", "--", f);
  await commitStaged(dir, "Add harsh tests");
  return fs.existsSync(path.join(dir, EVIL)) ? fs.readdirSync(path.join(dir, EVIL)).length : 0;
}

/** The numbers of the promises (P1, P2...) that the planted hidden tests name. */
export function promises(dir) {
  const at = path.join(dir, EVIL);
  if (!fs.existsSync(at)) return [];
  const files = fs.readdirSync(at, { recursive: true }).map((f) => path.join(at, String(f))).filter((f) => fs.statSync(f).isFile());
  const named = files.flatMap((f) => [...fs.readFileSync(f, "utf8").matchAll(/(?<![A-Za-z0-9])P(\d{1,2})(?!\d)/gi)]);
  return [...new Set(named.map((m) => Number(m[1])))];
}

/** Commits the notes that were just written there. After every check, so nobody takes them for somebody's work. */
export async function commitNotes(dir) {
  await git(dir, "add", "--", FOLDER);
  await commitStaged(dir, "Add MnM's notes");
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

/** The outfits of a run whose AIs have all started. */
export const undressed = async (root, run) => { for (const b of lines(await git(root, "for-each-ref", "--format=%(refname:short)", `refs/heads/mnm/${run}/for-*`).catch(() => ""))) await drop(root, b); };

export async function close(root, run) {
  await undressed(root, run);
  const dir = path.join(home(), "trees", run);
  if (!fs.existsSync(dir)) return;
  for (const d of fs.readdirSync(dir)) await git(root, "worktree", "remove", "--force", path.join(dir, d)).catch(() => {});
  // Best effort: a program an agent left running can hold a folder open, and that must not fail a finished run.
  await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}

/** Removes the branch of a run that had nothing to deliver. */
export const drop = (root, branch) => git(root, "branch", "-D", branch).catch(() => {});

export const stat = (dir, base) => git(dir, "diff", "--shortstat", `${base}..HEAD`);
