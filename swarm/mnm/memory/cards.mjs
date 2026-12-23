// The library's file cards: what is in a file that agents keep opening, so that the next one needn't read it all. The Librarian, a cheap
// model, writes them (librarian.mjs). Code picks the files, finds the lines, marks what it can't find, and shows a card only while its file is unchanged.
import fs from "node:fs";
import path from "node:path";
import { readJson } from "../basics/files.mjs";
import { bookFile, flat } from "./notes.mjs";
import { fits } from "./shelf.mjs";
import { lately } from "./thread.mjs";

const SMALL = 8000, BIG = 300000, ALL = 400000, MOST = 12, KEEP = 400; // bytes of a file worth a card, bytes and files of one round, cards kept
const at = (root) => path.join(path.dirname(bookFile(root)), "cards.json");
/** { page, files: { file: { blob, lines, what, parts: [{ name, does }], careful, seen } } } */
const load = (root) => { const c = readJson(at(root)); return { page: c?.page ?? "", files: c?.files ?? {} }; };
const open = (text, file) => { for (let i = text.indexOf(file); i >= 0; i = text.indexOf(file, i + 1)) if (!/[\w.-]/.test(text[i - 1] ?? "") && !/[\w-]/.test(text[i + file.length] ?? "")) return true; return false; };

/** The files these threads opened that have no card, or one from before they changed: the most opened first. `blobs`: file -> git id. */
export async function wanted(root, dir, blobs, threads) {
  const { files: have } = load(root), seen = new Map(), all = Object.keys(blobs).filter((f) => fits(f));
  for (const t of threads) {
    const { opened } = await lately(t);
    for (const f of all) if (open(opened, f)) seen.set(f, (seen.get(f) ?? 0) + 1);
  }
  let left = ALL;
  return [...seen].sort((a, b) => b[1] - a[1]).flatMap(([file, n]) => {
    if (have[file]?.blob === blobs[file]) return [];
    let size = 0;
    try { ({ size } = fs.statSync(path.join(dir, file))); } catch {}
    if (size < SMALL || size > BIG || size > left) return [];
    left -= size;
    return [{ file, n }];
  }).slice(0, MOST);
}

const lineOf = (lines, name) => {
  const word = new RegExp(`(^|[^\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w$])`), found = lines.flatMap((l, i) => (word.test(l) ? [i] : []));
  return (found.find((i) => /\b(?:function|def|class|const|let|fn|func|struct|interface|type|enum)\b|^#+ |\(\)\s*\{/.test(lines[i])) ?? found[0] ?? -1) + 1;
};
/** The words, and which names in `backticks` the file doesn't have. They may still be right: a name from another file, or one put together while it runs. So it is said, not thrown away. */
const marked = (text, words, n) => {
  const odd = [...String(words ?? "").matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((w) => !text.includes(w.replace(/\(.*\)$/, "")));
  return flat(words, n) + (odd.length ? ` (not in this file: ${flat(odd.join(", "), 80)})` : "");
};

/** Keeps what the Librarian wrote, and marks what the files don't show. Returns how many cards are new. */
export function keep(root, dir, blobs, asked, { cards = [], page = "" }) {
  const store = load(root), named = new Set(asked.map((a) => a.file));
  let n = 0;
  for (const c of cards) {
    if (!named.has(c.file) || !blobs[c.file]) continue;
    let text;
    try { text = fs.readFileSync(path.join(dir, c.file), "utf8"); } catch { continue; }
    const lines = text.split("\n"), what = marked(text, c.what, 300);
    const parts = (c.parts ?? []).slice(0, 14).map((p) => ({ name: flat(p.name.replace(/\(.*\)$|`/g, ""), 80), does: marked(text, p.does, 160) })).filter((p) => p.name)
      .map((p) => ({ ...p, line: lineOf(lines, p.name) }));
    if (!what) continue;
    store.files[c.file] = { blob: blobs[c.file], lines: lines.length, what, parts, careful: c.careful ? marked(text, c.careful, 240) : "", seen: (store.files[c.file]?.seen ?? 0) + (asked.find((a) => a.file === c.file)?.n ?? 1), at: new Date().toISOString() };
    n++;
  }
  const gone = (l) => [...l.matchAll(/`([\w./-]+\/[\w.-]+\.\w+)`/g)].map((m) => m[1]).filter((f) => !blobs[f] && !Object.keys(blobs).some((x) => x.endsWith(`/${f}`)));
  const said = page.split("\n").map((l) => flat(l, 300)).filter(Boolean).map((l) => `${l}${gone(l).length ? ` (not in the repo: ${gone(l).join(", ")})` : ""}`).join("\n").slice(0, 2400);
  if (said) store.page = said;
  store.files = Object.fromEntries(Object.entries(store.files).filter(([f]) => blobs[f]).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, KEEP));
  fs.mkdirSync(path.dirname(at(root)), { recursive: true });
  const tmp = `${at(root)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, at(root));
  return n;
}

export const pageOf = (root) => load(root).page;
const show = (file, c) => [`${file} (${c.lines} lines): ${c.what}`, ...c.parts.map((p) => `  ${p.line || "(no such name found)"} ${p.name}: ${p.does}`), c.careful && `  Careful: ${c.careful}`].filter(Boolean).join("\n");
/** One card in full, or "" when there is none for the file as it is now. */
export const card = (root, blobs, file) => { const c = load(root).files[file]; return c && c.blob === blobs[file] ? show(file, c) : ""; };

const HEAD = "(a cheap AI wrote this, and code marked the names it could not find, so look at the line itself before something hangs on it)";
/** For whoever plans: what the project is, and which files do what. "" without any. */
export function forPlan(root, blobs, goal) {
  const { page, files } = load(root), good = Object.entries(files).filter(([f, c]) => c.blob === blobs[f]);
  const first = good.sort(([a, x], [b, y]) => goal.includes(path.posix.basename(b)) - goal.includes(path.posix.basename(a)) || y.seen - x.seen).slice(0, 15);
  if (!page && !first.length) return "";
  return `\n\n# The project in short ${HEAD}\n${[page, first.length && `Files, with kit card <file> for what is where in one:\n${first.map(([f, c]) => `- ${f} (${c.lines} lines): ${c.what}`).join("\n")}`].filter(Boolean).join("\n\n")}`;
}
/** For one job: the cards of files its instructions name or it may change, at most four. */
export function forJob(root, blobs, text, files = []) {
  const good = Object.entries(load(root).files).filter(([f, c]) => c.blob === blobs[f] && (files.includes(f) || open(text, f)));
  return good.length ? `\n\n# What is in files you may need ${HEAD}\n${good.slice(0, 4).map(([f, c]) => show(f, c)).join("\n")}` : "";
}
