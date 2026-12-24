// Notes shared through the project's own repository: the folder mnm-notes/, one text file for each run, one line for each note.
// A file is written once and never changed, so two computers can't get in each other's way: not on a pull, not in a merge.
// Anybody may have written what is in there. It is information, checked line by line, and never counts as the user's word.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readText } from "../basics/files.mjs";
import { bookFile, forOthers } from "./book.mjs";
import { aboutMnm, ENDS, flat, history, idOf, KINDS, offFile, own } from "./notes.mjs";
import { scrub } from "../basics/scrub.mjs";
import { git } from "../basics/shell.mjs";

// Not "mnm": Python's setuptools takes a folder with a plain name for a second package, and then refuses to install the project.
export const FOLDER = "mnm-notes";
const MARK = "MnM notes.";
const HEAD = `${MARK} What AI runs on this project found out, one note on each line: when | what | the note | why, files, from, run.
goal: what the user wanted. decision: decided. deadend: tried, did not work. gotcha: watch out. result: how a run ended. open: left open.
plan, experiment, finding, source (found by a helper): as they say, and end: how it ended.
"forget" takes an earlier note back, "dispute" says it may be wrong. Made by a program: please add and remove whole files only.
`;
const NAME = /^\d{4}-\d\d-\d\d-[\w-]{1,40}\.txt$/;
const LARGEST = 1e6; // bytes; a larger file is not one of ours, so it is not read
const FULL = 9e5; // a file gets no more than this: git on Windows may add a byte to every line
const DAY = 86400000;
/**
 * A rule is an order, so it never leaves this computer, and none is taken from a repository. Work and mistakes that were
 * fixed stay too: git tells that story already. Full texts never travel, only the lines.
 */
const STAYS = new Set(["rule", "work", "mistake", "topic"]);
const travels = (kind) => !STAYS.has(kind) && Object.hasOwn(KINDS, kind);
/** A time that can be true. One from the far future would win from everybody, for ever. */
const isTime = (at) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(at) && Date.parse(at) < Date.now() + DAY;

// ---- the folder

const look = (at) => { try { return fs.lstatSync(at); } catch { return null; } };
const isOurs = (text) => text.startsWith(MARK);
/** Our files, oldest first. A link could lead anywhere, so it is never followed. */
function files(dir) {
  const at = path.join(dir, FOLDER);
  if (!look(at)?.isDirectory()) return [];
  return fs.readdirSync(at).filter((f) => NAME.test(f)).sort().slice(-2000).map((f) => path.join(at, f))
    .filter((f) => { const s = look(f); return s?.isFile() && s.size < LARGEST; }).map(readText).filter(isOurs);
}
/** "ours", "none", or "theirs": something else with that name, to be left alone. */
export function folder(dir) {
  const at = path.join(dir, FOLDER), s = look(at);
  if (!s || (s.isDirectory() && !fs.readdirSync(at).length)) return "none";
  return files(dir).length ? "ours" : "theirs";
}
/** The same question about a commit. */
export async function inCommit(dir, commit) {
  const names = (await git(dir, "ls-tree", "--name-only", commit, `${FOLDER}/`)).split("\n").filter((f) => NAME.test(f.slice(FOLDER.length + 1)));
  return names.length > 0 && isOurs(await git(dir, "show", `${commit}:${names[0]}`));
}

// ---- a line

const pack = (s) => s.replace(/\|/g, "\\|"), unpack = (s) => s.replace(/\\\|/g, "|");
const inside = (f) => !/^[\\/~]|^[a-z]:|(^|[\\/])\.\.([\\/]|$)|, /i.test(f) && flat(f, 300) === f;
const asLine = (r) => [
  r.at, r.op ? `${r.op} ${r.kind}` : r.kind, r.text, r.why && `why: ${r.why}`, r.files?.length && `files: ${r.files.join(", ")}`, r.by && `from: ${r.by}`, r.run && `run: ${r.run}`, r.end && `end: ${r.end}`,
].filter(Boolean).map(pack).join(" | ");

/** Null for anything that isn't a note as we write them. */
function parse(line) {
  if (line.length > 5000) return null;
  const [at = "", what = "", text = "", ...more] = line.trim().split(" | ").map(unpack), m = /^(?:(forget|dispute) )?([a-z]+)$/.exec(what);
  if (!isTime(at) || !m || !travels(m[2]) || !flat(text, 400)) return null;
  const got = Object.fromEntries(more.map((x) => /^(why|files|from|run|end): (.*)$/.exec(x)).filter(Boolean).map((x) => [x[1], x[2]]));
  const row = { at, op: m[1], kind: m[2], text: flat(text, 400), why: flat(got.why, 300) || undefined, by: flat(got.from, 80) || "somebody", end: Object.hasOwn(ENDS, got.end ?? "") ? got.end : undefined };
  return { ...row, id: idOf(row.kind, row.text), files: (got.files ?? "").split(", ").filter((f) => f && inside(f)).slice(0, 8), run: /^[\w.-]{1,64}$/.test(got.run) ? got.run : "shared" };
}

/** What the files say about each note: { id: { row, at, forgotten, disputes } }. `at` is when somebody last wrote it down. */
function digest(dirs) {
  const out = new Map();
  for (const r of dirs.flatMap(files).flatMap((t) => t.split("\n").slice(1)).map(parse).filter(Boolean)) {
    const k = out.get(r.id) ?? out.set(r.id, { row: null, at: "", forgotten: "", disputes: [] }).get(r.id);
    if (r.op === "forget") { if (r.at > k.forgotten) k.forgotten = r.at; }
    else if (r.op === "dispute") k.disputes.push(r);
    else if (r.at > k.at) Object.assign(k, { row: r, at: r.at });
  }
  // Taking back a note that isn't there means nothing.
  for (const [id, k] of out) if (!k.row) out.delete(id);
  return out;
}
const gone = (k, at = k.at) => k.forgotten >= at;

// ---- reading: together with the notebook of this computer

const clean = (root, s, n) => flat(scrub(s ?? "", root), n);
/** The id a note of ours has in the repository, where keys and folders are taken out of its text. */
const idThere = (root, n) => idOf(n.kind, clean(root, n.text, 400));

/** The last time each note was taken back, and said to be wrong, on this computer: by its id in the repository. */
function saidHere(root, there) {
  const ids = new Map([...there.keys()].map((id) => [id, id])), forgets = new Map(), disputes = [];
  for (const n of history(root)) {
    if (!n.op) ids.set(n.id, idThere(root, n));
    else if (!ids.has(n.id)) continue;
    else if (n.op === "forget") forgets.set(ids.get(n.id), n);
    else if (n.op === "dispute") disputes.push({ ...n, id: ids.get(n.id) });
  }
  return { forgets, disputes };
}

/** The notes of this computer and those in the repository, oldest first. What only the repository says is never `proven`. */
export function together(root) {
  const mine = own(root), there = digest([root]);
  if (!there.size) return mine;
  const { forgets, disputes } = saidHere(root, there), seen = new Set();
  const wrong = (k) => { const d = k?.disputes.filter((x) => x.at > k.at).at(-1); return d && `${d.why ?? "no reason given"} (${d.by}, shared in the repo)`; };
  const ours = mine.flatMap((n) => {
    const id = idThere(root, n), k = there.get(id);
    for (const x of [n, ...(n.also ?? [])]) seen.add(idThere(root, { ...n, text: x.text }));
    return k && gone(k, n.at) ? [] : [{ ...n, disputed: n.disputed ?? wrong(k) }];
  });
  const theirs = [...there].filter(([id, k]) => !seen.has(id) && !gone(k) && !(forgets.get(id)?.at >= k.at)).map(([id, k]) => {
    const here = disputes.filter((d) => d.id === id).at(-1);
    return { ...k.row, by: `${k.row.by}, shared in the repo`, shared: true, proven: false, runs: [k.row.run], seen: 1, says: [{ at: k.at }], disputed: here ? `${here.why} (${here.by})` : wrong(k) };
  });
  return [...ours, ...theirs].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

// ---- sharing: on until the user turns it off for this project, on this computer

/** Off for the main folder is off for all its checkouts; off in another checkout is only off there. */
const offFiles = (root) => [...new Set([offFile(root), path.join(path.dirname(bookFile(root)), "keep-notes-here")])];
const ignored = (root) => { try { execFileSync("git", ["check-ignore", "-q", `${FOLDER}/2026-01-01-x.txt`], { cwd: root, stdio: "ignore", windowsHide: true }); return true; } catch { return false; } };
/** Did the user turn it off? Then nothing leaves for their other projects either. */
export const keptHere = (root) => offFiles(root).some((f) => fs.existsSync(f));
export const isOn = (root) => !forOthers(root) && !keptHere(root) && folder(root) !== "theirs" && !ignored(root);
/** Said once for each project, when its first notes go in. */
export const FIRST = `What MnM learns about this project is now kept in ${FOLDER}, and everyone who can open the repo can read it. Settings > Every run > Share notes in this repo turns that off.`;
/** `there`: how many notes the repository has, whoever shared them. */
export const sharing = (root) => ({ on: isOn(root), there: [...digest([root]).values()].filter((k) => !gone(k)).length });

export async function setSharing(root, on) {
  if (!on) {
    fs.mkdirSync(path.dirname(offFile(root)), { recursive: true });
    fs.writeFileSync(offFile(root), "");
    return sharing(root);
  }
  const fail = (message) => { throw Object.assign(new Error(message), { status: 409 }); };
  if (folder(root) === "theirs") fail(`This project already has something else named ${FOLDER}, so MnM leaves it alone and can't share notes here.`);
  if (ignored(root)) fail(`Git ignores ${FOLDER}/ in this project. Take it out of .gitignore to share notes.`);
  for (const f of offFiles(root)) fs.rmSync(f, { force: true });
  share(root);
  return sharing(root);
}

/**
 * Writes what the repository doesn't have yet into a new file in `dir`: the user's folder, or the copy whose branch they get.
 * Returns how many lines that were. 0 when sharing is off, or there is nothing new.
 */
export function share(root, dir = root, name = crypto.randomBytes(4).toString("hex")) {
  const state = isOn(root) && folder(dir);
  if (!state || state === "theirs") return 0;
  // What waits in the user's folder for their next commit counts as shared too.
  const there = digest([...new Set([root, dir])]), mine = own(root).filter((n) => travels(n.kind) && !n.here && !aboutMnm(n)), { forgets, disputes } = saidHere(root, there), standing = new Set(), rows = [];
  for (const n of mine) {
    const id = idThere(root, n), k = there.get(id);
    standing.add(id);
    // It is written once more when it was learned again since, and ended another way.
    const anew = k && !gone(k) && n.end && n.end !== k.row.end && n.at > k.at;
    if (k && !anew && !(gone(k) && n.at > k.forgotten)) continue;
    rows.push({ at: n.at, kind: n.kind, text: clean(root, n.text, 400), why: clean(root, n.why, 300), files: n.files.filter((f) => inside(f) && scrub(f, root) === f), by: clean(root, n.by, 80), run: n.run, end: n.end });
  }
  for (const [id, f] of forgets) {
    const k = there.get(id);
    if (k && !standing.has(id) && !gone(k) && f.at >= k.at) rows.push({ ...k.row, op: "forget", at: f.at, why: clean(root, f.why, 300), files: [], by: "", run: "" });
  }
  for (const d of disputes) {
    const k = there.get(d.id), n = k?.row ?? mine.find((x) => idThere(root, x) === d.id);
    if (!n || (k ? gone(k) || k.disputes.some((x) => x.at === d.at) : !standing.has(d.id))) continue;
    rows.push({ at: d.at, op: "dispute", kind: n.kind, text: clean(root, n.text, 400), why: clean(root, d.why, 300), by: clean(root, d.by, 80) });
  }
  if (!rows.length && state === "ours") return 0;
  const at = path.join(dir, FOLDER);
  fs.mkdirSync(at, { recursive: true });
  // The first file is written even when it is empty: it shows everybody that this project shares. Many notes at once take several files.
  const texts = [HEAD];
  for (const line of rows.sort((a, b) => (a.at < b.at ? -1 : 1)).map((r) => `${asLine(r)}\n`)) {
    if (Buffer.byteLength(texts.at(-1) + line) >= FULL) texts.push(HEAD);
    texts[texts.length - 1] += line;
  }
  const day = new Date().toISOString().slice(0, 10);
  texts.forEach((text, i) => fs.writeFileSync(path.join(at, `${day}-${name}${i ? `-${i + 1}` : ""}.txt`), text, { flag: "wx" }));
  return rows.length;
}
