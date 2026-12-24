// Where a project's book lies: one for each repository, whatever the checkout. A book that an older MnM kept for a single checkout is added to it once.
// Asked for all the time, so from files alone: git is only asked once for each repository that has a remote.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { jsonLines, readJson, readText } from "../basics/files.mjs";
import { projects } from "../run/runs.mjs";

const hash = (s, n) => crypto.createHash("sha256").update(s).digest("hex").slice(0, n);
/** One folder can have several names: a link, or a short one on Windows (RUNNER~1). A folder that is gone still gets the name it had, by the parent that is there. */
const real = (dir) => {
  const at = path.resolve(dir), up = path.dirname(at);
  try { return fs.realpathSync.native(at); } catch { return up === at ? at : path.join(real(up), path.basename(at)); }
};
const nameOf = (at) => { const p = at.replace(/\\/g, "/"); return `${path.basename(p).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30)}-${hash(p.toLowerCase(), 8)}`; };
const books = () => path.join(home(), "projects");
const size = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;

// ---- which repository

/** { git, main }: what all its checkouts share, and its main folder. Null for a folder without git. */
function repoOf(dir) {
  const at = path.join(dir, ".git"), s = fs.statSync(at, { throwIfNoEntry: false });
  if (!s) return null;
  let git = at;
  if (s.isFile()) {
    git = path.resolve(dir, /^gitdir: (.+)$/m.exec(readText(at))?.[1].trim() ?? "");
    const shared = readText(path.join(git, "commondir")).trim();
    if (shared) git = path.resolve(git, shared);
  }
  if (!fs.existsSync(path.join(git, "HEAD"))) return null;
  git = real(git);
  return { git, main: path.basename(git) === ".git" ? path.dirname(git) : git };
}

/** The remote it was cloned from, the same however it is written. "" for none, or one on this computer: that says too little. */
function origin(git) {
  const url = /^\s*url\s*=\s*(.+)$/m.exec(/\[remote "origin"\]([^[]*)/.exec(readText(path.join(git, "config")))?.[1] ?? "")?.[1].trim() ?? "";
  const m = /^(?:(?:https?|ssh|git):\/\/)?(?:[^@/]+@)?([\w-]+(?:\.[\w-]+)+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/i.exec(url);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : "";
}
/** Its first commit. "" when nobody can tell, as in a shallow clone. */
function firstCommit(git) {
  if (fs.existsSync(path.join(git, "shallow"))) return "";
  try { return execFileSync("git", ["--git-dir", git, "rev-list", "--max-parents=0", "HEAD"], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim().split(/\s+/).sort().join(" "); } catch { return ""; }
}
/** Two clones are the same project when both the remote and the first commit are. A fork has another remote. */
const printOf = (git) => { const from = origin(git), first = from && firstCommit(git); return first ? hash(`${from} ${first}`, 16) : ""; };

/** Copies in which MnM repairs itself (improve.mjs) are clones of its own repository, and get deleted afterwards. */
const isOwnCopy = (dir) => /^improve[\\/][^\\/]+[\\/]mnm$/.test(path.relative(home(), dir));
const isMnm = (repo) => /^github\.com\/8bitgfx\/(?:mnm|mnm-singularity)$/.test(origin(repo.git)) && fs.existsSync(path.join(repo.main, "swarm/mnm-swarm.ts"));
/** Did this run work in that repository? Its branch is still there when the checkout is long gone. */
const ran = (git, run) => fs.existsSync(path.join(git, "refs/heads/mnm", run)) || readText(path.join(git, "packed-refs")).includes(` refs/heads/mnm/${run}/`);

/** Is the project that was at `dir` surely this repository? `runs`: the runs that worked there, `book`: its old book. */
function same(dir, runs, book, repo, print) {
  if (isOwnCopy(dir)) return isMnm(repo);
  const there = repoOf(real(dir));
  if (there) return there.main === repo.main || (!!print && printOf(there.git) === print);
  if (fs.existsSync(dir)) return false;
  return (!!print && readJson(path.join(book, "repo.json"))?.print === print) || runs.some((r) => ran(repo.git, r));
}

// ---- one book out of several

/** repo.json, next to a book: { print, looked } of its repository, or { into, had } when it was added to another one. */
const about = (book) => readJson(path.join(book, "repo.json")) ?? {};
function say(book, more) {
  const at = path.join(book, "repo.json"), tmp = `${at}.${process.pid}.tmp`;
  fs.mkdirSync(book, { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify({ ...about(book), ...more }));
  fs.renameSync(tmp, at);
}
const lengthOf = (book) => size(path.join(book, "notes.jsonl")) + size(path.join(book, "reading.jsonl"));
/** Where a book went, however often. */
function gone(book) {
  for (let n = 0; n < 5; n++) { const { into } = about(book); if (!into) break; book = path.join(books(), path.basename(into)); }
  return book;
}

/** Adds the lines that aren't there yet, whole ones only. So doing it again, or halfway, does no harm. */
function addLines(from, to, change = (l) => l) {
  const text = readText(to), have = new Set(text.split("\n"));
  const news = readText(from).split("\n").filter((l) => jsonLines(l).length).map(change).filter((l) => !have.has(l));
  if (news.length) fs.appendFileSync(to, `${text && !text.endsWith("\n") ? "\n" : ""}${news.join("\n")}\n`);
}
const merged = (from, to, name, join) => {
  const a = readJson(path.join(from, name)), at = path.join(to, name), b = readJson(at);
  if (a) fs.writeFileSync(at, JSON.stringify(b ? join(a, b) : a));
};

/** Adds one book to another. The old one stays as it is, with a sign that says where it went; what an older MnM still writes there is fetched the next time. */
function absorb(from, to) {
  const had = lengthOf(from), old = about(from), off = fs.existsSync(path.join(from, "keep-notes-here"));
  if (old.into === path.basename(to) && old.had === had) return;
  fs.mkdirSync(path.join(to, "texts"), { recursive: true });
  // What was written where nothing may be shared is never shared from here either.
  addLines(path.join(from, "notes.jsonl"), path.join(to, "notes.jsonl"), off ? (l) => { const n = JSON.parse(l); return n.op ? l : JSON.stringify({ ...n, here: true }); } : undefined);
  addLines(path.join(from, "reading.jsonl"), path.join(to, "reading.jsonl"));
  if (fs.existsSync(path.join(from, "texts"))) fs.cpSync(path.join(from, "texts"), path.join(to, "texts"), { recursive: true, force: false });
  merged(from, to, "tune.json", (a, b) => b);
  merged(from, to, "cards.json", (a, b) => ({ ...b, files: { ...a.files, ...b.files } }));
  merged(from, to, "topics.json", (a, b) => ({ sorted: [...new Set([...(b.sorted ?? []), ...(a.sorted ?? [])])], topics: (a.topics ?? []).reduce((all, t) => {
    const twin = all.find((x) => x.title.toLowerCase() === t.title.toLowerCase()), have = new Set(twin?.lines.map((l) => l.text));
    if (!twin) return [...all, t];
    twin.lines = [...twin.lines, ...t.lines.filter((l) => !have.has(l.text))];
    return all;
  }, b.topics ?? []) }));
  if (off) fs.writeFileSync(path.join(to, `keep-notes-here-${path.basename(from).slice(-8)}`), "");
  say(from, { into: path.basename(to), had });
}

/** One at a time on this computer. False when somebody else took too long: then the next one who looks does it. */
function alone(f) {
  const lock = path.join(books(), ".lock"), until = Date.now() + 5000;
  fs.mkdirSync(books(), { recursive: true });
  for (;;) {
    try { fs.writeFileSync(lock, String(process.pid), { flag: "wx" }); break; } catch {
      if (Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > 60000) fs.rmSync(lock, { force: true });
      else if (Date.now() > until) return false;
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40);
    }
  }
  try { f(); return true; } catch { return false; } finally { fs.rmSync(lock, { force: true }); }
}

const count = () => { try { return fs.readdirSync(books(), { withFileTypes: true }).filter((d) => d.isDirectory()).length; } catch { return 0; } };
/** Gets every book of this repository into one: those of its checkouts, also deleted ones, and of its other clones. */
function gather(mine) {
  const mnm = isOwnCopy(mine.main) && projects().map((p) => repoOf(real(p.project))).find((r) => r && !isOwnCopy(r.main) && isMnm(r)), repo = mnm || mine;
  const book = gone(path.join(books(), nameOf(repo.main))), print = printOf(repo.git), dirs = new Map();
  const add = (dir, run) => dirs.set(dir, [...(dirs.get(dir) ?? []), ...(run ? [run] : [])]);
  add(repo.main);
  for (const w of (() => { try { return fs.readdirSync(path.join(repo.git, "worktrees")); } catch { return []; } })()) {
    const at = readText(path.join(repo.git, "worktrees", w, "gitdir")).trim();
    if (at) add(real(path.dirname(path.resolve(repo.git, "worktrees", w, at))));
  }
  for (const p of projects()) add(real(p.project), p.run);
  fs.mkdirSync(book, { recursive: true });
  for (const [dir, runs] of dirs) {
    const old = path.join(books(), nameOf(dir));
    if (gone(old) !== book && old !== book && about(old).into) continue; // it belongs to somebody else
    if (old !== book && fs.existsSync(old) && same(dir, runs, old, repo, print)) absorb(old, book);
  }
  if (mnm) absorb(path.join(books(), nameOf(mine.main)), book);
  say(book, { print, looked: count() });
}

/** A copy in which MnM works on a task shared with others (tasks/worker.mjs). Its book is its own: what private runs found out must never get into work that others see. The other way is fine, so `gather` adds it to the project's later. */
export const forOthers = (dir) => /^task-[a-z0-9]{6}-\d+$/.test(path.basename(path.resolve(dir))) && real(path.dirname(path.resolve(dir))) === real(path.join(home(), "trees"));

const found = new Map();
/** The folder with everything about the project this folder belongs to. */
function bookOf(root) {
  if (forOthers(root)) return path.join(books(), nameOf(real(root)));
  const at = real(root), key = `${home()}|${at}`, known = found.get(key);
  if (known) return known;
  const repo = repoOf(at);
  if (!repo) return path.join(books(), nameOf(at)); // it may become a repository yet
  const main = path.join(books(), nameOf(repo.main)), mine = path.join(books(), nameOf(at));
  const book = gone(main), { looked } = about(book), behind = (old) => old !== book && lengthOf(old) > 0 && about(old).had !== lengthOf(old);
  if ((looked !== count() || behind(mine) || behind(main)) && !alone(() => gather(repo))) return gone(main);
  found.set(key, gone(main));
  return found.get(key);
}
export const bookFile = (root) => path.join(bookOf(root), "notes.jsonl");
/** A file that each checkout has for itself, next to the book. That of the main folder has the plain name. */
export function ownFile(root, name) {
  const book = bookOf(root), mine = nameOf(real(root)), { name: stem, ext } = path.parse(name);
  return path.join(book, mine === path.basename(book) ? name : `${stem}-${mine.slice(-8)}${ext}`);
}
