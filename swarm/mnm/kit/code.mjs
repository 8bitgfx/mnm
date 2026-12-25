// Reads source code without running it: finds functions, searches them, spots the ones that do the same job, and
// knows which tests reach a file. JavaScript, TypeScript, Python, Go, Rust and Lua/Luau. No parser to install.
import fs from "node:fs";
import path from "node:path";
import { git } from "../basics/shell.mjs";
import { isTest } from "../checks/gates.mjs";
import { rarity, stems } from "../basics/words.mjs";

const LANG = {
  js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", mts: "js", cts: "js", tsx: "js", py: "py", go: "go", rs: "rs", lua: "lua", luau: "lua",
};
export const langOf = (f) => LANG[f.split(".").pop().toLowerCase()];
const SKIP = /(^|\/)(node_modules|vendor|dist|build|out|\.next|coverage|__pycache__)\/|\.min\.|\.d\.ts$|\.generated\./;

// ---- finding functions

/** How a function starts, per language. The first group is its name. */
const HEADS = {
  js: [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)\s*(?:<[^(]*>)?\(/,
    /^\s*(?:export\s+)?(?:const|let|var)\s+([\w$]+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::\s*[^=]+)?=>|[\w$]+\s*=>|<[^(]*>\s*\()/,
    /^\s+(?:(?:public|private|protected|static|override|async|get|set)\s+)*\*?#?([\w$]+)\s*(?:<[^(]*>)?\([^;]*\)\s*(?::\s*[^{=;]+)?\{\s*(?:\/\/.*)?$/],
  py: [/^\s*(?:async\s+)?def\s+(\w+)\s*(?:\[[^\]]*\])?\(/],
  go: [/^func\s+(?:\([^)]*\)\s*)?(\w+)\s*(?:\[[^\]]*\])?\(/],
  rs: [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+|async\s+|unsafe\s+)*fn\s+(\w+)/],
  lua: [/^\s*(?:local\s+)?function\s+([\w.:]+)\s*\(/, /^\s*(?:local\s+)?([\w.]+)\s*=\s*function\s*\(/],
};
const TYPES = {
  js: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface|type|enum)\s+([\w$]+)/,
  py: /^class\s+(\w+)/, go: /^type\s+(\w+)/, rs: /^\s*(?:pub\s+)?(?:struct|enum|trait)\s+(\w+)/, lua: /$^/,
};
const NOT_NAMES = new Set("if for while switch catch return function else do with elseif match loop super constructor".split(" "));

/** Strings and comments, per language. Go reads like JavaScript here. */
const QUOTED = {
  py: /"""[\s\S]*?"""|'''[\s\S]*?'''|#[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
  lua: /--\[\[[\s\S]*?\]\]|--[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g,
  rs: /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"/g, // 'a is a lifetime in Rust, not a string
  js: /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g,
};
const isComment = { py: (s) => s[0] === "#" || /^("""|''')/.test(s), lua: (s) => s.startsWith("--") };
/** Strings and comments blanked, same length, so braces and words can be counted safely. */
function blank(text, lang) {
  const hide = (s) => s.replace(/[^\n]/g, " ");
  const str = (s) => s[0] + hide(s.slice(1, -1)) + s.at(-1);
  const comment = isComment[lang] ?? ((s) => s[0] === "/");
  return text.replace(QUOTED[lang] ?? QUOTED.js, (s) => (comment(s) ? hide(s) : str(s)));
}

/** Last line of the body that starts at line `i`. */
function endOf(lines, i, lang) {
  const indent = (l) => l.length - l.trimStart().length;
  if (lang === "py" || lang === "lua") {
    const at = indent(lines[i]);
    let end = i;
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      if (indent(lines[j]) <= at && !/^\s*[)\]]/.test(lines[j])) return lang === "lua" && /^\s*end\b/.test(lines[j]) ? j : end;
      end = j;
    }
    return end;
  }
  let round = 0, curly = 0, seen = false;
  for (let j = i; j < Math.min(lines.length, i + 800); j++) {
    for (const c of lines[j]) {
      if (c === "(" || c === "[") round++;
      else if (c === ")" || c === "]") round--;
      else if (c === "{") { curly++; if (round <= 0) seen = true; }
      else if (c === "}") curly--;
    }
    if (seen && curly <= 0 && round <= 0) return j;
    if (!seen && round <= 0 && curly <= 0 && /[;,]\s*$/.test(lines[j])) return j; // an arrow without braces
    if (!seen && round <= 0 && curly <= 0 && j > i && !lines[j].trim()) return j - 1;
  }
  return i;
}

/** The comment above line `i`, and in Python the first line of the docstring below it. */
function docOf(raw, i, lang) {
  let d = i - 1;
  while (d >= 0 && /^\s*(\/\/|\/?\*|#|--|@)/.test(raw[d])) d--;
  const below = lang === "py" ? ` ${/^\s*("""|''')(.*)/.exec(raw[i + 1] ?? "")?.[2] ?? ""}` : "";
  return (raw.slice(d + 1, i).join(" ") + below).replace(/[/*#\s"'-]+/g, " ").trim().slice(0, 300);
}

/** Every function and type in one file: { file, line, end, name, sig, kind, doc, body }. */
export function symbols(file, text) {
  const lang = langOf(file);
  if (!lang || text.length > 600000) return [];
  const raw = text.split("\n"), lines = blank(text, lang).split("\n"), out = [];
  for (let i = 0; i < lines.length; i++) {
    // An arrow function may list its parameters over several lines.
    const open = lang === "js" && /=\s*(?:async\s*)?(?:<[^>]*>)?\([^)]*$/.test(lines[i]);
    const head = open ? lines.slice(i, i + 25).join(" ") : lines[i];
    const name = HEADS[lang].map((re) => re.exec(head)?.[1]).find(Boolean), type = name ? null : TYPES[lang].exec(lines[i])?.[1];
    if ((!name && !type) || NOT_NAMES.has(name)) continue;
    const end = name ? endOf(lines, i, lang) : i;
    out.push({
      file, line: i + 1, end: end + 1, name: name ?? type, kind: name ? "function" : "type",
      sig: raw[i].trim().replace(/\s*\{\s*$/, "").slice(0, 160), doc: docOf(raw, i, lang), body: lines.slice(i, end + 1).join("\n"),
    });
  }
  return out;
}

/** The project's own files that `fits`: nothing built, downloaded or ignored. */
export const listed = async (dir, fits) => (await git(dir, "ls-files", "-co", "--exclude-standard")).split("\n").filter((f) => fits(f) && !SKIP.test(f));
export const codeFiles = async (dir) => (await listed(dir, langOf)).length;
export async function sources(dir) {
  return (await listed(dir, langOf)).slice(0, 6000).flatMap((f) => {
    try { return [[f, fs.readFileSync(path.join(dir, f), "utf8")]]; } catch { return []; } // listed by git, but deleted
  });
}
export const index = async (dir) => (await sources(dir)).flatMap(([f, t]) => symbols(f, t));

// ---- search

const DULL = new Set(("the and for with that this from into write make add use new function return file src test should must when then each have " +
  "not are will can its it an of to in is as or on by be at if so").split(" ").flatMap(stems));

/** Functions and types that fit the words, best first. Names count most, then comments and signatures, then the body. */
export function search(all, text, n = 8) {
  const want = [...new Set(stems(text))].filter((w) => !DULL.has(w));
  if (!want.length || !all.length) return [];
  const bags = all.map((s) => {
    const bag = new Map(), add = (t, w) => { for (const x of stems(t)) bag.set(x, (bag.get(x) ?? 0) + w); };
    add(s.name, 5); add(`${s.doc} ${s.sig}`, 2); add(path.basename(s.file), 2); add(s.body.slice(0, 3000), 0.4);
    return bag;
  });
  const worth = rarity(want, bags);
  const score = (bag) => want.reduce((sum, w) => {
    const n = bag.get(w) ?? 0;
    return sum + (n ? worth.get(w) * (n * 2.2) / (n + 1.2) : 0);
  }, 0);
  return all.map((s, i) => ({ ...s, score: score(bags[i]) * (isTest(s.file) ? 0.4 : 1) }))
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, n)
    .map((x) => ({ ...x, named: fits(x, want) }));
}
/** Is this one about the same thing? One shared word in a comment is chance, and names like __init__ say nothing. */
function fits({ name, doc }, want) {
  const own = stems(name), both = own.filter((w) => want.includes(w)).length;
  return !EXPECTED.has(name) && both > 0 && (both > 1 || both === own.length || stems(doc).some((w) => want.includes(w) && !own.includes(w)));
}
export const line = (s) => `${s.file}:${s.line} ${s.sig}`;

// ---- the same job done twice

const WORD = /[A-Za-z_$][\w$]*|\d[\w.]*|"|'|`|=>|===?|!==?|<=|>=|&&|\|\||[-+*/%<>=!?:[\](){}.,;]/g;
const KEEP = new Set(("if else elif elseif for while return throw raise try catch except finally await async yield new in of not and or " +
  "switch case break continue null none nil true false typeof instanceof len range print lambda match").split(" "));
/** Names every program has its own of. */
const EXPECTED = new Set("main setup teardown init __init__ render toString setUp tearDown".split(" "));

/** A function as its shape (names the writer made up are all alike) and what it calls. */
function shape(s) {
  const t = s.body.slice(s.body.indexOf("(")).match(WORD) ?? [], seq = [], calls = new Set();
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    if (/^[A-Za-z_$]/.test(w)) {
      const low = w.toLowerCase(), used = t[i + 1] === "(" || t[i - 1] === ".";
      if (KEEP.has(low)) seq.push(low);
      else if (used) { seq.push(low); calls.add(low.replace(/_/g, "")); }
      else if (seq.at(-1) !== "v") seq.push("v");
    } else if (/^\d/.test(w)) seq.push("0");
    else if (!";,".includes(w)) seq.push(w === "'" || w === "`" ? '"' : w);
  }
  const grams = new Set();
  for (let i = 0; i + 3 < seq.length; i++) grams.add(seq.slice(i, i + 4).join(" "));
  return { size: seq.length, grams, calls, words: new Set(stems(s.name)) };
}
const overlap = (a, b, weigh = () => 1) => {
  let both = 0, any = 0;
  for (const x of a) { const w = weigh(x); any += w; if (b.has(x)) both += w; }
  for (const x of b) if (!a.has(x)) any += weigh(x);
  return any ? both / any : 0;
};

const within = (a, b) => a.file === b.file && b.line <= a.line && b.end >= a.end;

/**
 * Pairs that look like one job written twice. `fresh(symbol)` limits one side, so only new work is reported.
 * Shape catches copies with other names; shared rare calls plus a like name catch rewrites. A hint, not a verdict.
 */
export function twins(all, { fresh = () => true, n = 8, least = 0.5 } = {}) {
  const f = all.filter((s) => s.kind === "function" && !isTest(s.file)).map((s) => ({ s, ...shape(s) }))
    .filter((x) => x.size >= 18 && x.size < 4000 && !EXPECTED.has(x.s.name));
  const df = new Map();
  for (const x of f) for (const c of x.calls) df.set(c, (df.get(c) ?? 0) + 1);
  const rare = (c) => Math.log(1 + f.length / (df.get(c) ?? 1));
  const out = [];
  for (let i = 0; i < f.length; i++) {
    if (!fresh(f[i].s)) continue;
    for (let j = 0; j < f.length; j++) {
      const a = f[i], b = f[j];
      if (i === j || (fresh(b.s) && j < i)) continue; // itself, or a pair already seen from the other side
      if (langOf(a.s.file) !== langOf(b.s.file) || a.size > b.size * 3 || b.size > a.size * 3) continue;
      if (within(a.s, b.s) || within(b.s, a.s)) continue;
      const form = overlap(a.grams, b.grams), calls = overlap(a.calls, b.calls, rare), name = overlap(a.words, b.words);
      const few = Math.min(a.calls.size, b.calls.size) < 2;
      const score = Math.max(form, few ? 0.75 * form + 0.35 * name : 0.4 * form + 0.35 * calls + 0.35 * name);
      if (score >= least) out.push({ a: a.s, b: b.s, score: Math.min(1, score) });
    }
  }
  return out.sort((x, y) => y.score - x.score).slice(0, n);
}

/** Line ranges a diff (-U0) adds, per file. */
export function added(diff) {
  const out = new Map();
  let file = "";
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) file = l.slice(6);
    const m = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (m && Number(m[2] ?? 1)) out.set(file, [...(out.get(file) ?? []), [Number(m[1]), Number(m[1]) + Number(m[2] ?? 1) - 1]]);
  }
  return out;
}

/** New or changed functions since `base` that look like something the project already has. */
export async function doubles(dir, base, n) {
  const now = added(await git(dir, "diff", "-U0", base));
  if (![...now.keys()].some(langOf)) return [];
  // New means its first line is new: editing an old function doesn't make it a double.
  const fresh = (s) => (now.get(s.file) ?? []).some(([from, to]) => s.line >= from && s.line <= to);
  return twins(await index(dir), { fresh, n });
}

// ---- which tests reach a change

const IMPORTS = {
  js: /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["'`]([^"'`\n?$]+)(?:\?[^"'`\n]*)?["'`]/g, // also import("./a.js?fresh")
  py: /^\s*(?:from\s+([.\w]+)\s+import\s+([^\n#]+)|import\s+([^\n#]+))/gm,
};

/** Every file a JavaScript or TypeScript import may mean. The extension can be missing, or name the built file. */
function jsTargets(here, text) {
  return [...text.matchAll(IMPORTS.js)].filter(([, to]) => to.startsWith(".")).flatMap(([, to]) => {
    const at = path.posix.join(here, to), bare = at.replace(/\.[cm]?jsx?$/, "");
    return [at, ...["ts", "tsx", "js", "jsx", "mjs", "mts"].flatMap((e) => [`${bare}.${e}`, `${at}.${e}`, `${at}/index.${e}`])];
  });
}

/** The same for Python, where "from a import b" can mean a/b.py or something inside a.py. */
function pyTargets(here, text) {
  const first = (s) => s.trim().split(/\s+/)[0];
  return [...text.matchAll(IMPORTS.py)].flatMap(([, from, names, plain]) => {
    const up = /^\.+/.exec(from ?? "")?.[0].length ?? 0;
    const bases = up ? [path.posix.join(here, ...Array(up - 1).fill(".."))] : ["", "src", here];
    const mods = plain ? plain.split(",").map(first)
      : [from.slice(up), ...names.replace(/[()]/g, "").split(",").map((x) => [from.slice(up), first(x)].filter(Boolean).join("."))];
    return mods.map((m) => m.replace(/\./g, "/")).flatMap((m) => bases.flatMap((b) => [`${m}.py`, `${m}/__init__.py`].map((x) => path.posix.join(b, x))));
  });
}

/** Test files that import a changed file, directly or through others, nearest first. Only for JavaScript, TypeScript and Python. */
export async function reach(dir, changed) {
  const files = new Map(await sources(dir)), users = new Map();
  const use = (from, to) => { if (files.has(to) && to !== from) users.set(to, [...(users.get(to) ?? []), from]); };
  for (const [f, text] of files) {
    const targets = { js: jsTargets, py: pyTargets }[langOf(f)];
    for (const to of targets?.(path.posix.dirname(f), text) ?? []) use(f, to);
  }
  // pytest hands a conftest.py to every test beside or below it, without an import.
  for (const f of files.keys()) {
    if (!/(^|\/)conftest\.py$/.test(f)) continue;
    const folder = f.slice(0, -"conftest.py".length);
    for (const t of files.keys()) if (isTest(t) && t.startsWith(folder)) use(t, f);
  }
  const seen = new Set(changed), queue = [...changed];
  for (const f of queue) for (const u of users.get(f) ?? []) if (!seen.has(u)) { seen.add(u); queue.push(u); }
  return queue.filter((f) => isTest(f) && files.has(f));
}
