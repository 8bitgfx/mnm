// The project's notebook: goals, plans, experiments, decisions, dead ends and results, kept across jobs, runs and models.
// Each is one line, with a full text behind it where there is more to say, how it ended and what it came from. library.mjs opens them.
// Code writes what it saw happen. An agent may only suggest a gotcha, and that stays marked as a claim.
// Nobody reads the whole book: `recall` picks what fits the files and words of the job, within a size limit.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { home } from "./config.mjs";
import { jsonLines, readText } from "./files.mjs";
import { research } from "./research.mjs";
import { version } from "./runs.mjs";
import { together } from "./share.mjs";
import { topics } from "./topics.mjs";

export const hash = (s, n = 10) => crypto.createHash("sha256").update(s).digest("hex").slice(0, n);
/** One line, no control characters, no tags that could close the fence around it. */
export function flat(s, n) {
  const t = String(s ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .replace(/[<>]/g, (c) => (c === "<" ? "‹" : "›")).replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}
const norm = (f) => String(f).replace(/\\/g, "/").replace(/^\.\//, "");

export const bookFile = (root) => {
  // One folder can have several names: a link, or a short one on Windows (RUNNER~1). They all mean the same book.
  let real = path.resolve(root); try { real = fs.realpathSync.native(real); } catch {}
  const at = real.replace(/\\/g, "/"), name = path.basename(at).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30);
  return path.join(home(), "projects", `${name}-${hash(at.toLowerCase(), 8)}`, "notes.jsonl");
};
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
/** Everything ever written on this computer, also what was taken back. */
export const history = (root) => jsonLines(readText(bookFile(root)));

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
 * `end` is one of ENDS, `from` the ids of what it came from, `here` keeps it out of the repository.
 * The same note twice becomes one that was seen twice. `blobs` (file -> git id) shows later whether its files changed.
 */
export function write(root, n, blobs = {}) {
  if (!KINDS[n.kind]) throw new Error(`Unknown note kind ${n.kind}`);
  const text = flat(n.text, 400);
  if (!text) return null;
  const files = [...new Set((n.files ?? []).map(norm))].slice(0, 8);
  const id = idOf(n.kind, text);
  fs.mkdirSync(path.dirname(bookFile(root)), { recursive: true });
  append(root, {
    id, at: now(), kind: n.kind, text, why: flat(n.why, 300) || undefined, files, by: n.by, model: n.model, run: n.run, proven: !!n.proven,
    end: Object.hasOwn(ENDS, n.end ?? "") ? n.end : undefined, from: n.from?.length ? [...new Set(n.from)].filter((x) => x !== id).slice(0, 12) : undefined,
    here: n.here || undefined, full: String(n.full ?? "").trim().length > text.length ? keepText(root, n.full) : undefined,
    blobs: Object.fromEntries(files.filter((f) => blobs[f]).map((f) => [f, blobs[f]])), mnm: version() ?? undefined,
  });
  return id;
}

export const forget = (root, id, why) => append(root, { op: "forget", id, why: flat(why, 200), at: now() });

/** How something ended that was written down while it was still open. */
export const ended = (root, id, end) => append(root, { op: "end", id, end, at: now() });

/** An agent found out that a note is wrong. It stays, marked, until someone settles it: the agent may be the one who is wrong. */
export const dispute = (root, id, why, by) => append(root, { op: "dispute", id, why: flat(why, 200), by, at: now() });

/** What earlier runs left unfinished, newest first. Reviewers get to see these, so only our own: what others shared could talk them round. */
export const open = (root) => own(root).filter((n) => n.kind === "open").reverse();

/** Every note that still stands, oldest first: ours, those that others shared in the repository (`shared`), what an older MnM wrote in the project's .mnm/memory.jsonl, and the pages that sort it all. */
export function all(root) {
  const notes = [...together(root), ...research(root)], when = (n) => n.at ?? "";
  return [...notes, ...topics(root, notes)].sort((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0));
}

/** Only those of this computer. */
export function own(root) {
  const book = new Map();
  for (const n of history(root)) {
    if (n.op === "forget") { book.delete(n.id); continue; }
    if (n.op === "dispute") { if (book.has(n.id)) book.get(n.id).disputed = `${n.why} (${n.by})`; continue; }
    if (n.op === "end") { if (book.has(n.id) && Object.hasOwn(ENDS, n.end)) book.get(n.id).end = n.end; continue; }
    if (!Object.hasOwn(KINDS, n.kind ?? "")) continue;
    const old = book.get(n.id);
    book.delete(n.id); // newest last
    // Replayed steps write the same note again: one run counts once.
    const runs = new Set([...(old?.runs ?? []), n.run]);
    const from = [...new Set([...(old?.from ?? []), ...(n.from ?? [])])];
    book.set(n.id, { ...n, full: n.full ?? old?.full, end: n.end ?? old?.end, from, disputed: old?.disputed, proven: n.proven || !!old?.proven, runs: [...runs], seen: runs.size });
  }
  return [...book.values()];
}

const STOP = new Set(`about after also been before being could does each every from have into just made make more must only other should some
such than that their them then there these they this those user users very want what when where which while will with work would your`.split(/\s/));
/** One or many is the same word. Short names in capitals count too: "VAE" or "GPU" is often the one that says what it is about. */
const words = (s) => new Set([...(String(s).toLowerCase().match(/[\p{L}\p{N}_]{4,}/gu) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(?<=\p{L}{3}[^s\P{L}])s$/u, "")), ...(String(s).match(/\b(?=[A-Z\d]*[A-Z])[A-Z\d]{2,3}\b/g) ?? []).map((w) => w.toLowerCase())]);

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
export const stands = (n, root) => !EMPTY.test(n.text) && (!aboutMnm(n) || (n.mnm ?? null) === version() || fs.existsSync(path.join(root, "swarm/mnm/notes.mjs")));
/** What other AIs concluded in a run of its own. Often overtaken since, so it isn't handed on like a fact. */
const isAnswer = (n) => n.kind === "decision" && /^the council\b/.test(n.by ?? "");
const isRuling = (n) => n.kind === "decision" && /^the Lead\b/.test(n.by ?? "");
/** Two notes that say nearly the same. */
const alike = (a, b) => { const few = Math.min(a.size, b.size); return few > 3 && [...a].filter((w) => b.has(w)).length / few >= 0.6; };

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
  const mark = (sourceId, why) => {
    for (const dep of dependentsOf(activeNotes, sourceId)) {
      if (!out.has(dep)) out.set(dep, why);
    }
  };
  for (const n of activeNotes) if (n.disputed) mark(n.id, `upstream note ${n.id} was disputed`);
  for (const id of forgotten) if (!activeById.has(id)) mark(id, `upstream note ${id} was forgotten`);
  return out;
}

/** The notes that matter for a job, best first, as text of at most `size` characters. */
export const recall = (root, o) => recalled(root, o).map((x) => x.line).join("\n");
/** The same with the id of each, so that nobody is pointed to what is in their brief already: [{ id, line }]. */
export function recalled(root, { as, text = "", files = [], blobs = null, size, skipRun } = {}) {
  size ??= as === "plan" ? 3500 : 1800;
  const every = all(root), weakened = weakenedMap(root, every);
  const book = every.filter((n) => maySee(n, as, true) && n.run !== skipRun && stands(n, root));
  if (!book.length) return [];
  const want = words(`${text} ${files.join(" ")}`), mine = new Set(files.map(norm));
  const dirs = new Set([...mine].map((f) => path.posix.dirname(f)).filter((d) => d !== "."));
  const has = book.map((n) => words(`${n.text} ${n.why ?? ""} ${n.files.join(" ")}`));
  const rare = (w) => Math.log(1 + book.length / (1 + has.filter((h) => h.has(w)).length)); // a word in every note says little
  const scored = book.map((n, i) => {
    const gone = blobs && n.files.length > 0 && n.files.every((f) => !blobs[f]);
    const changed = !!blobs && n.files.some((f) => n.blobs?.[f] && blobs[f] !== n.blobs[f]);
    const fits = [...want].reduce((s, w) => s + (has[i].has(w) ? rare(w) : 0), 0) / Math.max(1, Math.sqrt(has[i].size / 40)); // a long note has every word by chance
    let score = fits;
    if (n.files.some((f) => mine.has(f))) score += 6;
    else if (n.files.some((f) => dirs.has(path.posix.dirname(f)))) score += 2;
    if (score > 0 || as !== "build") score += (n.proven ? 1 : 0) + Math.min(n.seen - 1, 3) * 0.7 + (i / book.length);
    if (as !== "build" && (n.kind === "goal" || n.kind === "result") && i >= book.length - 4) score += 3; // a planner always sees where things stand
    if (as !== "build" && n.by === "the user") score += 2;
    if (changed) score *= 0.6;
    if (n.disputed) score *= 0.6;
    const stale = weakened.get(n.id);
    if (stale) score *= 0.7;
    if (n.shared) score *= 0.8; // our own come first
    return { n, gone, changed, stale, score, fits, words: has[i] };
  }).filter((x) => x.score > 0.5 && !(x.gone && x.n.kind === "gotcha")).sort((a, b) => b.score - a.score);
  // What was found out fits the question or stays out: an unrelated number in a brief only leads astray. The library still has it.
  const best = Math.max(0, ...scored.filter((x) => FOUND.has(x.n.kind)).map((x) => x.fits)), off = (x) => as !== "build" && FOUND.has(x.n.kind) && x.fits < best * 0.4;
  const out = [], told = [], newest = scored.filter((x) => isAnswer(x.n)).reduce((a, x) => (!a || x.n.at > a.at ? x.n : a), null);
  // Planners should know the latest answer for sure, but it comes last: it isn't where they start from.
  const answer = scored.find((x) => x.n === newest), order = answer ? [answer, ...scored.filter((x) => x !== answer)] : scored;
  let left = size;
  for (const x of order) {
    const { n, changed, words: mine } = x;
    if (off(x)) continue;
    if (isAnswer(n) && n !== newest) continue; // a later answer took its place
    if (as === "plan" && n.kind === "goal" && told.some((t) => t.kind === "goal")) continue; // the rest is history
    if (told.some((t) => t.kind === n.kind && alike(t.words, mine))) continue;
    const line = asLine(n, changed, as, x.stale);
    if (line.length + 1 > left) continue;
    left -= line.length + 1;
    out.push({ id: n.id, line });
    told.push({ kind: n.kind, words: mine });
  }
  if (answer && told[0]?.words === answer.words) out.push(out.shift());
  return out;
}

/** With its id, to open it or say that it is wrong. A planner gets more notes and less of each. */
function asLine(n, changed, as, stale) {
  const withId = as !== "judge", cut = (s, plan) => (as === "plan" ? flat(s, plan) : s);
  const tags = [isAnswer(n) ? "what an earlier council thought, so judge it anew" : KINDS[n.kind], n.seen > 1 && `${n.seen} runs`, !n.proven && "unchecked", n.shared && "from the repo", withId && n.id].filter(Boolean).join(", ");
  const why = n.why ? ` Why: ${cut(n.why, 160)}` : "", wrong = n.disputed ? ` BUT someone found this wrong: ${n.disputed}` : stale ? ` BUT re-check (${stale})` : "";
  const files = n.files.length ? ` (${n.files.slice(0, 3).join(", ")}${changed ? "; changed since, check first" : ""})` : "";
  return `- [${tags}] ${cut(n.text, 260)}${why}${wrong}${files} ${n.at.slice(0, 10)}`;
}
