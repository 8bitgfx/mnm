// `kit race`: several versions of a solver on the same cases, side by side. Clear losers stop early, and one table says who won, if anybody did.
import crypto from "node:crypto";
import os from "node:os";
import { capCommand, runnerWorkers, spare } from "../checks/cap.mjs";
import { door } from "../checks/split.mjs";
import { endTree } from "../checks/underway.mjs";
import { parseJson } from "../basics/files.mjs";
import { sh } from "../basics/shell.mjs";
import { beatsClearly, clearlyWorse, compare, gap, LEAST, mean, ranked, WIN } from "../score/paired.mjs";
import { casesOf, last, listed, threads } from "./each.mjs";

const GB = 1024 ** 3, MOST = 5000, LANES = 64, AGAIN = " (again)";
/** Loss against running alone that counts as crowding: with one case to go by, chance alone does that more often. */
const CROWDED = { 1: 0.02, 2: 0.005 };
const HOLE = /\{\}|(?<![A-Za-z0-9])(?:VERSION|CASE|SECONDS)(?![A-Za-z0-9])/g;
const has = (command, word) => command.some((w) => (w.match(HOLE) ?? []).includes(word));

/** The words before `--` as options, and the command after it. */
export function parse(words, dir = process.cwd()) {
  const at = words.indexOf("--"), command = at < 0 ? [] : words.slice(at + 1), given = [];
  const o = { versions: [], base: "", better: "", cores: 1, memory: 0, seconds: 0, screen: 0, jobs: 0, minutes: 30, probe: true };
  const NUMBERS = { "--cores": "cores", "--memory": "memory", "--seconds": "seconds", "--screen": "screen", "--jobs": "jobs", "--for": "minutes" };
  for (let i = 0; i < Math.max(at, 0); i++) {
    const w = words[i], key = Object.hasOwn(NUMBERS, w) ? NUMBERS[w] : null;
    if (key) { o[key] = Number(words[++i]); if (!(o[key] > 0)) throw new Error(`${w} needs a number.`); }
    else if (w === "--versions") o.versions = [...new Set((words[++i] ?? "").split(",").map((v) => v.trim()).filter(Boolean))];
    else if (w === "--base") o.base = words[++i] ?? "";
    else if (w === "--better") o.better = words[++i] ?? "";
    else if (w === "--score") { try { o.score = new RegExp(words[++i] || "(", "m"); } catch { throw new Error("--score needs a pattern with the number in brackets: --score 'cost: ([-0-9.e+]+)'"); } }
    else if (w === "--no-probe") o.probe = false;
    else if (w === "--list") given.push(...listed(words[++i]));
    else if (w.startsWith("--")) throw new Error(`kit race doesn't know ${w}.`);
    else given.push(w);
  }
  const cases = casesOf(given, dir);
  if (!command.length || !cases.length || o.versions.length < 2) throw new Error("Say which versions, which cases and what to run: kit race --versions a,b --better lower 1..20 -- node solve.mjs VERSION CASE");
  if (!["lower", "higher"].includes(o.better)) throw new Error("Say which score is better: --better lower, or --better higher. The wrong one would drop the best version.");
  o.base ||= o.versions[0];
  if (!o.versions.includes(o.base)) throw new Error(`--base ${o.base} is none of the versions.`);
  if (!has(command, "VERSION")) throw new Error("Put VERSION in the command, where the version's name goes.");
  if (has(command, "SECONDS") && !o.seconds) throw new Error("The command has SECONDS in it, so say how many: --seconds 60.");
  if (o.screen && !(has(command, "SECONDS") && o.screen < o.seconds)) throw new Error("--screen needs SECONDS in the command and a --seconds that is longer.");
  if (o.screen && o.versions.length < 3) throw new Error("--screen leaves out half of the versions, so it needs at least 3.");
  if (cases.length * o.versions.length > MOST) throw new Error(`${cases.length * o.versions.length} runs are more than ${MOST}.`);
  return { ...o, cases, command };
}

/** The command for one run, as words. Without a place for the case it comes last. */
export function wordsFor(command, { version, c, seconds }) {
  const put = { VERSION: version, CASE: c, "{}": c, SECONDS: String(seconds) };
  return [...command.map((w) => w.replace(HOLE, (h) => put[h])), ...(has(command, "CASE") || has(command, "{}") ? [] : [c])];
}

/** What a run says: { score }, or { why } it counts as failed. `pattern`: for a program that prints no JSON. Its last hit counts, and whether the answer is valid is then only what the exit code says. */
export function scoreOf(r, pattern) {
  if (!r.ok) return { why: `exit ${r.code}, ${last(r.out)}` };
  if (pattern) {
    const found = [...r.out.matchAll(new RegExp(pattern, "gm"))].at(-1)?.[1], n = found?.trim() ? Number(found) : NaN;
    return Number.isFinite(n) ? { score: n } : { why: `no number fits --score: ${last(r.out)}` };
  }
  const v = r.out.trim().split("\n").reverse().map(parseJson).find((x) => x && typeof x === "object" && "valid" in x);
  if (!v) return { why: `no line { "valid": true, "score": 1 }: ${last(r.out)}` };
  return v.valid === true && Number.isFinite(v.score) ? { score: v.score } : { why: `not valid. ${String(v.note ?? "")}`.trim().slice(0, 160) };
}

/** The cases in a mixed order that is the same each time: often the small ones come first, and a version must not be dropped for those alone. */
export const mixed = (cases) => cases.map((c) => [crypto.createHash("sha1").update(c).digest("hex"), c]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, c]) => c);

const pct = (x) => `${x > 0 ? "+" : ""}${Number((x * 100).toPrecision(2))}%`;
const by = (x) => pct(Math.abs(x)).slice(x ? 1 : 0);
const chance = (p) => (p < 0.001 ? "p under 0.001" : `p ${p.toFixed(3)}`);
const some = (xs, n = 40) => `${xs.slice(0, n).join(", ")}${xs.length > n ? ` and ${xs.length - n} more` : ""}`;

/**
 * Runs the race. `line(words)`: the words as one shell command. `say` hears each result and each decision as it comes, `keep(text)` stores the full
 * output and returns its id. Returns { ok, text, winner, runs }: the table and the verdict. `ok` is false when the time was up or nothing gave a score.
 */
export async function race(o, { dir = process.cwd(), line, say, keep, exec = sh, free = os.freemem, apart = 50, workers = () => runnerWorkers(o.memory ? { free: Infinity } : {}) }) {
  const { base, better, command } = o, began = Date.now(), till = began + o.minutes * 60000, order = mixed(o.cases), logs = [], out = new Map(), live = new Set();
  const room = o.memory ? Math.max(1, Math.floor((free() - spare()) / (o.memory * GB))) : Infinity, extra = { runs: 0 }, crowd = { level: Infinity, probes: [], said: "" };
  let runs = 0, timeUp = false;
  const share = () => Math.max(1, Math.min(o.jobs || LANES, Math.floor(workers() / o.cores), room, crowd.level));
  const gate = door({ share, free, keep: spare() + o.memory * GB, apart, every: Math.min(100, apart * 2 + 5) });
  const late = (seconds) => Date.now() + seconds * 1000 >= till; // a timed run that can't end any more isn't started

  /** One run: { score }, null as score when it failed, or nothing when it was stopped halfway and so says nothing. */
  async function one(version, c, seconds, what = "") {
    const { cmd, env } = capCommand(line(wordsFor(command, { version, c, seconds })), dir, { workers: o.cores }), t0 = Date.now(), me = { version, what };
    const most = seconds ? seconds * 2000 + 10000 : Infinity, left = Math.max(1, till - t0);
    live.add(me); runs++;
    const r = await exec(cmd, dir, { timeout: Math.min(most, left), env: { ...env, ...threads(o.cores) }, began: (pid) => { me.pid = pid; } }).finally(() => live.delete(me));
    const s = ((Date.now() - t0) / 1000).toFixed(1), name = `${version} on ${c}${what}`, x = r.late && most < left ? { why: `still not done after ${s}s` } : scoreOf(r, o.score);
    logs.push(`##### ${name}: exit ${r.code}, ${s}s\n${r.out.trimEnd()}`);
    if (me.over) return {};
    if (r.late && most >= left) { timeUp = true; say(`CUT    ${s}s ${name}`); return {}; }
    say("score" in x ? `ok     ${s}s ${name}: ${x.score}` : `FAILED ${s}s ${name}: ${x.why}`);
    return { score: x.score ?? null };
  }

  /** How the base does on one or two cases with the computer to itself. That time is idle for the rest, so a short race does without. */
  async function alone(total, seconds) {
    const n = Math.min(share(), total);
    if (!o.probe || n < 2) return;
    if (total < 2 * n) { crowd.said = "Whether so many at once cost quality was not checked: the race is too short for that."; return; }
    for (const c of order.slice(0, total >= 8 * n ? 2 : 1)) {
      if (late(seconds)) return;
      extra.runs++;
      const { score = null } = await one(base, c, seconds, " (alone)");
      if (score !== null) crowd.probes.push({ c, score });
    }
    if (!crowd.probes.length) crowd.said = `Whether so many at once cost quality is unknown: ${base} gave no score alone.`;
  }

  /**
   * Compares the base under load (`seen`: case to score) with the base alone. Worse on each case: half as many at once, and the base once more among those. If that
   * doesn't help, it was chance, and all may run again. Being wrong here is cheap either way: versions on one case share the same load. Returns the cases to run again.
   */
  function crowding(seen, peak, waiting) {
    const { probes } = crowd, off = probes.map((p) => (seen.get(p.c) === null ? 1 : gap(p.score, seen.get(p.c), better))), loss = mean(off);
    const bad = off.every((x) => x > 0) && loss > CROWDED[probes.length], text = `${base} on ${probes.map((p) => p.c).join(" and ")} with ${peak} at once is ${loss > 0 ? `${by(loss)} worse than` : "as good as"} alone`;
    const done = (why, level = crowd.level) => { crowd.level = level; crowd.probes = []; say(crowd.said = `${text}${why}`); return []; };
    if (!bad) return done(crowd.before ? `, so ${peak} at once it stays.` : loss > 0 ? ", which can be chance. So many it stays." : ". So many it stays.");
    if (crowd.before && loss > crowd.before * 0.75) return done(", no better than with more. So it was chance, or not the crowd: as many as before again.", Infinity);
    if (peak < 2 || waiting <= peak) return done(peak < 2 ? "." : ". Too few runs are left to change that.");
    crowd.before = loss; crowd.level = Math.floor(peak / 2);
    say(crowd.said = `${text}: the computer is too crowded. From now on ${crowd.level} at once.`);
    return probes.map((p) => p.c);
  }

  /** All `versions` over the cases, one case after the other. Returns the scores: version to case to score, null where it failed. */
  async function stage(versions, seconds, { what = "", dropping = true } = {}) {
    const res = new Map(versions.map((v) => [v, new Map()])), rivals = versions.length - 1;
    // Each case starts with another version, so that none always gets the quiet moment.
    let queue = order.flatMap((c, i) => versions.map((_, k) => ({ version: versions[(i + k) % versions.length], c }))), left = [...versions], judged = 0, again = null, peak = 0;
    const drop = (v, leader, c, why, n) => {
      left = left.filter((x) => x !== v); queue = queue.filter((x) => x.version !== v || x.again);
      const text = why === "failures" ? `failed on ${c.solved} cases that ${leader} solved` : `worse than ${leader} by ${by(c.gap)} on average, on ${c.won} of ${c.n} cases (${chance(c.sure)})`;
      out.set(v, { after: n, text });
      say(`OUT    ${v} after ${n} cases: ${text}`);
      for (const r of live) if (r.version === v && r.what !== AGAIN) { r.over = true; if (r.pid) endTree(r); }
    };
    const judge = () => {
      for (;;) {
        const full = order.filter((c) => left.every((v) => res.get(v).has(c)));
        if (left.length < 2 || full.length < LEAST || full.length === judged) return;
        const [leader, ...rest] = ranked(new Map(left.map((v) => [v, res.get(v)])), full, better);
        // The last rival decides who wins, so there it takes what naming a winner takes.
        const lost = rest.reverse().map((v) => ({ v, c: compare(res.get(leader), res.get(v), better) })).map((x) => ({ ...x, why: clearlyWorse(x.c, rivals) })).find((x) => x.why && (left.length > 2 || beatsClearly(x.c, rivals)));
        if (!lost) { judged = full.length; return; }
        drop(lost.v, leader, lost.c, lost.why, res.get(lost.v).size);
      }
    };
    const next = () => {
      if (dropping && left.length < 2) queue = [];
      if (queue.length && late(seconds)) { timeUp = true; queue = []; }
      return queue.shift();
    };
    await Promise.all(Array.from({ length: Math.min(queue.length, o.jobs || LANES) }, async () => {
      for (;;) {
        if (!queue.length) return;
        await gate.enter();
        if (live.size >= share()) { gate.leave(); continue; } // it became fewer while this one stood in the door
        const job = next();
        if (!job) { gate.leave(); return; }
        peak = Math.max(peak, live.size + 1);
        const { score } = await one(job.version, job.c, seconds, job.again ? AGAIN : what).finally(gate.leave);
        if (score === undefined) continue;
        if (job.again) again.set(job.c, score);
        else { res.get(job.version).set(job.c, score); if (dropping) judge(); }
        const seen = again ?? res.get(base);
        if (crowd.probes.length && crowd.probes.every((p) => seen.has(p.c))) {
          // Short runs end before all lanes are at work. Then the base goes once more, among as many as there will be.
          const early = !again && peak < share() && queue.length > share(), more = early ? crowd.probes.map((p) => p.c) : crowding(seen, peak, queue.length);
          again = new Map(); peak = 0;
          if (more.length) { extra.runs += more.length; queue.unshift(...more.map((c) => ({ version: base, c, again: true }))); }
        }
      }
    }));
    return { res, left };
  }

  const all = [base, ...o.versions.filter((v) => v !== base)], need = Math.ceil(Math.log2((all.length - 1) / WIN)), first = o.screen || o.seconds;
  const rounds = Math.ceil((all.length * order.length) / share()), guess = (o.screen + o.seconds) * rounds / 60;
  say(`${all.length} versions on ${order.length} cases, ${Math.min(share(), all.length * order.length)} at once, in a mixed order of the cases${guess ? `: at most about ${Math.ceil(guess)} min${guess > o.minutes ? `, and only ${o.minutes} are allowed (--for)` : ""}` : ""}.`);
  if (order.length < need) say(`With fewer than ${need} cases nobody can win by score: that could be chance.`);
  await alone(all.length * order.length, first);

  const notes = [];
  const scores = new Map(all.map((v) => [v, new Map()]));
  let racing = all, left = all;
  if (o.screen) {
    const { res } = await stage(all, o.screen, { what: ` (${o.screen}s)`, dropping: false });
    crowd.probes = []; // those scores belong to the short limit
    if (timeUp) notes.push(`The time was up during the short runs of ${o.screen}s. ${some(all.map((v) => `${v}: ${[...res.get(v).values()].filter((x) => x !== null).length} scores`))}. They decide nothing: each run is in the log.`);
    else if ([...res.values()].every((r) => [...r.values()].every((x) => x === null))) notes.push(`No version had a score after ${o.screen}s, so the short runs left nobody out.`);
    else {
      const rank = ranked(res, order, better), kept = new Set([base, ...rank.slice(0, Math.ceil(all.length / 2))]);
      racing = all.filter((v) => kept.has(v)); left = racing;
      for (const v of rank) if (!kept.has(v)) out.set(v, { screened: true, text: `left out by the short runs (${pct(compare(res.get(v), res.get(base), better).gap)} against ${base} at ${o.screen}s)` });
      notes.push(`Short runs of ${o.screen}s left out ${some(all.filter((v) => !kept.has(v)))}. A version that starts slowly and ends well may be among them. Those scores are not in the table.`);
    }
    say(notes.at(-1));
  }
  if (!timeUp) { const r = await stage(racing, o.seconds); left = r.left; for (const [v, x] of r.res) scores.set(v, x); }

  // The verdict
  const rivals = racing.length - 1, full = order.filter((c) => left.every((v) => scores.get(v).has(c))), rank = ranked(new Map(left.map((v) => [v, scores.get(v)])), full, better), [leader] = rank;
  const valid = (v) => [...scores.get(v).values()].filter((x) => x !== null).length;
  const others = racing.filter((v) => v !== leader).map((v) => ({ v, c: compare(scores.get(leader), scores.get(v), better) }));
  const open = others.filter(({ v, c }) => !(beatsClearly(c, rivals) || (out.has(v) && clearlyWorse(c, rivals)))), won = others.length > 0 && !open.length && valid(leader) > 0;
  const doubt = ({ v, c }) => (c.missed ? `${leader} failed on ${c.missed} cases that ${v} solved` : !c.n ? `${leader} and ${v} have no case with two scores` : !c.gap && !c.won ? `${leader} and ${v} score the same`
    : `${leader} is ${by(c.gap)} ${c.gap < 0 ? "worse" : "better"} than ${v} on average, better on ${c.won} and worse on ${c.lost} of ${c.n} cases: that can be chance (${chance(c.p)})${c.won + c.lost < need ? `. It takes at least ${need} cases that differ` : ""}`);
  const failed = scores.get(leader).size - valid(leader), dropped = [...out.keys()].reverse();
  const rows = [...rank, ...dropped].map((v) => {
    const r = scores.get(v), c = compare(r, scores.get(base), better), became = out.get(v);
    return [v, `${r.size} of ${order.length}`, String(valid(v)), v === base ? "base" : c.n ? `${pct(c.gap)} over ${c.n}` : "-", v === base ? "-" : `${c.won + c.solved} / ${c.lost + c.missed}`,
      became ? `${became.screened ? "" : `dropped after ${became.after} cases: `}${became.text}` : won && v === leader ? "winner" : r.size < order.length ? (timeUp ? "the time was up" : "stopped, the race was decided") : "ran on all cases"];
  });
  const table = [["version", "cases", "valid", `better than ${base} by`, "won / lost", "what became of it"], ...rows], wide = table[0].map((_, i) => Math.max(...table.map((r) => r[i].length)));
  const short = racing.filter((v) => scores.get(v).size < order.length), id = keep(logs.join("\n\n")), ok = !timeUp && racing.some(valid);
  return { ok, winner: won ? leader : null, runs, text: [
    "", ...table.map((r) => r.map((x, i) => x.padEnd(wide[i])).join("  ").trimEnd()),
    `(+ is better, ${better} scores are. The mean over the cases both solved, each as a part of the larger score. A case only one of them solved is won or lost.)`,
    ...notes, ...(crowd.said ? [crowd.said] : []),
    ...(timeUp ? [`NO RESULT, the ${o.minutes} minutes were up: ${some(left.flatMap((v) => order.filter((c) => !scores.get(v).has(c)).map((c) => `${v} on ${c}`)))}`] : []),
    ...(short.length ? [`Not run on all cases: ${some(short.map((v) => `${v} (${scores.get(v).size} of ${order.length})`))}. What they do on the others is unknown.`] : []),
    won ? `WINNER: ${leader}, clearly better than ${others.map(({ v, c }) => `${v} (${c.n ? by(c.gap) : "no score"})`).join(", ")}.${failed ? ` But it failed on ${failed} cases itself.` : ""}`
      : `NO CLEAR WINNER. ${valid(leader) ? some(open.map(doubt), 3) : "No version has a valid score"}.`,
    `${runs} runs${extra.runs ? `, ${extra.runs} of them to see how crowded it is,` : ""} instead of ${all.length * order.length}, in ${((Date.now() - began) / 1000).toFixed(1)}s\n[exit ${ok ? 0 : 1}; each output: kit log ${id} <version> <case>]`,
  ].join("\n") };
}
