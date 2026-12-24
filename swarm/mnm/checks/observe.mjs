// What every command, check and test file of a project should take, and what it says when one departs from that. Plain code watches each run through `kit run`
// and the gates; nobody hears of it while things go as expected. expect.jsonl, next to tune.json, is all it keeps: one line per start, run, question and answer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { jsonLines, readText } from "../basics/files.mjs";
import { bookFile, flat, hash } from "../memory/notes.mjs";
import { mood } from "../computer/presence.mjs";
import { git } from "../basics/shell.mjs";
import { origin } from "./venv.mjs";

const FEW = 3, LATELY = 10 * 60000, FULL = 500000, EVIL = "tests/evil";
const TEST_FILE = /^["']?[\w@./\\-]*(?:\.(?:test|spec)\.\w+|\btest_\w+\.py|\w_test\.(?:py|go))["']?$/;

/** The top of the copy or project a folder is in. */
export function topOf(dir) {
  for (let d = path.resolve(dir); ;) { if (fs.existsSync(path.join(d, ".git"))) return d; const up = path.dirname(d); if (up === d) return path.resolve(dir); d = up; }
}
/** A file for a project and all its copies, beside its book. */
export const shared = (dir, name) => { const top = topOf(dir); return path.join(path.dirname(bookFile(origin(top) ?? top)), name); };
const file = (dir) => shared(dir, "expect.jsonl");
export const rowsOf = (dir) => jsonLines(readText(file(dir)));
/** Never worth failing a command over. */
export function add(dir, ...rows) {
  try { const f = file(dir); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, rows.map((r) => `${JSON.stringify({ at: Date.now(), ...r })}\n`).join("")); if (fs.statSync(f).size > FULL) shorten(f); } catch {}
}
/** Old lines go, but never what was learned from them. */
function shorten(f) {
  const rows = jsonLines(readText(f)), old = rows.slice(0, -400), tmp = `${f}.${process.pid}.tmp`;
  const kept = [...fold(old).keys.values()].flatMap((k) => (k.warm.base || k.cold.base || k.why ? [{ op: "base", id: k.id, key: k.key, hidden: k.hidden, warm: k.warm.base, cold: k.cold.base, why: k.why, fixed: k.fixed, at: old.at(-1).at }] : []));
  fs.writeFileSync(tmp, [...kept, ...rows.slice(-400)].map((r) => `${JSON.stringify(r)}\n`).join("")); fs.renameSync(tmp, f);
}

/** The command as it is typed in any copy, and the name its runs are compared under: a list of test files counts by how long it is. */
export function named(cmd, dir) {
  const top = topOf(dir), at = path.relative(top, path.resolve(dir)).replace(/\\/g, "/");
  const again = [top, top.replace(/\\/g, "/")].reduce((s, t) => s.replaceAll(t, "."), cmd);
  const words = again.replace(/\\/g, "/").replace(/ --ignore=\S+/g, "").split(/\s+/).filter(Boolean), files = words.filter((w) => TEST_FILE.test(w)), many = files.length > 1;
  const said = (many ? [...words.filter((w) => !files.includes(w)), `<${2 ** Math.floor(Math.log2(files.length))}+ test files>`] : words).join(" ");
  const key = `${at ? `${at}$ ` : ""}${flat(said, 300)}`;
  return { id: hash(key, 6), key, at, again, hidden: `${at} ${words.join(" ")}`.includes(EVIL) };
}

const middle = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
const blank = () => ({ base: null, runs: [] });
/** Seconds as if there had been as many tests as when the baseline was taken: twice the tests may take twice as long. */
const even = (r, base) => r.s * (r.n && base?.n ? Math.min(1, base.n / r.n) : 1);
/**
 * { keys, starts }. For each key a baseline cold (the first run in a copy) and one warm: the best three calm runs in a row ever, so that a creeping slowdown
 * never becomes normal by itself. Quicker runs lower it, only `kit expect` with a reason raises it. Failed runs and those on an overloaded computer don't count.
 */
export function fold(rows) {
  const keys = new Map(), starts = new Map();
  for (const r of rows) {
    if (r.op === "start") starts.set(r.t, r); else if (r.t && starts.has(r.t)) starts.get(r.t).end = r.at;
    if (!r.id) continue;
    if (r.op === "drop") { keys.delete(r.id); continue; }
    const k = keys.get(r.id) ?? { id: r.id, key: r.key ?? "", hidden: true, warm: blank(), cold: blank(), runs: [], dirs: new Set(), asked: new Set(), asks: 0, flaps: 0 };
    keys.set(r.id, k);
    if (r.key) { k.key = r.key; k.hidden &&= !!r.hidden; }
    if (r.op === "start") k.dirs.add(r.dir);
    if (r.op === "base") Object.assign(k, { warm: { base: r.warm, runs: [] }, cold: { base: r.cold, runs: [] }, why: r.why, fixed: r.fixed });
    if (r.op === "asked") { k.asked.add(r.run); k.asks++; k.last = r; }
    if (r.op === "flaky") k.flaps++;
    if (r.op === "cause") k.cause = { why: r.why, at: r.at };
    if (r.op === "expect") Object.assign(k, { [r.cold ? "cold" : "warm"]: { base: { s: r.s, n: r.n, set: true }, runs: [] }, why: { text: r.why, by: r.by, at: r.at }, asked: new Set(), asks: 0, open: null, cause: null, fixed: null });
    if (r.op !== "run") continue;
    k.runs = [...k.runs, r].slice(-20);
    if (r.odd === "flaps") k.flaps++;
    if (!r.ok || r.busy) continue;
    const c = r.cold ? k.cold : k.warm;
    c.runs = [...c.runs, r].slice(-9);
    const last = c.runs.slice(-FEW), m = middle(last.map((x) => even(x, c.base)));
    if (last.length === FEW && (!c.base || m < c.base.s)) c.base = { s: m, n: r.n };
    if (r.odd === "slow" || r.odd === "drift") k.open = r;
    else if (k.open) { if (k.cause?.why) k.fixed = k.cause; Object.assign(k, { open: null, cause: null }); } // it is back where it was, measured
  }
  return { keys, starts };
}
/** Seconds from which a run is no longer as expected, or null while too little is known. `n`: how many tests, when that is known. */
export function limit(c, n) {
  if (!c?.base) return null;
  const b = c.base.s * Math.max(1, n && c.base.n ? n / c.base.n : 1), all = c.runs.map((r) => r.s), m = middle(all);
  return Math.max(3 * b, b + 20, b + 6 * middle(all.map((s) => Math.abs(s - m))));
}
const drifts = (c, r) => { const last = [...c.runs.slice(-4), r].map((x) => even(x, c.base)), far = Math.max(1.6 * c.base.s, c.base.s + 10); return last.length === 5 && last[4] > far && middle(last) > far; };

const cpu = () => os.cpus().reduce((n, { times: t }) => ({ idle: n.idle + t.idle, all: n.all + t.user + t.nice + t.sys + t.idle + t.irq }), { idle: 0, all: 0 });
/** What the computer was doing: `since` gives the share of all cores that was in use from then on, by anybody. */
const PC = { now: Date.now, cpu, since: (a) => { const b = cpu(); return b.all > a.all ? 1 - (b.idle - a.idle) / (b.all - a.all) : 0; }, short: () => os.freemem() / os.totalmem() < 0.05 || mood() === "battery" };
/** Too much else going on to blame the command: nearly every core in use, though this command alone doesn't do that. */
const loaded = (pc, load, k) => pc.short() || (load > 0.9 && k?.runs.length >= FEW && load > middle(k.runs.map((r) => r.load ?? 0)) + 0.15);

const secs = (s) => (s < 10 ? Math.round(s * 10) / 10 : Math.round(s)), day = (at) => new Date(at).toISOString().slice(0, 10);
export const nameOf = (k) => (k.hidden ? "hidden tests" : k.key);
/** Whether no file of this copy changed since then: only then a pass and a failure contradict each other. */
async function untouched(dir, at) {
  try {
    if (Number(await git(dir, "log", "-1", "--format=%ct")) * 1000 > at) return false;
    return (await git(dir, "ls-files", "-m", "-o", "--exclude-standard")).split("\n").filter(Boolean).every((f) => fs.statSync(path.join(dir, f)).mtimeMs < at);
  } catch { return false; }
}

/** One question for a key and run, whoever meets it. Three things slow within ten minutes have one cause, so that is said once instead. */
function question(k, r, rows, text) {
  const run = r.run || day(r.at);
  if (k?.asked.has(run)) return { lines: [], rows: [] };
  const near = rows.filter((x) => x.op === "asked" && r.at - x.at < LATELY && x.id !== r.id && x.id !== "many"), others = new Set(near.map((x) => x.id)), told = { op: "asked", id: r.id, run, me: r.me, over: r.over };
  if (others.size < 2) return { lines: [text], rows: [told] };
  if (rows.some((x) => x.op === "asked" && x.id === "many" && r.at - x.at < LATELY)) return { lines: [], rows: [told] };
  return { lines: [`${others.size + 1} commands far over their expectation within 10 min (${[...others, r.id].join(", ")}): this computer or one shared cause, not each by itself.`], rows: [told, { op: "asked", id: "many", run }] };
}

/**
 * Runs `work(began)` for the command `cmd` and returns its result with `odd`: lines for whoever started it, mostly none. `late` hears at once when it runs past its limit.
 * `by`: { run, me }. `hidden`: nobody who builds may see its name. `size(out)`: how many tests ran.
 */
export async function watch({ dir, cmd, by = {}, hidden = false, late, size, pc = PC }, work) {
  const top = topOf(dir), rows = rowsOf(dir), name = named(cmd, dir), k = fold(rows).keys.get(name.id), cold = !k?.dirs.has(top), c = cold ? k?.cold : k?.warm, most = limit(c);
  const who = { id: name.id, t: `${pc.now().toString(36)}${process.pid}${Math.random().toString(36).slice(2, 6)}`, run: by.run ?? "", me: by.me ?? "" }, from = pc.cpu(), t0 = pc.now();
  let pid = 0, said = false, timer;
  const began = (p) => { pid = p; add(dir, { op: "start", ...who, key: name.key, hidden: hidden || name.hidden, dir: top, pid, at: t0 }); };
  const look = () => {
    const s = (pc.now() - t0) / 1000;
    if (loaded(pc, pc.since(from), k)) { timer = setTimeout(look, most * 500); return timer.unref(); }
    said = true;
    late?.(`LATE: ${nameOf({ ...name, hidden: hidden || name.hidden })} takes ${secs(c.base.s)}s, is at ${secs(s)}s and still runs. Hangs? kit state p${pid} stop`);
  };
  if (most && late && !k.asked.has(who.run || day(t0))) { timer = setTimeout(look, most * 1000); timer.unref(); }
  let r;
  try { r = await work(began); } catch (e) { add(dir, { op: "gone", t: who.t }); throw e; } finally { clearTimeout(timer); }
  const s = (pc.now() - t0) / 1000, load = Math.round(pc.since(from) * 100) / 100;
  const row = { op: "run", ...who, key: name.key, hidden: hidden || name.hidden, s: secs(s), ok: !!r.ok, load, at: pc.now(), ...(size?.(r.out) && { n: size(r.out) }), ...(cold && { cold }), ...(r.log && { log: r.log }), ...(name.again !== name.key && { again: name.again }), ...(name.at && { in: name.at }) };
  if (loaded(pc, load, k)) row.busy = true;
  const lines = await judged(dir, row, k, c, rows, said);
  return { ...r, odd: lines };
}

/** Compares a run with what was expected, writes both down, and returns what has to be asked. */
export async function judged(dir, row, k, c, rows = rowsOf(dir), said = false, unit = "s") {
  const b = c?.base, before = k?.runs.at(-1), more = [], lines = [], last5 = (k?.runs ?? []).slice(-5);
  if (row.ok && !row.busy && b) row.odd = row.s > limit(c, row.n) ? "slow" : drifts(c, row) ? "drift" : undefined;
  if (row.odd) {
    row.over = Math.round(row.s - b.s);
    const back = k.fixed && !k.open ? `REGRESSION (fixed ${day(k.fixed.at)}: ${flat(k.fixed.why, 160)}). ` : "", again = k.asks > 1 ? ` ${k.asks + 1}th run with this.` : "";
    const what = row.odd === "drift" ? `CREEPING: ${secs(b.s)}${unit} at its best, ${row.s}${unit} now, slower over 5 runs.` : `EXPECTED ${secs(b.s)}${unit}, TOOK ${row.s}${unit} (${Math.round(row.s / Math.max(b.s, 0.1))}x${row.cold ? ", first run in this copy" : ""}).`;
    const q = question(k, row, rows, `${back}${what}${again} Expected? kit expect ${row.id} yes "<why>". Else find why.`);
    lines.push(...q.lines); more.push(...q.rows);
  } else if (said && !row.ok) { more.push({ op: "asked", id: row.id, run: row.run || day(row.at), me: row.me, over: Math.round(row.s - b.s) }); } else if (!row.ok && before?.ok && !row.busy) {
    const mine = before.me === row.me && before.run === row.run && row.at - before.at < 3600000;
    if (mine && await untouched(topOf(dir), before.at - before.s * 1000)) { row.odd = "flaps"; lines.push(`FLAPS: passed ${Math.round((row.at - before.at) / 60000)} min ago (${row.id}), no file changed since. Not caused by an edit.`); } else if (last5.length >= FEW && last5.every((x) => x.ok) && !mine) lines.push(`STARTED TO FAIL: passed its last ${last5.length} runs, by others too.`);
  }
  add(dir, row, ...more);
  return lines;
}
/** How many processes a job has open, held against other jobs. Returns the question, or "". */
export async function counted(dir, n, by) {
  const key = "processes open at the end of a turn", id = hash(key, 6), rows = rowsOf(dir), k = fold(rows).keys.get(id);
  return (await judged(dir, { op: "run", id, key, s: n, ok: true, at: Date.now(), run: "", me: "", ...by }, k, k?.warm, rows, false, ""))[0] ?? "";
}

/** The agents' own say: what stands, a new expectation with its reason, or forget it. */
export function expect(dir, words, by = {}) {
  const { keys } = fold(rowsOf(dir)), [id, what = "", ...rest] = words, k = keys.get(id), who = [by.me, by.run].filter(Boolean).join(" ") || "by hand";
  const line = (x) => `${x.id} ${x.warm.base ? `${secs(x.warm.base.s)}s` : "?"}${x.cold.base ? `, first ${secs(x.cold.base.s)}s` : ""} ${nameOf(x)}: ${x.why.text} (${x.why.by}, ${day(x.why.at)})`;
  if (!id || id === "list") return [...keys.values()].filter((x) => x.why && !x.hidden).map(line).join("\n") || "Nobody set an expectation. The rest is learned from the runs.";
  if (!k) throw new Error(`No command ${id}. kit state lists them.`);
  if (what === "drop") { add(dir, { op: "drop", id, by: who }); return `${id} forgotten; learned anew from its next ${FEW} runs.`; }
  const yes = /^(?:yes|revise)$/.test(what), last = k.open ?? k.runs.at(-1), s = yes ? last?.s : Number(what), why = flat(rest.join(" "), 300);
  if (!(s > 0) || !why) throw new Error(`kit expect ${id} yes "<why>", kit expect ${id} <seconds> "<why>", or kit expect ${id} drop`);
  add(dir, { op: "expect", id, s, ...(last?.n && { n: last.n }), ...(last?.cold && { cold: true }), why, by: who });
  return `${id}: ${secs(s)}s from now on.`;
}

/** The hidden test files that were slowest last time, while all of them together took over three minutes. For whoever writes the next ones, and for nobody who builds. */
export function slowTests(dir) { const r = rowsOf(dir).findLast((x) => x.op === "hidden"); return r?.s > 180 ? r.slow : []; }

/** The one slow thing of this run worth an AI's look: nobody explained it, and it costs over 5 minutes more in the `left` times it runs again, or it came back in three runs. */
export function costly(dir, run, left) {
  const xs = [...fold(rowsOf(dir)).keys.values()].filter((k) => k.open && !k.cause && !k.hidden && k.asked.has(run));
  return xs.filter((k) => k.asks >= 3 || k.open.over * left > 300).sort((a, b) => b.open.over - a.open.over).map((k) => ({ id: k.id, text: `\`${k.open.again ?? k.key}\`${k.open.in ? ` in ${k.open.in}` : ""} should take ${secs((k.open.cold ? k.cold : k.warm).base.s)} s and took ${k.open.s} s, in ${k.asks} run(s). It passes; it is too slow.${k.fixed ? ` Fixed once before: ${k.fixed.why}` : ""} Find what makes it slow, and where that could be fixed for good.` }))[0] ?? null;
}

const NO = /\b(?:not|no|none|never|without|except|but|fail\w*|broke\w*|before|once|should|if|until|cannot)\b|n't\b/i;
/** Where an agent's words and its own last recorded run disagree: [line]. Only plain statements, one sentence at a time. */
export function belied(dir, { run, me }, text) {
  const own = me ? rowsOf(dir).filter((r) => r.op === "run" && r.run === run && r.me === me && r.key) : [], last = new Map(own.map((r) => [r.key, r])), out = [];
  for (const s of own.length ? String(text ?? "").split(/(?<=[.!?])\s+|\n+/) : []) {
    const says = NO.test(s) ? null : /\b(test|lint|build|check|suite)(?:s|es)?\b[^.!?]{0,60}\b(?:pass(?:es|ed)?|green|succeed(?:s|ed)?|clean)\b/i.exec(s)?.[1].toLowerCase();
    const r = says && own.findLast((x) => (/check|suite/.test(says) ? /test|lint|build|check|tsc/i : new RegExp(says, "i")).test(x.key));
    if (r && !r.ok) out.push(`SAID "${flat(s, 160)}". RECORDED: the last run of ${nameOf(r)} failed${r.log ? ` (kit log ${r.log})` : ""}.`);
    const time = /(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds|min|minutes)\b/i.exec(s), about = time && [...last.values()].find((x) => !x.hidden && s.replace(/\\/g, "/").includes(x.key));
    const claim = about && Number(time[1]) * (/^ms/i.test(time[2]) ? 0.001 : /^m/i.test(time[2]) ? 60 : 1);
    if (about && (about.s > claim * 3 && about.s - claim > 5)) out.push(`SAID "${flat(s, 160)}". RECORDED: ${about.s}s.`);
  }
  return [...new Set(out)].slice(0, 3);
}
