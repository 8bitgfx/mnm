// Looks for an input that breaks a rule: fast-check varies one example and makes what fails small. Here is what it doesn't do: running a command, several at once. Never a proof.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { sh } from "../basics/shell.mjs";
import { library } from "../computer/tools.mjs";
import { above, locate } from "../kit/packages.mjs";

/** The project's own fast-check from version 4 on, or else the one MnM downloaded. */
export async function engine(dir) {
  const own = locate(above(dir), "fast-check"), at = own.at && parseInt(own.version) >= 4 ? own.at : library("fast-check");
  if (!at) throw new Error("fast-check, which makes the cases, isn't on this computer. Get it with: npx -y github:8bitgfx/MNM-Singularity swarm tools");
  const m = await import(pathToFileURL(createRequire(path.join(at, "package.json")).resolve("fast-check")));
  return m.default?.assert ? m.default : m;
}

const kind = (v) => (v === null ? "null" : Array.isArray(v) ? "list" : typeof v);
/** A list of unlike things, such as ["apples", 3]: each has its place and meaning, so none is added, dropped or moved. */
const fixed = (v) => new Set(v.map(kind).filter((k) => k !== "null")).size > 1;

/**
 * The arbitrary that makes things like these `samples`. `own`: how often one of them comes back as it is, against 4 times something new. With 0 it is the plain
 * one, which can take any such value and make it smaller. A key that only some of the samples have may be absent, or null.
 */
export function shaped(fc, samples, own = 0, inside = false) {
  const one = (...xs) => (xs.length === 1 ? xs[0].arbitrary : fc.oneof({ depthSize: "max" }, ...xs)), often = (weight, arbitrary) => ({ weight, arbitrary });
  const of = (k) => samples.filter((v) => kind(v) === k), any = (k, make) => { const vs = of(k); return vs.length ? [often(4, make(vs))] : []; };
  const all = [
    ...any("number", (vs) => {
      const whole = vs.every(Number.isInteger), most = 4 * Math.ceil(Math.max(...vs.map(Math.abs))) + 20, min = vs.some((v) => v < 0) ? -most : -3, max = Math.min(most, Number.MAX_SAFE_INTEGER);
      const real = (o) => fc.double({ ...o, noNaN: true, noDefaultInfinity: true });
      if (!own) return one(often(1, fc.maxSafeInteger()), often(1, real()));
      return one(often(5, fc.integer({ min: Math.max(min, Number.MIN_SAFE_INTEGER), max })), ...(whole ? [] : [often(5, real({ min, max }))]), often(1, fc.maxSafeInteger()));
    }),
    ...any("string", (vs) => {
      const text = fc.string({ unit: "binary" }), char = { minLength: 1, maxLength: 1 };
      // A sign from outside ASCII goes or stays: walking it down through Unicode takes hundreds of steps and ends in one nobody can read.
      if (!own) return fc.string({ unit: fc.oneof(fc.string(char), fc.noShrink(fc.string({ ...char, unit: "binary" }))) });
      const words = [...new Set(vs.flatMap((v) => v.split(/(\s+|\b)/)).filter(Boolean))], part = one(...(words.length ? [often(3, fc.constantFrom(...words))] : []), often(1, fc.string({ unit: "grapheme", maxLength: 2 })));
      return one(often(3, fc.array(part, { maxLength: words.length * 2 + 2, size: "max" }).map((xs) => xs.join(""))), often(1, fc.string()), often(1, text));
    }),
    ...any("boolean", () => fc.boolean()),
    ...any("null", () => fc.constant(null)),
    ...any("list", (vs) => {
      if (vs.some(fixed) && vs.every((v) => v.length === vs[0].length)) return fc.tuple(...vs[0].map((_, i) => shaped(fc, vs.map((v) => v[i]), own, true)));
      const items = vs.flat(), longest = Math.max(...vs.map((v) => v.length));
      return items.length ? fc.array(shaped(fc, items, own, true), own ? { maxLength: longest * 2 + 1, size: "max" } : {}) : fc.array(fc.constant(0), { maxLength: 0 });
    }),
    ...any("object", (vs) => {
      const keys = [...new Set(vs.flatMap(Object.keys))], always = keys.filter((k) => vs.every((v) => Object.hasOwn(v, k)));
      const model = Object.fromEntries(keys.map((k) => [k, shaped(fc, [...vs.filter((v) => Object.hasOwn(v, k)).map((v) => v[k]), ...(always.includes(k) ? [] : [null])], own, true)]));
      return fc.record(model, always.length < keys.length ? { requiredKeys: always } : {});
    }),
  ];
  return own && inside ? one(...all, often(own * all.length, fc.constantFrom(...samples))) : one(...all);
}

/**
 * `ask(case, lane)` answers { state: "holds" | "skip" | "broken" | "cut", why }; "cut" is one that time ended. A process takes far longer to start than a case to
 * make, so all cases are made first and `lanes` of them run at once. Which one is found doesn't depend on who is quicker: the first in the order of the seed counts.
 * Only that one goes back to fast-check, to be made small one step at a time. `over()`: is the time up? `left()`: milliseconds for making it small.
 */
export async function search(fc, ask, example, { seed = 1, cases = 500, lanes = 1, over = () => false, left = () => 30000 } = {}) {
  const out = { tried: 0, skipped: 0 }, seen = new Set([JSON.stringify(example)]), list = [];
  const made = await fc.sample(fc.oneof(shaped(fc, [example], 1), shaped(fc, [example], 8)), { seed, numRuns: cases * 4 }); // some come twice
  for (const c of made) { const key = JSON.stringify(c); if (list.length < cases && !seen.has(key)) { seen.add(key); list.push(JSON.parse(key)); } }
  out.few = list.length < cases;
  let n = 0, hit;
  await Promise.all(Array.from({ length: lanes }, async (_, lane) => {
    while (n < list.length && !hit && !out.late) {
      if (over()) { out.late = true; break; }
      const at = ++n, c = list[at - 1], { state, why } = await ask(c, lane);
      if (state === "cut") { out.late = true; break; }
      out[state === "skip" ? "skipped" : "tried"]++;
      if (state === "broken" && (!hit || at < hit.at)) hit = { at, bad: c, why };
    }
  }));
  if (!hit) return out;
  Object.assign(out, hit, { late: false });
  const end = Date.now() + left();
  const told = new Map([[JSON.stringify(hit.bad), hit]]); // nothing is asked twice
  let running;
  const rule = fc.asyncProperty(shaped(fc, [example]), async (c) => {
    const key = JSON.stringify(c), said = told.get(key) ?? await (running = ask(JSON.parse(key), lanes));
    told.set(key, said);
    if (said.state === "skip") fc.pre(false);
    if (said.why !== hit.why) return; // another mistake: that is not this one made smaller
    out.bad = JSON.parse(key); // fast-check goes on from the last one that failed
    throw new Error(hit.why);
  });
  const limit = (ms) => fc.interruptAfterTimeLimit ? { plugins: [fc.interruptAfterTimeLimit(ms)] } : { interruptAfterTimeLimit: ms }; // a setting before version 5
  // It halves its way down and can stop beside a smaller one (46 fails, 45 holds, 23 was never tried), so it starts again from there until nothing changes.
  for (let was; was !== (was = JSON.stringify(out.bad)) && Date.now() < end;) {
    await fc.assert(rule, { seed, numRuns: 1, examples: [[out.bad]], ...limit(end - Date.now()) }).catch(() => {}); // it throws because the case fails, as it has to
    await running;
  }
  out.unshrunk = Date.now() >= end;
  return out;
}

/** What a failure says, without what differs from case to case. Node and stack traces end in lines that are the same for every error. */
export function reason(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !/^Node\.js v|^\s+at |^\s*[\^~{}\][()]+\s*$/.test(l));
  return (lines.findLast((l) => /^\s*(?:Uncaught )?[\w.$]*(?:Error|Exception)\b|panicked at|^error\b/i.test(l)) ?? lines.at(-1) ?? "").trim().slice(0, 300);
}
const like = (text) => reason(text).replace(/\d+/g, "");

const cut = (s, n = 1500) => (s.length > n ? `${s.slice(0, n)}... (${s.length} characters)` : s);
const cases = (n) => `${n} case${n === 1 ? "" : "s"}`;

/** What the words after `kit try` ask for. */
export function parse(words) {
  const o = { seed: 1, cases: 500, for: 60 }, split = words.indexOf("--"), command = split < 0 ? [] : words.slice(split + 1), flags = words.slice(0, split < 0 ? words.length : split);
  for (let i = 0; i < flags.length; i += 2) {
    const name = flags[i].replace(/^--/, ""), value = flags[i + 1];
    if (name === "like" && value !== undefined) { o.like = value; continue; }
    if (!Object.hasOwn(o, name) || name === "like" || !(Number(value) > 0 || (name === "seed" && Number(value) === 0)) || (name !== "for" && !Number.isInteger(Number(value)))) throw new Error(`kit try doesn't know ${flags[i]} ${value ?? ""}`.trim());
    o[name] = Number(value);
  }
  if (o.like === undefined || !command.length) throw new Error("kit try --like '<one case as JSON, or a file with it>' -- <command that gets the file of a case as its last word>");
  try { o.like = JSON.parse(fs.existsSync(o.like) ? fs.readFileSync(o.like, "utf8") : o.like); } catch (e) { throw new Error(`--like is no JSON: ${e.message}. Where the shell eats quotes, put it in a file and name that.`); }
  return { ...o, command };
}

/**
 * Searches with a real command, `cmd`, in `dir`. Returns what to print and the exit code: 0 none found, 1 found, 2 unknown.
 * `quote` makes one word of a path. `keep`: the folder where the case found stays.
 */
export async function attempt({ cmd, dir, env, like: example, seed, cases: most, for: seconds, lanes, quote, keep }) {
  const fc = await engine(dir), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-try-")), unknown = (why) => ({ code: 2, text: `UNKNOWN: ${why}` });
  let slow = 60000, end = Infinity;
  const ask = async (c, lane = 0) => {
    const file = path.join(tmp, `case${lane}.json`), left = end - Date.now(), timeout = Math.max(1, Math.min(slow, left));
    fs.writeFileSync(file, JSON.stringify(c));
    const r = await sh(`${cmd} ${quote(file)}`, dir, { timeout, env });
    if ((r.late && left < slow) || r.code === -1) return { state: "cut", out: reason(r.out) }; // -1: it could not even start
    return r.ok ? { state: "holds" } : r.code === 77 ? { state: "skip" } : { state: "broken", why: like(r.out), out: reason(r.out) };
  };
  try {
    const t0 = Date.now(), first = await ask(example);
    if (first.state === "skip") return unknown("the example itself doesn't count (exit 77). Give one that does.");
    if (first.state !== "holds") return unknown(`it fails on the example already, so a failure would say nothing. ${first.out}`);
    slow = Math.max(10000, 20 * (Date.now() - t0)); // far over what the example took: it hangs
    end = Date.now() + seconds * 1000;
    const left = () => { end = Date.now() + seconds * 500; return seconds * 500; };
    const f = await search(fc, ask, example, { seed, cases: most, lanes, over: () => Date.now() >= end, left });
    const count = `${cases(f.tried)} tried, ${f.skipped} not counted (exit 77), seed ${seed}.`;
    const doubt = f.skipped > f.tried ? "\nMost cases didn't count, so this tested little: let the command mend a case instead of refusing it." : "";
    if (!f.at) {
      if (!f.tried) return unknown(`no case counted. ${count}`);
      return { code: 0, text: `None found in ${cases(f.tried)}. That is no proof. ${count}${f.late ? ` Time was up before ${most}: --for <seconds> gives more.` : ""}${f.few ? " This example has hardly any other variations: a richer one tests more." : ""}${doubt}` };
    }
    end = Infinity;
    const file = path.join(keep, `try${Date.now().toString(36)}${process.pid.toString(36)}.json`), json = JSON.stringify(f.bad);
    const last = await ask(f.bad); // alone: side by side, two could be in each other's way
    fs.mkdirSync(keep, { recursive: true });
    fs.writeFileSync(file, json);
    const again = `Again: ${cmd} ${quote(file)}\nThe same search: the same command with --seed ${seed} --cases ${most}`;
    if (last.state !== "broken") return unknown(`this case failed once and not when run again alone, so luck or a shared file or port plays in.\n${cut(json)}\n${again}\n${count}`);
    return { code: 1, text: `FOUND a case that breaks it${f.unshrunk ? " (time was up, so a smaller one may exist)" : ", made small"}:\n${cut(json)}\nIt says: ${last.out || "(nothing)"}\n${again}\n${count}${doubt}` };
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch {} }
}
