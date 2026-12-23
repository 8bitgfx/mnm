// Which notes, documents and code talk about the subject of a text: an index of words, and the choice of what is worth suggesting.
// Words only, no AI: rare ones and names count most, and viewProjection, view_projection and "view projection" are the same.
import fs from "node:fs";
import path from "node:path";
import { langOf, listed } from "../kit/code.mjs";
import { parseJson } from "../basics/files.mjs";
import { isTest } from "../checks/gates.mjs";
import { ownFile } from "./book.mjs";
import { flat, fullText } from "./notes.mjs";
import { phrase, termsOf, WORD } from "../basics/words.mjs";

// ---- what goes in

const DOC = /\.(?:md|mdx|markdown|txt|rst|adoc|tex)$/i, MORE_CODE = /\.(?:c|cc|cpp|h|hpp|cs|java|kt|swift|rb|php|glsl|wgsl|hlsl|metal|sql|jl|r|lean|vue|svelte)$/i;
/** Never suggested: what builders noted and shared (it would reach those who judge them), hidden tests, and what tools keep in folders with a dot. */
const NOT = /(?:^|\/)(?:mnm-notes|mnm-proof|tests\/evil|\.[^/]+)\/|(?:^|\/)(?:license|licence|copying|notice|changelog|requirements)[\w.-]*$/i;
export const fits = (f) => (DOC.test(f) || langOf(f) || MORE_CODE.test(f)) && !NOT.test(f);
const MOST_FILES = 8000, MOST_BYTES = 400000, READ = 60000;

/** What a file is called by whoever wrote it: its first heading, or the comment it opens with. */
function headOf(file, text) {
  if (DOC.test(file)) return /^#{1,3}\s+(.+)$/m.exec(text.slice(0, 5000))?.[1] ?? "";
  const first = text.slice(0, 1500).replace(/^#!.*\n/, "").split("\n").slice(0, 4).find((l) => /^\s*(?:\/\/|#(?!include|pragma|!)|\/\*+|--|"""|''')\s*\S/.test(l) && !/eslint|copyright|licen[cs]e|coding[:=]|@ts-/i.test(l));
  return first?.replace(/^\s*(?:\/\/+!?|#+|\/\*+|--+(?:\[\[)?|"""|''')\s*|\s*(?:\*\/|"""|''')\s*$/g, "") ?? "";
}
const NAMES = /\b(?:function|class|def|fn|func|struct|interface|trait|enum)\s+([\w$]+)/g;

const hashed = new Map();
/** The terms of a word as numbers, remembered: code repeats its words a lot. */
function numbers(word) {
  let got = hashed.get(word);
  if (!got) {
    got = termsOf(word).map(hash);
    if (hashed.size > 200000) hashed.clear();
    hashed.set(word, got);
  }
  return got;
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

/** The terms of one text with their weight. In `prose` words that stand together count as a pair, in code only inside a name. What it is called counts most, then its headings and the functions it defines. */
function bag({ names = [], heads = [], body = "", prose = false }) {
  const by = new Map(), add = (h, n) => by.set(h, (by.get(h) ?? 0) + n);
  for (const t of names) for (const x of phrase(t)) add(hash(x), 5);
  for (const t of heads) for (const x of phrase(t)) add(hash(x), 3);
  if (prose) for (const x of phrase(body)) add(hash(x), 1);
  else for (const w of body.match(WORD) ?? []) for (const h of numbers(w)) add(h, 1);
  return by;
}
function fileBag(dir, file) {
  const text = fs.readFileSync(path.join(dir, file), "utf8").slice(0, READ), title = flat(headOf(file, text), 110);
  const heads = DOC.test(file) ? [...text.matchAll(/^#{1,4}\s+(.+)$/gm)].slice(0, 60).map((m) => m[1]) : [...text.matchAll(NAMES)].slice(0, 120).map((m) => m[1]);
  return { title, by: bag({ names: [file.split("/").slice(-2).join(" / ").replace(/\.\w+$/, ""), title], heads, body: text, prose: DOC.test(file) }) };
}
const noteBag = (root, n) => ({ title: "", by: bag({ names: [n.text], heads: [n.why ?? "", ...(n.files ?? [])], body: [fullText(root, n), ...(n.also ?? []).map((x) => x.text)].join("\n"), prose: true }) });

// ---- the index: for each text its terms as numbers, in one flat file, so that reading and searching it takes milliseconds

const VERSION = 1, indexFile = (root) => ownFile(root, "words.bin"); // the files differ from checkout to checkout
const OLD = 14 * 86400000; // the index of a checkout nobody used since
const EMPTY = () => ({ at: 0, docs: [], terms: new Uint32Array(0), tf: new Uint8Array(0) });

function load(root) {
  try {
    const b = fs.readFileSync(indexFile(root)), head = b.readUInt32LE(0), n = b.readUInt32LE(4), from = 8 + head;
    const { v, at, docs } = parseJson(b.toString("utf8", 8, from)) ?? {};
    if (v !== VERSION || b.length !== from + n * 5) return EMPTY();
    const copy = b.buffer.slice(b.byteOffset + from, b.byteOffset + b.length);
    return { at, docs: docs.map(([key, stamp, start, n, len, title]) => ({ key, stamp, start, n, len, title })), terms: new Uint32Array(copy, 0, n), tf: new Uint8Array(copy, n * 4, n) };
  } catch { return EMPTY(); }
}

function save(root, x) {
  const head = Buffer.from(JSON.stringify({ v: VERSION, at: x.at, docs: x.docs.map((d) => [d.key, d.stamp, d.start, d.n, d.len, d.title]) })), size = Buffer.alloc(8);
  size.writeUInt32LE(head.length, 0); size.writeUInt32LE(x.terms.length, 4);
  const at = indexFile(root), tmp = `${at}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(tmp, Buffer.concat([size, head, Buffer.from(x.terms.buffer, x.terms.byteOffset, x.terms.byteLength), Buffer.from(x.tf.buffer, x.tf.byteOffset, x.tf.byteLength)]));
    fs.renameSync(tmp, at);
    for (const f of fs.readdirSync(path.dirname(at))) if (/^words-\w+\.bin$/.test(f) && Date.now() - fs.statSync(path.join(path.dirname(at), f)).mtimeMs > OLD) fs.rmSync(path.join(path.dirname(at), f), { force: true });
  } catch { fs.rmSync(tmp, { force: true }); } // somebody else is reading or writing it, and theirs is as good
}

/** `old` with these texts in it and no others. `read(key)` is only asked for what is new or changed. */
export function build(old, want, read, most = Infinity) {
  const have = new Map(old.docs.map((d) => [d.key, d])), until = performance.now() + most, parts = [];
  let late = false, changed = old.docs.length !== want.length;
  for (const { key, stamp } of want) {
    const d = have.get(key);
    if (d?.stamp === stamp) { parts.push({ d }); continue; }
    if (performance.now() > until) { late = true; if (d) parts.push({ d }); continue; }
    changed = true;
    try { const { title, by } = read(key); parts.push({ d: { key, stamp, title, n: by.size, len: [...by.values()].reduce((a, b) => a + b, 0) }, by }); } catch {} // gone meanwhile
  }
  if (!changed) return { ...old, late, changed };
  const total = parts.reduce((n, p) => n + p.d.n, 0), terms = new Uint32Array(total), tf = new Uint8Array(total), docs = [];
  let at = 0;
  for (const { d, by } of parts) {
    const start = at;
    if (by) for (const [h, n] of by) { terms[at] = h; tf[at++] = Math.min(255, n); }
    else { terms.set(old.terms.subarray(d.start, d.start + d.n), at); tf.set(old.tf.subarray(d.start, d.start + d.n), at); at += d.n; }
    docs.push({ ...d, start });
  }
  return { at: old.at, docs, terms, tf, late, changed };
}

const LOOK_AGAIN = 60000;
/**
 * The index of a project: its notes always as they are now, its files as they were a minute ago at most. Reads what changed
 * for `most` milliseconds and leaves the rest for the next one who asks, so nobody waits for a big project.
 */
export async function index(root, notes, { most = 120, again = LOOK_AGAIN } = {}) {
  const old = load(root), by = new Map(notes.map((n) => [n.id, n])), look = !(Date.now() - old.at < again);
  let files = old.docs.filter((d) => !d.key.startsWith("n_"));
  if (look) {
    const all = await listed(root, fits).catch(() => []); // no git project: only its notes
    files = all.sort((a, b) => DOC.test(b) - DOC.test(a)).slice(0, MOST_FILES).flatMap((key) => {
      try { const s = fs.statSync(path.join(root, key)); return s.isFile() && s.size <= MOST_BYTES ? [{ key, stamp: `${Math.round(s.mtimeMs)} ${s.size}` }] : []; } catch { return []; }
    });
  }
  const x = build(old, [...notes.map((n) => ({ key: n.id, stamp: n.at })), ...files], (key) => (by.has(key) ? noteBag(root, by.get(key)) : fileBag(root, key)), most);
  if (look) x.at = x.late ? 0 : Date.now();
  if (look || x.changed) save(root, x);
  return x;
}

// ---- looking something up

/** What agents say whatever they work on. */
const TALK = new Set(phrase(`add again answer apply arg args build call case change check clear code command commit copy correct create current define done edit error exist fail file final find
fine first fix folder full function give good help implement import issue keep last left line list look main map method modify module name next npm number open output part pass path picture place plan
point problem put question read ready remove repo report result return right run script second see set show simple small start state step still stop summary task test text thing think time try
type understand update value verify version whether word work write wrong yes okay ok now then also let going want need one two once again already maybe actually really sure seem passing failing running`));
const isTalk = (t) => t.split("+").every((p) => TALK.has(p));

const K = 1.2, B = 0.5, TOP = 12;
/**
 * Every text that shares words with this one, best first: { key, title, score, sure }. `score` (BM25) is for the order.
 * `sure` (0 to 1) says how much of what the text is about is really the subject there; that decides whether it is worth a word.
 * `ok(key)` leaves texts out before anything is counted.
 */
export function rank(x, text, { files = [], ok = () => true } = {}) {
  const asked = new Map();
  const ask = (t, n) => { const h = hash(t); asked.set(h, { n: (asked.get(h)?.n ?? 0) + n, pair: t.includes("+") }); };
  for (const t of phrase(String(text).slice(0, 8000))) if (!isTalk(t)) ask(t, 1);
  for (const f of files.slice(0, 8)) for (const t of phrase(path.posix.basename(f).replace(/\.\w+$/, ""))) ask(t, 2);
  const docs = x.docs.filter((d) => ok(d.key)), N = docs.length;
  if (!asked.size || !N) return [];
  const found = new Map([...asked.keys()].map((h) => [h, []]));
  for (const [i, d] of docs.entries()) for (let j = d.start, end = d.start + d.n; j < end; j++) found.get(x.terms[j])?.push(i, x.tf[j]);
  // What is in many texts says nothing about any of them.
  const common = Math.max(3, N * 0.35), words = [...asked].filter(([, q]) => !q.pair), known = words.filter(([h]) => found.get(h).length).length;
  const want = [...asked].map(([h, q]) => ({ q, list: found.get(h), df: found.get(h).length / 2 })).filter((t) => t.df && t.df <= common)
    .map((t) => ({ ...t, idf: Math.log(1 + (N - t.df + 0.5) / (t.df + 0.5)) })).sort((a, b) => b.idf * Math.log(1 + b.q.n) - a.idf * Math.log(1 + a.q.n)).slice(0, TOP);
  const all = want.reduce((n, t) => n + t.idf, 0), mean = docs.reduce((n, d) => n + d.len, 0) / N || 1;
  const least = Math.min(2, words.length), by = new Map();
  for (const { q, list, idf } of want) {
    for (let k = 0; k < list.length; k += 2) {
      const i = list[k], tf = list[k + 1], d = by.get(i) ?? by.set(i, { score: 0, met: 0, main: 0, hits: 0, rare: [] }).get(i), full = tf / (1 - B + (B * docs[i].len) / mean);
      d.score += (idf * full * (K + 1)) / (full + K);
      d.rare.push(idf * Math.min(1, full / 2));
      d.hits += q.pair ? 2 : 1;
      d.met += idf;
      d.main += idf * Math.min(1, full / 4); // mentioned once in passing, or what it is about
    }
  }
  const most = Math.log(1 + (N + 0.5) / 1.5);
  const heard = words.length ? 0.4 + 0.6 * (known / words.length) : 1; // a text about things nobody here has a word for
  return [...by].filter(([, d]) => d.hits >= least).map(([i, d]) => {
    // Words that everybody uses can fit completely and still say nothing: two of those that fit have to be rare.
    const { key, title } = docs[i], part = isTest(key) ? 0.4 : 1, [a = 0, b = 0] = d.rare.sort((x, y) => y - x), rare = Math.min(1, (a + b) / most);
    return { key, title, score: d.score * part, sure: ((d.met + d.main) / (2 * all || 1)) * heard * rare * part, rare };
  }).sort((a, b) => b.score - a.score);
}

// ---- what is worth a word

const LEAST = 0.36;
/**
 * At most `n` things that may matter to whoever wrote `text`, or works on `files`: [{ key, title, sure }]. Pure.
 * x: the index. reader: { seen: what they read, were told or were pointed to (a Set of keys), ignored: how many suggestions they left closed }.
 * ignored: for each key how often it was suggested since somebody last opened it. So what nobody opens has to fit better each time.
 * ok(key): may they see it, and is it there.
 */
export function suggest({ text = "", files = [], reader = {} }, { index: x, ignored = new Map(), ok = () => true, n = 2, least = LEAST }) {
  const seen = reader.seen ?? new Set(), mine = new Set(files);
  // `ok` first and `seen` after it: having read something doesn't make its words rarer.
  return rank(x, text, { files, ok }).filter((r) => !seen.has(r.key) && !mine.has(r.key) && r.sure >= Math.min(0.97, least * (1 + 0.25 * (ignored.get(r.key) ?? 0) + 0.08 * (reader.ignored ?? 0)))).slice(0, n);
}
