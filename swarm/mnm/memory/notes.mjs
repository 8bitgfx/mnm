// The project's notebook: goals, plans, experiments, decisions, dead ends and results, kept across jobs, runs and models.
// Each is one line, with a full text behind it where there is more to say, how it ended and what it came from. library.mjs opens them.
// Code writes what it saw happen. An agent may only suggest a gotcha, and that stays marked as a claim.
// Nobody reads the whole book: `recall` picks what fits the files and words of the job, within a size limit.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { bookFile, ownFile } from "./book.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { gated, score as worth } from "./reputation.mjs";
import { research } from "./research.mjs";
import { version } from "../run/runs.mjs";
import { together } from "./share.mjs";
import { topics } from "./topics.mjs";
import { installed, versionsIn } from "./depends.mjs";

export const hash = (s, n = 10) => crypto.createHash("sha256").update(s).digest("hex").slice(0, n);
/** One line, no control characters, no tags that could close the fence around it. */
export function flat(s, n) {
  const t = String(s ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .replace(/[<>]/g, (c) => (c === "<" ? "‹" : "›")).replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}
const norm = (f) => String(f).replace(/\\/g, "/").replace(/^\.\//, "");

export { bookFile };
const append = (root, entry) => fs.appendFileSync(bookFile(root), JSON.stringify(entry) + "\n");
const now = () => new Date().toISOString();

export const KINDS = {
  goal: "what the user wanted", decision: "decided", deadend: "tried, did not work", gotcha: "watch out", result: "how a run ended", open: "left open",
  plan: "a plan", experiment: "an experiment", work: "work that was done", source: "found by a helper", mistake: "a mistake a review found",
  skill: "how to do something here", finding: "found out", topic: "what is known about a subject",
  rule: "the user's rule", // see rules.mjs; every agent gets these in full, so recall leaves them out
};

/** How something ended. */
export const ENDS = { works: "works", less: "works less than hoped", failed: "failed", thin: "not tested enough to say", open: "left open" };

/** The same note has the same id, whoever wrote it. */
export const idOf = (kind, text) => `n_${hash(`${kind}|${text.toLowerCase()}`)}`;
/** Everything ever written on this computer, also what was taken back, oldest first: a book that came out of several has it in pieces. */
export const history = (root) => jsonLines(readText(bookFile(root))).sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? -1 : (a.at ?? "") > (b.at ?? "") ? 1 : 0));

const MOST = 30000; // characters of one full text
const textFile = (root, print) => path.join(path.dirname(bookFile(root)), "texts", `${print}.txt`);
/** The full texts lie next to the book, so that reading the book stays quick. They never leave this computer. */
function keepText(root, full) {
  const text = String(full).trim().slice(0, MOST), print = hash(text, 16), at = textFile(root, print);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  if (!fs.existsSync(at)) fs.writeFileSync(at, text);
  return print;
}
/** Everything there is to say about a note, or "" when its line says it all. */
export const fullText = (root, n) => n.body ?? (/^[0-9a-f]{16}$/.test(n.full ?? "") ? readText(textFile(root, n.full)) : "");

/**
 * n: { kind, text, why?, full?, files?, by, model?, run, proven, end?, from? }. `proven` is for what code or the user established.
 * `end` is one of ENDS, `from` the ids of what it came from, `here` keeps it out of the repository. `test`: what code measured, see entries.mjs.
 * The same note twice becomes one that was seen twice (own). `blobs` (file -> git id) shows later whether its files changed, `pkgs` whether its packages did.
 */
export function write(root, n, blobs = {}) {
  if (!KINDS[n.kind]) throw new Error(`Unknown note kind ${n.kind}`);
  const text = flat(n.text, 400);
  if (!text) return null;
  const files = [...new Set((n.files ?? []).map(norm))].slice(0, 8);
  const id = idOf(n.kind, text);
  fs.mkdirSync(path.dirname(bookFile(root)), { recursive: true });
  const pkgs = versionsIn(root, `${n.text} ${n.why ?? ""}`);
  append(root, {
    id, at: now(), kind: n.kind, text, why: flat(n.why, 300) || undefined, files, by: n.by, model: n.model, run: n.run, proven: !!n.proven,
    end: Object.hasOwn(ENDS, n.end ?? "") ? n.end : undefined, from: n.from?.length ? [...new Set(n.from)].filter((x) => x !== id).slice(0, 12) : undefined,
    here: n.here || fs.existsSync(offFile(root)) || undefined, test: n.test, pkgs: Object.keys(pkgs).length ? pkgs : undefined, full: String(n.full ?? "").trim().length > text.length ? keepText(root, n.full) : undefined,
    blobs: Object.fromEntries(files.filter((f) => blobs[f]).map((f) => [f, blobs[f]])), mnm: version() ?? undefined,
  });
  return id;
}

/** There when the user keeps the notes of this checkout to themselves. */
export const offFile = (root) => ownFile(root, "keep-notes-here");

/** Why a note may no longer be true, or "": its files changed since (`blobs`: file -> git id now), or another version of its package is installed. */
export function stale(root, n, blobs) {
  const file = blobs && n.files?.find((f) => n.blobs?.[f] && blobs[f] !== n.blobs[f]);
  if (file) return `${file} changed since`;
  for (const [name, then] of Object.entries(n.pkgs ?? {})) { const v = installed(root, name); if (v && v !== then && !v.startsWith(`${then}.`)) return `${name} was ${then}, is ${v} now`; }
  return "";
}

export const forget = (root, id, why) => append(root, { op: "forget", id, why: flat(why, 200), at: now() });

/** How something ended that was written down while it was still open. */
export const ended = (root, id, end) => append(root, { op: "end", id, end, at: now() });

/** An agent found out that a note is wrong. It stays, marked, until someone settles it: the agent may be the one who is wrong. */
export const dispute = (root, id, why, by) => append(root, { op: "dispute", id, why: flat(why, 200), by, at: now() });

/** Another note took this one's place (settle.mjs decides whether it may). It stays in the library, marked, and is told to nobody by itself any more. */
export const replace = (root, id, by, why, who) => append(root, { op: "replace", id, by, why: flat(why, 200), who, at: now() });
/** Takes that back. */
export const restore = (root, id) => append(root, { op: "restore", id, at: now() });
/**
 * These notes, with `replaced` ({ by, text, why }) on each whose place another one took. That lasts only as long as the other one stands: when it is
 * taken back, disputed or contradicted, or when the old one is found again later, the old one counts as before.
 */
function overtaken(root, notes) {
  const now = new Map();
  for (const [id, m] of [...bookOf(root)?.marks ?? []].reverse()) {
    const old = byId(notes, id), by = byId(notes, m.by);
    if (!old || !by || by.disputed || by.contra || old.says?.some((s) => s.id && s.at > m.at)) continue;
    let up = by; // two that replace each other: the later word counts
    while (up && up !== old) up = byId(notes, now.get(up.id)?.by);
    if (up !== old) now.set(old.id, { by: by.id, text: by.text, why: m.why });
  }
  return now.size ? notes.map((n) => (now.has(n.id) ? { ...n, replaced: now.get(n.id) } : n)) : notes;
}

/** What earlier runs left unfinished, newest first. Reviewers get to see these, so only our own: what others shared could talk them round. */
export const open = (root) => overtaken(root, own(root)).filter((n) => n.kind === "open" && !n.replaced).reverse();

/** Every note that still stands, oldest first: ours, those that others shared in the repository (`shared`), what an older MnM wrote in the project's .mnm/memory.jsonl, and the pages that sort it all. */
export function all(root) {
  const notes = overtaken(root, [...together(root), ...research(root)]), when = (n) => n.at ?? "";
  return [...notes, ...topics(root, notes)].sort((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0));
}

/** What is learned again and again, each time in other words. A goal, a plan or a mistake is its own thing. */
const LESSONS = new Set(["gotcha", "skill", "finding", "experiment", "deadend", "source"]), MEASURED = new Set(["finding", "experiment", "deadend"]);
const figuresIn = (s) => new Set(String(s).match(/\d+(?:[.,]\d+)*/g) ?? []);
const denies = (s) => /\b(?:not|never|no|cannot|without)\b|n['’]t\b/i.test(s);
const within = (a, b) => [...a].every((x) => b.has(x));
/** Is this the same lesson? Careful, because the two become one: other numbers, a "not", or another job that failed make it another one. */
function sameLesson(a, b) {
  const both = [...a.words].filter((w) => b.words.has(w)).length, few = both / Math.min(a.words.size, b.words.size), all = both / (a.words.size + b.words.size - both);
  if (both < 4 || few < (a.hard ? 0.75 : 0.5) || all < (a.hard ? 0.6 : 0.23) || a.denies !== b.denies || a.job !== b.job) return 0;
  return (a.hard ? within(a.figures, b.figures) && within(b.figures, a.figures) : within(a.figures, b.figures) || within(b.figures, a.figures)) ? all : 0;
}
/** Without what MnM's checks print each time. */
export const bare = (text) => text.replace(/#+ \w+ failed\b.*?(?:started|this work):/, "");
/** Finds the entry that already says this. */
function twins() {
  const by = new Map(), having = new Map();
  return {
    of(n) {
      const text = bare(n.text), hard = MEASURED.has(n.kind);
      const me = { hard, words: words(text), figures: figuresIn(text), denies: hard && denies(text), job: n.kind === "deadend" || n.test?.check ? n.text.split(": ")[0] : "" }, hits = new Map();
      for (const w of me.words) for (const id of having.get(`${n.kind} ${w}`) ?? []) hits.set(id, (hits.get(id) ?? 0) + 1);
      let twin = null, top = 0;
      for (const [id, many] of hits) if (many > 3) { const fit = sameLesson(by.get(id), me); if (fit > top) { twin = id; top = fit; } }
      if (!twin) { by.set(n.id, me); for (const w of me.words) { const k = `${n.kind} ${w}`; having.set(k, (having.get(k) ?? new Set()).add(n.id)); } }
      return twin;
    },
    drop(id) { for (const ids of having.values()) ids.delete(id); by.delete(id); },
  };
}

const turned = (a, b) => (a === "works" && b === "failed") || (a === "failed" && b === "works");
const read = new Map(); // one book is asked for many times in a step
/**
 * Only those of this computer. A lesson that was learned again, also in other words, is one entry: `seen` how often, `also` the other wordings
 * with their ids, `says` what each time says about it (see reputation.mjs), `contra` when it ended the other way another time.
 */
export const own = (root) => (bookOf(root)?.notes ?? []).map((n) => ({ ...n }));
/** The book as it was last read: its notes, and `marks`, the last word on which note took whose place. Null without a book. */
function bookOf(root) {
  const file = bookFile(root), s = fs.statSync(file, { throwIfNoEntry: false }), stamp = s && `${s.size} ${s.mtimeMs}`;
  if (!s) return null;
  if (read.get(file)?.stamp !== stamp) {
    const rows = history(root), marks = new Map();
    for (const e of rows) { if (["restore", "replace"].includes(e.op)) marks.delete(e.id); if (e.op === "replace") marks.set(e.id, e); }
    read.set(file, { stamp, notes: fold(rows), marks });
  }
  return read.get(file);
}
function fold(rows) {
  const book = new Map(), known = new Map(), like = twins();
  const keyOf = (id) => (book.has(id) ? id : known.get(id));
  for (const n of rows) {
    const key = keyOf(n.id), old = book.get(key);
    if (n.op === "forget") { if (old) { book.delete(key); like.drop(key); } continue; }
    if (n.op === "dispute") { if (old) { old.disputed = `${n.why} (${n.by})`; old.says.push({ at: n.at, against: true }); } continue; }
    if (n.op === "end") { if (old && Object.hasOwn(ENDS, n.end)) old.end = n.end; continue; }
    if (!Object.hasOwn(KINDS, n.kind ?? "")) continue;
    const id = old ? key : (LESSONS.has(n.kind) && like.of(n)) || n.id, was = book.get(id);
    known.set(n.id, id);
    if (!was) { book.set(id, { ...n, from: n.from ?? [], proven: !!n.proven, runs: [n.run], seen: 1, also: [], says: [{ at: n.at, sure: !!n.proven && n.end !== "thin", run: n.run, id: n.id, end: n.end, why: n.why }] }); continue; }
    book.delete(id); // newest last
    const mine = { at: n.at, sure: !!n.proven && n.end !== "thin", run: n.run, id: n.id, end: n.end ?? was.end, why: n.why };
    // Replayed steps write the same note again: one run counts once for each wording.
    const says = [...was.says.filter((x) => !x.id || x.run !== n.run || x.id !== n.id), mine], times = says.filter((x) => x.id);
    if (LESSONS.has(n.kind)) for (const x of times) x.against = turned(x.end, mine.end);
    const other = times.findLast((x) => x.against), same = n.id === id, secret = n.here && !was.here; // what must stay here never gets into an entry that is shared
    const first = same && !secret ? n : { ...n, id, text: was.text, why: was.why ?? (secret ? undefined : n.why), full: was.full ?? n.full };
    book.set(id, {
      ...first, full: first.full ?? was.full, end: mine.end, from: [...new Set([...was.from, ...(n.from ?? [])])], disputed: was.disputed, proven: !!n.proven || was.proven,
      files: [...new Set([...(secret ? [] : n.files ?? []), ...was.files ?? []])].slice(0, 8), blobs: { ...was.blobs, ...n.blobs }, pkgs: n.pkgs ?? was.pkgs, test: n.test ?? was.test, here: same ? n.here && was.here : was.here,
      runs: [...new Set([...was.runs, n.run])], seen: times.length, says,
      contra: other && `${ENDS[other.end]} in run ${other.run}${other.why ? `: ${flat(other.why, 120)}` : ""}`,
      also: same || was.also.some((x) => x.id === n.id) ? was.also : [...was.also, { id: n.id, text: n.text, why: n.why, full: n.full }],
    });
  }
  // What came from an entry that is another one's twin came from that one.
  return [...book.values()].map((n) => ({ ...n, from: [...new Set(n.from.map((id) => keyOf(id) ?? id))] }));
}
/** The entry with this id, also when it became part of another one. */
export const byId = (notes, id) => notes.find((n) => n.id === id) ?? notes.find((n) => n.also?.some((x) => x.id === id));

const STOP = new Set(`about after also been before being could does each every from have into just made make more must only other should some
such than that their them then there these they this those user users very want what when where which while will with work would your`.split(/\s/));
/** One or many is the same word. Short names in capitals count too: "VAE" or "GPU" is often the one that says what it is about. */
export const words = (s) => new Set([...(String(s).toLowerCase().match(/[\p{L}\p{N}_]{4,}/gu) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(?<=\p{L}{3}[^s\P{L}])s$/u, "")), ...(String(s).match(/\b(?=[A-Z\d]*[A-Z])[A-Z\d]{2,3}\b/g) ?? []).map((w) => w.toLowerCase())]);

/**
 * Who may know what. The Checker judges the work, so they never see what
 * builders noted about it: that would be a way to talk them round.
 */
const SEES = {
  plan: ["goal", "decision", "deadend", "gotcha", "skill", "result", "finding", "experiment"],
  build: ["decision", "deadend", "gotcha", "skill"],
  judge: ["goal", "decision"],
};
/** What the library has for them on top of that. Nothing for those who judge: only what the user said. */
const SHELF = { plan: ["plan", "work", "source", "mistake", "open", "topic"], build: ["experiment", "finding", "work", "source", "mistake", "topic"], judge: [] };
/** The one place that says who may see a note: in a brief, as a suggestion, or when they ask for it. Somebody unknown gets what a judge gets. */
export function maySee(n, as, brief = false) {
  const who = Object.hasOwn(SEES, as ?? "") ? as : "judge";
  if (!SEES[who].includes(n.kind) && (brief ? !(who === "plan" && n.shared && n.kind === "open") : !SHELF[who].includes(n.kind))) return false;
  // A builder has the plan of this run. Conclusions of earlier ones would only pull against it.
  return who === "judge" ? n.by === "the user" && !n.shared : !(who === "build" && (isAnswer(n) || isRuling(n)));
}

/** Says nothing to anybody: a run that was stopped, a try that never started. */
const EMPTY = /^Stopped before it was finished\b|: Nothing was changed\.?$/;
/** What a builder thought MnM's own checks and rules want. The briefs say what they want today, so such a note ends with the version it was written under. */
const ABOUT_MNM = /\b(?:MnM|[Ss]warm['’]s|[Hh]idden tests?|[Aa]utomatic (?:checks?|runner|tests?)|[Tt]he checks)\b/;
export const aboutMnm = (n) => n.kind === "gotcha" && ABOUT_MNM.test(n.text);
/** Is this note still worth telling? In MnM's own project its rules are the subject, so there they stay. */
export const stands = (n, root) => !EMPTY.test(n.text) && (!aboutMnm(n) || (n.mnm ?? null) === version() || fs.existsSync(path.join(root, "swarm/mnm/memory/notes.mjs")));
/** What other AIs concluded in a run of its own. Often overtaken since, so it isn't handed on like a fact. */
const isAnswer = (n) => n.kind === "decision" && /^the council\b/.test(n.by ?? "");
const isRuling = (n) => n.kind === "decision" && /^the Lead\b/.test(n.by ?? "");
/** Two notes that say nearly the same. */
export const alike = (a, b) => { const few = Math.min(a.size, b.size); return few > 3 && [...a].filter((w) => b.has(w)).length / few >= 0.6; };

/** Names out of code in a text: time_limit, getRunTime, run(). */
const codeNames = (s) => new Set((String(s).match(/\b[A-Za-z]\w*_\w+|\b[a-z]+(?:[A-Z][a-z\d]*)+|\b[A-Za-z]\w{2,}(?=\()/g) ?? []).map((w) => w.toLowerCase()));
/** Are these about the same thing: nearly the same words, or two names out of code in common? */
export function sameThing(a, b) {
  const x = codeNames(a), y = codeNames(b);
  return alike(words(a), words(b)) || [...x].filter((w) => y.has(w)).length > 1;
}
/** About the same thing, and only one of them can be right: they ended the other way, or one says "not" where the other doesn't. */
export const clash = (a, b) => sameThing(a.text, b.text) && (turned(a.end, b.end) || denies(a.text) !== denies(b.text));

const FOUND = new Set(["finding", "experiment", "deadend"]);

/** All transitive dependents of `id` across `from` links (cycle-safe), given the active note list. */
export function dependentsOf(notes, id) {
  const children = new Map();
  for (const n of notes) {
    for (const parent of n.from ?? []) {
      const list = children.get(parent) ?? [];
      list.push(n.id);
      children.set(parent, list);
    }
  }
  const seen = new Set(), stack = [...(children.get(id) ?? [])];
  while (stack.length) {
    const cur = stack.pop();
    if (cur === id || seen.has(cur)) continue;
    seen.add(cur);
    for (const next of children.get(cur) ?? []) stack.push(next);
  }
  return [...seen];
}

/**
 * Finds notes whose transitive upstream premise (`from`) was disputed or forgotten.
 * Returns Map<dependentId, reasonString>.
 */
export function weakenedMap(root, activeNotes = all(root)) {
  const activeById = new Map(activeNotes.map((n) => [n.id, n]));
  const forgotten = new Set();
  for (const ev of history(root)) {
    if (ev.op === "forget") forgotten.add(ev.id);
    else if (ev.id && ev.kind) forgotten.delete(ev.id);
  }
  const out = new Map();
  const mark = (sourceId, why, except) => {
    for (const dep of dependentsOf(activeNotes, sourceId)) {
      if (!out.has(dep) && !except?.has(dep)) out.set(dep, why);
    }
  };
  for (const n of activeNotes) if (n.disputed) mark(n.id, `upstream note ${n.id} was disputed`);
  // What replaced it often came from it, and a page says so itself.
  for (const n of activeNotes) if (n.replaced) mark(n.id, `it builds on ${n.id}, which ${n.replaced.by} replaced`, new Set([n.replaced.by, ...dependentsOf(activeNotes, n.replaced.by), ...activeNotes.filter((x) => x.kind === "topic").map((x) => x.id)]));
  for (const id of forgotten) if (!activeById.has(id)) mark(id, `upstream note ${id} was forgotten`);
  return out;
}

/** The notes that matter for a job, best first, as text of at most `size` characters. */
export const recall = (root, o) => recalled(root, o).map((x) => x.line).join("\n");
/** The same with the id of each, so that nobody is pointed to what is in their brief already: [{ id, line }]. */
export function recalled(root, { as, text = "", files = [], blobs = null, size, skipRun } = {}) {
  size ??= as === "plan" ? 3500 : 1800;
  const every = all(root), weakened = weakenedMap(root, every);
  const book = every.filter((n) => maySee(n, as, true) && !(skipRun && (n.runs ?? [n.run]).every((r) => r === skipRun)) && stands(n, root) && !gated(n) && !n.replaced);
  if (!book.length) return [];
  const want = words(`${text} ${files.join(" ")}`), mine = new Set(files.map(norm));
  const dirs = new Set([...mine].map((f) => path.posix.dirname(f)).filter((d) => d !== "."));
  const has = book.map((n) => words(`${n.text} ${n.why ?? ""} ${n.files.join(" ")}`));
  const rare = (w) => Math.log(1 + book.length / (1 + has.filter((h) => h.has(w)).length)); // a word in every note says little
  const scored = book.map((n, i) => {
    const gone = blobs && n.files.length > 0 && n.files.every((f) => !blobs[f]);
    const fits = [...want].reduce((s, w) => s + (has[i].has(w) ? rare(w) : 0), 0) / Math.max(1, Math.sqrt(has[i].size / 40)); // a long note has every word by chance
    let score = fits;
    if (n.files.some((f) => mine.has(f))) score += 6;
    else if (n.files.some((f) => dirs.has(path.posix.dirname(f)))) score += 2;
    if (score > 0 || as !== "build") score += i / book.length;
    if (as !== "build" && (n.kind === "goal" || n.kind === "result") && i >= book.length - 4) score += 3; // a planner always sees where things stand
    if (as !== "build" && n.by === "the user") score += 2;
    return { n, gone, fit: score, fits, words: has[i] };
  }).filter((x) => x.fit > (x.n.proven ? 0 : 0.5) && !(x.gone && x.n.kind === "gotcha"));
  const top = Math.max(...scored.map((x) => x.fit));
  for (const x of scored) { x.doubt = weakened.get(x.n.id) ?? stale(root, x.n, blobs); x.score = worth(x.n, x.fit / top, { doubt: !!x.doubt }); }
  scored.sort((a, b) => b.score - a.score);
  // What was found out fits the question or stays out: an unrelated number in a brief only leads astray. The library still has it.
  const best = Math.max(0, ...scored.filter((x) => FOUND.has(x.n.kind)).map((x) => x.fits)), off = (x) => as !== "build" && FOUND.has(x.n.kind) && x.fits < best * 0.4;
  const out = [], told = [], newest = scored.filter((x) => isAnswer(x.n)).reduce((a, x) => (!a || x.n.at > a.at ? x.n : a), null);
  // Planners should know the latest answer for sure, but it comes last: it isn't where they start from.
  const answer = scored.find((x) => x.n === newest), order = answer ? [answer, ...scored.filter((x) => x !== answer)] : scored;
  let left = size;
  for (const x of order) {
    const { n, words: mine } = x;
    if (off(x)) continue;
    if (isAnswer(n) && n !== newest) continue; // a later answer took its place
    if (as === "plan" && n.kind === "goal" && told.some((t) => t.kind === "goal")) continue; // the rest is history
    if (told.some((t) => t.kind === n.kind && alike(t.words, mine))) continue;
    const line = asLine(n, as, x.doubt);
    if (line.length + 1 > left) continue;
    left -= line.length + 1;
    out.push({ id: n.id, line });
    told.push({ kind: n.kind, words: mine });
  }
  if (answer && told[0]?.words === answer.words) out.push(out.shift());
  return out;
}

/** What speaks against a note, in words that follow it. "" when nothing does. */
export const doubts = (n, doubt) => [n.replaced && ` REPLACED by ${n.replaced.by}: ${flat(n.replaced.text, 160)}${n.replaced.why ? ` (${n.replaced.why})` : ""}`, n.contra && ` CONTRADICTED: ${n.contra}`, n.disputed ? ` BUT someone found this wrong: ${n.disputed}` : doubt && ` BUT re-check (${doubt})`].filter(Boolean).join("");

/** With its id, to open it or say that it is wrong. A planner gets more notes and less of each. */
function asLine(n, as, doubt) {
  const withId = as !== "judge", cut = (s, plan) => (as === "plan" ? flat(s, plan) : s);
  const tags = [isAnswer(n) ? "what an earlier council thought, so judge it anew" : KINDS[n.kind], n.seen > 1 && `seen ${n.seen} times`, !n.proven && "unchecked", n.shared && "from the repo", withId && n.id].filter(Boolean).join(", ");
  const why = n.why ? ` Why: ${cut(n.why, 160)}` : "", wrong = doubts(n, doubt);
  const files = n.files.length ? ` (${n.files.slice(0, 3).join(", ")})` : "";
  return `- [${tags}] ${cut(n.text, 260)}${why}${wrong}${files} ${n.at.slice(0, 10)}`;
}
