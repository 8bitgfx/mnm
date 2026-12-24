// What a shared task is, and what may happen to it: post, take, renew, release, hand in, send back, merge, stop, ask, answer. Pure: no git, no files.
// Anybody who can push to the repository may have written a task, so `parse` takes nothing on trust. Its text is information, never an order.
import crypto from "node:crypto";
import { parseJson } from "../basics/files.mjs";

const MIN = 60000, HOUR = 60 * MIN;
/** How long a claim holds without being renewed. */
export const TTL = 2 * HOUR, LONGEST = 24 * HOUR;
/** Clocks of two computers differ. Nobody takes over a claim before it is over by this much. */
export const GRACE = 5 * MIN;
export const STATES = ["open", "taken", "handed", "merged", "stopped"];
const LOG = 100, ASKS = 50, FILES = 50, MOST = 200000;

export const ID = /^[a-z0-9]{6}$/;
const WHO = /^[a-f0-9]{12}$/, SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/, REF = /^[A-Za-z0-9][\w.-]{0,63}$/;
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // nothing that looks like something else
export const newId = () => Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join("");
export const newAsk = () => crypto.randomBytes(4).toString("hex");

/** A sentence for whoever asked. `code`: taken, lost, over, changed, not yours, bad, none. */
export class TaskError extends Error { constructor(code, message) { super(message); this.code = code; } }
const no = (code, message) => { throw new TaskError(code, message); };

// ---- reading

// Control characters, and the ones that turn text around or can't be seen: what a person approves must be what is there.
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
export const words = (v, n) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(HIDDEN, "").trim().slice(0, n) : "");
export const line = (v, n) => words(v, n * 2).replace(/\s+/g, " ").slice(0, n);
/** A regular expression also takes ["abc"] for "abc". Only text counts. */
const is = (re, v) => typeof v === "string" && re.test(v);
const time = (v) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) ? v : null);
const who = (v) => (is(WHO, v?.id) ? { id: v.id, name: line(v.name, 40) || "somebody" } : null);
/** A branch name git takes as nothing else: no option, no path out of refs/heads. */
export const isBranch = (v) => typeof v === "string" && v.length <= 200 && /^[\w][\w./+-]*$/.test(v) && !/\.\.|\/\/|\/\.|\.lock(\/|$)|[./]$/.test(v);
/** Files a task may change: a path, a folder ending in "/", or * and ** in it. Relative, inside the project. */
export const isPattern = (v) => typeof v === "string" && v.length > 0 && v.length <= 300 && line(v, 300) === v && !/^[\\/~:!-]|^[a-z]:|\\|(^|\/)\.\.?(\/|$)|(^|\/)\.git(\/|$)/i.test(v);
const list = (v, n) => (Array.isArray(v) ? v.slice(-n) : []);
export const workBranch = (id, n) => `mnm/work/${id}-${n}`;

/** Where a task is talked about. */
export function postOf(p) {
  if (!["discord", "slack"].includes(p?.chat) || ![p.server, p.room, p.thread, p.message].every((x) => is(REF, x))) return null;
  return { chat: p.chat, server: p.server, room: p.room, thread: p.thread, message: p.message };
}

/** The task in this text, or null when it isn't one as we write them. */
export function parse(text, id) {
  const t = text.length <= MOST ? parseJson(text) : null, by = who(t?.by), at = time(t?.at);
  if (t?.v !== 1 || !is(ID, t.id) || (id && t.id !== id) || !by || !at || !is(SHA, t.base) || !isBranch(t.onto) || !STATES.includes(t.state) || !line(t.title, 100)) return null;
  if (!Array.isArray(t.files) || t.files.length > FILES || !t.files.every(isPattern)) return null; // leaving one out would allow more
  if (typeof t.check !== "string" || line(t.check, 500) !== t.check || !Number.isInteger(t.n) || t.n < 0 || t.n > 1e6) return null;
  const maker = who(t.posting?.by), c = t.claim, r = t.result, holder = who(c?.by), worker = who(r?.by);
  const claim = holder && time(c.at) && time(c.until) && c.n === t.n ? { n: c.n, by: holder, at: c.at, until: c.until, why: line(c.why, 200) } : null;
  const result = worker && time(r.at) && is(SHA, r.commit) && Number.isInteger(r.n) && r.n > 0 && r.n <= t.n ? { n: r.n, by: worker, at: r.at, commit: r.commit, text: words(r.text, 1500), ...(is(/^[\w-]{43}$/, r.key) && is(/^[\w-]{86}$/, r.sig) && { key: r.key, sig: r.sig }) } : null;
  if ((t.state === "taken") !== !!claim || (["handed", "merged"].includes(t.state) && !result)) return null;
  return {
    v: 1, id: t.id, title: line(t.title, 100), goal: words(t.goal, 8000), base: t.base, start: is(SHA, t.start) ? t.start : t.base, onto: t.onto, files: t.files, check: t.check, deadline: time(t.deadline),
    by, at, state: t.state, n: t.n, claim, result,
    asks: list(t.asks, ASKS).flatMap((q) => {
      const from = who(q?.by), a = who(q?.answer?.by);
      return from && is(/^[a-f0-9]{8}$/, q.id) && time(q.at) && words(q.text, 1000)
        ? [{ id: q.id, by: from, role: line(q.role, 40), at: q.at, text: words(q.text, 1000), choices: list(q.choices, 5).map((x) => line(x, 80)).filter(Boolean), answer: a && time(q.answer.at) && words(q.answer.text, 2000) ? { by: a, at: q.answer.at, text: words(q.answer.text, 2000) } : null }] : [];
    }),
    log: list(t.log, LOG).flatMap((e) => (who(e?.by) && time(e.at) && is(/^[a-z ]{1,20}$/, e.what) ? [{ at: e.at, by: who(e.by), what: e.what, text: line(e.text, 300) }] : [])),
    post: postOf(t.post), posting: maker && time(t.posting.until) ? { by: maker, until: t.posting.until } : null,
  };
}

/** What the work is, as one short code. Who agrees to a task agrees to exactly this, so a task that was changed afterwards needs a new yes. */
export const spec = (t) => crypto.createHash("sha256").update(JSON.stringify([t.id, t.title, t.goal, t.base, t.start, t.onto, t.files, t.check, t.deadline, t.by.id])).digest("hex").slice(0, 12);

/**
 * Whether a claim is over. `since`: when this computer first saw the claim as it is now. A claim from a computer whose clock is far ahead
 * would never end by its own word, so standing still for its whole length here ends it too.
 */
export function expired(t, now = Date.now(), since = null) {
  if (!t.claim) return false;
  const until = Date.parse(t.claim.until), length = Math.min(LONGEST, Math.max(0, until - Date.parse(t.claim.at)));
  return now > until + GRACE || (since !== null && now > since + length + GRACE);
}
export const over = (t) => t.state === "merged" || t.state === "stopped";
export const free = (t, now, since) => t.state === "open" || (t.state === "taken" && expired(t, now, since));

// ---- changing. Each takes a task and gives a new one, or throws a sentence.

const iso = (ms) => new Date(ms).toISOString();
const add = (t, me, now, what, text, more) => ({ ...t, ...more, log: [...t.log, { at: iso(now), by: me, what, text: line(text, 300) }].slice(-LOG) });
const alive = (t) => (over(t) ? no("over", t.state === "merged" ? "This task is finished and merged." : "This task was stopped.") : t);
const ttlOf = (ms = TTL) => (Number.isFinite(ms) && ms >= MIN && ms <= LONGEST ? ms : no("bad", "A claim lasts 1 minute to 24 hours."));
const poster = (t, me, what) => (t.by.id === me.id ? t : no("not yours", `Only ${t.by.name}, who posted this task, can ${what} it.`));
/** `n` is the number of the claim: who lost it and came back holds an older number, also when it is the same computer. */
const holding = (t, me, n) => {
  alive(t);
  if (t.state !== "taken" || t.claim.by.id !== me.id || (n != null && t.claim.n !== n)) no("lost", t.claim ? `${t.claim.by.name} has this task now, so your claim is over.` : "You don't have this task any more.");
  return t;
};

export function post(me, { id = newId(), title, goal = "", base, onto, files = [], check = "", deadline = null }, now = Date.now()) {
  if (!line(title, 100)) no("bad", "A task needs a title.");
  if (words(goal, 1e6).length > 8000) no("bad", "The goal is longer than 8,000 characters. Put the rest in a file in the project.");
  if (!Array.isArray(files) || files.length > FILES) no("bad", `A task names at most ${FILES} files or folders.`);
  const odd = files.find((f) => !isPattern(f));
  if (odd !== undefined) no("bad", `"${line(odd, 80)}" is no path inside the project. Use src/, docs/a.md or src/**/*.js.`);
  if (line(check, 501) !== check || check.length > 500) no("bad", "The check is one command on one line, 500 characters at most.");
  if (deadline !== null && !(Date.parse(deadline) > now)) no("bad", "The deadline has to be a time that is still to come.");
  const t = { v: 1, id, title: line(title, 100), goal: words(goal, 8000), base, start: base, onto, files, check, deadline: deadline && iso(Date.parse(deadline)), by: me, at: iso(now), state: "open", n: 0, claim: null, result: null, asks: [], log: [], post: null, posting: null };
  return parse(JSON.stringify(add(t, me, now, "posted", ""))) ?? no("bad", "This task can't be written down: its starting commit or branch isn't usable.");
}

/** How long the claim still counts, in words: a time of day would need everybody's time zone. */
const left = (t, now) => { const m = Math.max(1, Math.ceil((Date.parse(t.claim.until) - now) / MIN)); return m > 90 ? `${Math.round(m / 60)} hours` : `${m} minute${m === 1 ? "" : "s"}`; };
/** `agreed`: the `spec` the person saw when they said yes. */
export function take(t, me, { ttl, why = "", agreed, since } = {}, now = Date.now()) {
  alive(t);
  if (agreed && agreed !== spec(t)) no("changed", "This task was changed since you looked at it. Read it again.");
  if (t.state === "handed") no("taken", `${t.result.by.name} has finished this task already. It waits for approval.`);
  if (t.state === "taken" && !expired(t, now, since)) no("taken", t.claim.by.id === me.id ? "You have this task already." : `${t.claim.by.name} already has this task, for another ${left(t, now)}.`);
  const late = t.claim, n = t.n + 1;
  return add(t, me, now, "took", late ? `The claim of ${late.by.name} had run out. ${why}` : why, { state: "taken", n, result: null, claim: { n, by: me, at: iso(now), until: iso(now + ttlOf(ttl)), why: line(why, 200) } });
}
/** Never brings back a claim that somebody could have taken meanwhile and did. One that ran out and nobody wanted goes on. */
export function renew(t, me, { ttl, n } = {}, now = Date.now()) {
  holding(t, me, n);
  return { ...t, claim: { ...t.claim, at: iso(now), until: iso(now + ttlOf(ttl)) } };
}
export const release = (t, me, { n, why = "" } = {}, now = Date.now()) => add(holding(t, me, n), me, now, "gave back", why, { state: "open", claim: null });
/** `key` and `sig` prove whose work it is (sign.mjs). */
export function hand(t, me, { n, commit, text = "", key, sig }, now = Date.now()) {
  holding(t, me, n);
  if (!is(SHA, commit)) no("bad", "The work has to be a commit.");
  return add(t, me, now, "handed in", text, { state: "handed", claim: null, result: { n: t.claim.n, by: me, at: iso(now), commit, text: words(text, 1500), ...(key && sig && { key, sig }) } });
}
const handed = (t, me, what, commit) => {
  poster(alive(t), me, what);
  if (t.state !== "handed") no("bad", "No finished work is waiting for this task.");
  if (commit && t.result.commit !== commit) no("changed", "Other work came in since you looked. Read it again.");
  return t;
};
/** The next one goes on from that work, not from nothing. */
export const sendBack = (t, me, { why = "", commit } = {}, now = Date.now()) => { handed(t, me, "send back", commit); return add(t, me, now, "sent back", why, { state: "open", start: t.result.commit }); };
export const merged = (t, me, { commit, at = "" } = {}, now = Date.now()) => add(handed(t, me, "approve", commit), me, now, "merged", at, { state: "merged" });
/** Work that went in is out again. The task is over all the same: whoever still wants it posts it anew. */
export const undone = (t, me, { why = "" } = {}, now = Date.now()) => add(t.state === "merged" ? poster(t, me, "take out") : no("bad", "This work isn't in the project."), me, now, "taken out", why, { state: "stopped" });
export const stop = (t, me, { why = "" } = {}, now = Date.now()) => add(poster(alive(t), me, "stop"), me, now, "stopped", why, { state: "stopped", claim: null });
export function ask(t, me, { id = newAsk(), text, role = "", choices = [] }, now = Date.now()) {
  if (!words(text, 1000)) no("bad", "Say what you want to know.");
  return add(alive(t), me, now, "asked", text, { asks: [...t.asks, { id, by: me, role: line(role, 40), at: iso(now), text: words(text, 1000), choices: choices.slice(0, 5).map((c) => line(c, 80)).filter(Boolean), answer: null }].slice(-ASKS) });
}
export function answer(t, me, { id, text }, now = Date.now()) {
  alive(t);
  const q = id ? t.asks.find((x) => x.id === id) : t.asks.findLast((x) => !x.answer && x.by.id !== me.id) ?? t.asks.findLast((x) => !x.answer);
  if (!q) no("none", "No question is open on this task.");
  if (q.answer) no("over", `${q.answer.by.name} answered this already.`);
  if (!words(text, 2000)) no("bad", "An answer needs some words.");
  return add(t, me, now, "answered", text, { asks: t.asks.map((x) => (x === q ? { ...x, answer: { by: me, at: iso(now), text: words(text, 2000) } } : x)) });
}
export const say = (t, me, { text }, now = Date.now()) => add(alive(t), me, now, "said", line(text, 300) || no("bad", "Say something."));
/** Before somebody makes the post in the chat, they say so here, so that two bots don't both make one. It counts for 3 minutes. */
const MAKING = 3 * MIN;
export function posting(t, me, { instead = false } = {}, now = Date.now()) {
  if (t.post && !instead) no("over", "This task has a post in the chat already.");
  const until = Date.parse(t.posting?.until ?? 0);
  // A time further away than anybody may ask for comes from a clock that is wrong, and must not keep the others waiting.
  if (t.posting && t.posting.by.id !== me.id && until > now && until <= now + 2 * MAKING) no("taken", `${t.posting.by.name}'s MnM is making the post right now.`);
  return { ...t, posting: { by: me, until: iso(now + MAKING) } };
}
/** Where it is talked about. The first one stays; `instead` puts another in its place, when that one was deleted. */
export const link = (t, me, post, { instead = false } = {}) => (t.post && !instead ? t : { ...t, post: postOf(post) ?? no("bad", "This is no place in a chat."), posting: null });

// ---- on one line, for people and agents

/** Who has to do something now. */
export function waitingOn(t, now = Date.now(), since) {
  if (over(t)) return "nobody";
  const q = t.asks.find((x) => !x.answer);
  if (q) return q.by.id === t.by.id ? (t.claim ?? t.result)?.by.name ?? "whoever knows" : t.by.name;
  if (t.state === "handed") return t.by.name;
  return free(t, now, since) ? "whoever takes it" : t.claim.by.name;
}

/** Goes along the path once for each piece of the pattern. As a regular expression, a pattern full of stars could keep a computer busy for years. */
function fits(pattern, file) {
  let at = Array.from({ length: file.length + 1 }, () => false); // the places in the path that the pattern so far can end at
  at[0] = true;
  for (const s of pattern.split(/(\*\*\/|\*\*|\*)/).filter(Boolean)) {
    const next = Array.from({ length: file.length + 1 }, () => false);
    let on = false;
    for (let i = 0; i <= file.length; i++) {
      if (!s.startsWith("*")) { if (at[i] && file.startsWith(s, i)) next[i + s.length] = true; continue; }
      if (s === "**/") { next[i] = at[i] || (on && file[i - 1] === "/"); on ||= at[i]; continue; } // any folders, or none
      if (s === "*" && file[i - 1] === "/") on = false;
      on ||= at[i];
      next[i] = on;
    }
    at = next;
  }
  return at[file.length];
}
/** Does the task allow this file to change? No list allows every file. */
export const allows = (t, file) => !t.files.length || t.files.some((p) => fits(p.endsWith("/") ? `${p}**` : p, file) || (!p.includes("*") && file.startsWith(`${p}/`)));
