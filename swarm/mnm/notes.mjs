// The project's notebook: goals, decisions, dead ends, gotchas and results, kept across jobs, runs and models.
// Code writes what it saw happen. An agent may only suggest a gotcha, and that stays marked as a claim.
// Nobody reads the whole book: `recall` picks what fits the files and words of the job, within a size limit.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { home } from "./config.mjs";
import { jsonLines, readText } from "./files.mjs";
import { version } from "./runs.mjs";
import { together } from "./share.mjs";

const hash = (s, n = 10) => crypto.createHash("sha256").update(s).digest("hex").slice(0, n);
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
  rule: "the user's rule", // see rules.mjs; every agent gets these in full, so recall leaves them out
};

/** The same note has the same id, whoever wrote it. */
export const idOf = (kind, text) => `n_${hash(`${kind}|${text.toLowerCase()}`)}`;
/** Everything ever written on this computer, also what was taken back. */
export const history = (root) => jsonLines(readText(bookFile(root)));

/**
 * n: { kind, text, why?, files?, by, run, proven }. `proven` is for what code or the user established.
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
    id, at: now(), kind: n.kind, text, why: flat(n.why, 300) || undefined, files, by: n.by, run: n.run, proven: !!n.proven,
    blobs: Object.fromEntries(files.filter((f) => blobs[f]).map((f) => [f, blobs[f]])), mnm: version() ?? undefined,
  });
  return id;
}

export const forget = (root, id, why) => append(root, { op: "forget", id, why: flat(why, 200), at: now() });

/** An agent found out that a note is wrong. It stays, marked, until someone settles it: the agent may be the one who is wrong. */
export const dispute = (root, id, why, by) => append(root, { op: "dispute", id, why: flat(why, 200), by, at: now() });

/** What earlier runs left unfinished, newest first. Reviewers get to see these, so only our own: what others shared could talk them round. */
export const open = (root) => own(root).filter((n) => n.kind === "open").reverse();

/** Every note that still stands, oldest first, with those that others shared in the repository (`shared`). */
export const all = (root) => together(root);

/** Only those of this computer. */
export function own(root) {
  const book = new Map();
  for (const n of history(root)) {
    if (n.op === "forget") { book.delete(n.id); continue; }
    if (n.op === "dispute") { if (book.has(n.id)) book.get(n.id).disputed = `${n.why} (${n.by})`; continue; }
    if (!KINDS[n.kind]) continue;
    const old = book.get(n.id);
    book.delete(n.id); // newest last
    // Replayed steps write the same note again: one run counts once.
    const runs = new Set([...(old?.runs ?? []), n.run]);
    book.set(n.id, { ...n, disputed: old?.disputed, proven: n.proven || !!old?.proven, runs: [...runs], seen: runs.size });
  }
  return [...book.values()];
}

const STOP = new Set(`about after also been before being could does each every from have into just made make more must only other should some
such than that their them then there these they this those user users very want what when where which while will with work would your`.split(/\s/));
const words = (s) => new Set((String(s).toLowerCase().match(/[\p{L}\p{N}_]{4,}/gu) ?? []).filter((w) => !STOP.has(w)));

/**
 * Who may know what. Reviewers, the judge and the hidden-test writer judge the work, so they never see what
 * builders noted about it: that would be a way to talk them round.
 */
const SEES = {
  plan: ["goal", "decision", "deadend", "gotcha", "result"],
  build: ["decision", "deadend", "gotcha"],
  judge: ["goal", "decision"],
};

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

/** The notes that matter for a job, best first, as text of at most `size` characters. */
export function recall(root, { as, text = "", files = [], blobs = null, size = 1800, skipRun } = {}) {
  const book = all(root).filter((n) => (SEES[as].includes(n.kind) || (as === "plan" && n.shared && n.kind === "open")) && n.run !== skipRun && (as !== "judge" || n.by === "the user") && stands(n, root)
    // A builder has the plan of this run. Conclusions of earlier ones would only pull against it.
    && !(as === "build" && (isAnswer(n) || isRuling(n))));
  if (!book.length) return "";
  const want = words(`${text} ${files.join(" ")}`), mine = new Set(files.map(norm));
  const dirs = new Set([...mine].map((f) => path.posix.dirname(f)).filter((d) => d !== "."));
  const has = book.map((n) => words(`${n.text} ${n.why ?? ""} ${n.files.join(" ")}`));
  const rare = (w) => Math.log(1 + book.length / (1 + has.filter((h) => h.has(w)).length)); // a word in every note says little
  const scored = book.map((n, i) => {
    const gone = blobs && n.files.length > 0 && n.files.every((f) => !blobs[f]);
    const changed = !!blobs && n.files.some((f) => n.blobs?.[f] && blobs[f] !== n.blobs[f]);
    let score = [...want].reduce((s, w) => s + (has[i].has(w) ? rare(w) : 0), 0);
    if (n.files.some((f) => mine.has(f))) score += 6;
    else if (n.files.some((f) => dirs.has(path.posix.dirname(f)))) score += 2;
    if (score > 0 || as !== "build") score += (n.proven ? 1 : 0) + Math.min(n.seen - 1, 3) * 0.7 + (i / book.length);
    if (as !== "build" && (n.kind === "goal" || n.kind === "result") && i >= book.length - 4) score += 3; // a planner always sees where things stand
    if (as !== "build" && n.by === "the user") score += 2;
    if (changed) score *= 0.6;
    if (n.disputed) score *= 0.6;
    if (n.shared) score *= 0.8; // our own come first
    return { n, gone, changed, score, words: has[i] };
  }).filter((x) => x.score > 0.5 && !(x.gone && x.n.kind === "gotcha")).sort((a, b) => b.score - a.score);
  const out = [], told = [], newest = scored.filter((x) => isAnswer(x.n)).reduce((a, x) => (!a || x.n.at > a.at ? x.n : a), null);
  // Planners should know the latest answer for sure, but it comes last: it isn't where they start from.
  const answer = scored.find((x) => x.n === newest), order = answer ? [answer, ...scored.filter((x) => x !== answer)] : scored;
  let left = size;
  for (const { n, changed, words: mine } of order) {
    if (isAnswer(n) && n !== newest) continue; // a later answer took its place
    if (as === "plan" && n.kind === "goal" && told.filter((t) => t.kind === "goal").length === 2) continue; // the rest is history
    if (told.some((t) => t.kind === n.kind && alike(t.words, mine))) continue;
    const line = asLine(n, changed, as === "build");
    if (line.length + 1 > left) continue;
    left -= line.length + 1;
    out.push(line);
    told.push({ kind: n.kind, words: mine });
  }
  if (answer && told[0]?.words === answer.words) out.push(out.shift());
  return out.join("\n");
}

/** A builder also gets the note's id, to say which one is wrong. */
function asLine(n, changed, withId) {
  const tags = [isAnswer(n) ? "what an earlier council thought, so judge it anew" : KINDS[n.kind], n.seen > 1 && `${n.seen} runs`, !n.proven && "unchecked", n.shared && "from the repo", withId && n.id].filter(Boolean).join(", ");
  const why = n.why ? ` Why: ${n.why}` : "", wrong = n.disputed ? ` BUT someone found this wrong: ${n.disputed}` : "";
  const files = n.files.length ? ` (${n.files.slice(0, 3).join(", ")}${changed ? "; changed since, check first" : ""})` : "";
  return `- [${tags}] ${n.text}${why}${wrong}${files} ${n.at.slice(0, 10)}`;
}
