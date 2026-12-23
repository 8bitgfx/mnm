// How many workers one check's test runner may start, set through its environment or command line and never in the project's files.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseJson, readText } from "../basics/files.mjs";
import { coresNow, mood } from "../computer/presence.mjs";
import { sharing } from "../computer/slots.mjs";

const GB = 1024 ** 3;
/** Memory that tests leave alone, by the size of the computer: 1 GB of 8, 2.5 of 32, never more than 4. */
export const spare = (total = os.totalmem()) => Math.min(4 * GB, Math.max(GB, total * 0.08));

/**
 * Workers for one check: the checks at work now share the cores, so one that is alone gets them all: every core while the user is away, fewer while they are here (presence.mjs). They run below normal priority, which
 * keeps the computer usable. Each worker needs memory too, half a gigabyte beyond what stays free (`spare`). MNM_RUNNER_WORKERS overrides it.
 */
export function runnerWorkers({ cores = os.availableParallelism(), slots = sharing(), free = os.freemem(), env = process.env, now = mood() } = {}) {
  const own = Number(env.MNM_RUNNER_WORKERS);
  if (Number.isFinite(own) && own >= 1) return Math.floor(own);
  const byCpu = Math.floor(coresNow(cores, now) / Math.max(1, slots)), byMemory = Math.max(2, Math.floor((free - spare()) / (GB / 2)));
  return Math.max(1, Math.min(byCpu, byMemory));
}

const whole = (n) => Math.max(1, Math.floor(n));
const KEYS = [
  "VITEST_MAX_WORKERS",
  "PYTEST_XDIST_AUTO_NUM_WORKERS",
  "JEST_WORKERS",
  "PLAYWRIGHT_WORKERS",
  "MNM_TEST_JOBS",
  "CARGO_BUILD_JOBS",
  "RUST_TEST_THREADS",
  "GOMAXPROCS",
];

/** The variables that cap a runner, without those the user has set already. */
export const runnerEnv = (workers = runnerWorkers(), baseEnv = process.env) =>
  Object.fromEntries(KEYS.filter((k) => !baseEnv[k]).map((k) => [k, String(whole(workers))]));

/** More than one command, or one inside another: a flag at the end could reach the wrong one. */
const CHAINED = /[;|&\n`]|\$\(/;

/** Node options that consume the following token as a value when written without `=`. */
const NODE_ARG_FLAGS = new Set([
  "-r", "--require", "--import", "-C", "--conditions", "--loader", "--experimental-loader",
  "--env-file", "--env-file-if-exists", "--input-type", "--config-file", "--experimental-config-file",
  "--experimental-default-config-file", "--test-name-pattern", "--test-skip-pattern", "--test-reporter",
  "--test-reporter-destination", "--test-shard", "--test-timeout", "--test-isolation",
  "--experimental-test-isolation", "--test-global-setup", "--test-rerun-failures", "--test-random-seed",
  "--test-coverage-branches", "--test-coverage-functions", "--test-coverage-lines",
  "--test-coverage-include", "--test-coverage-exclude", "--experimental-test-tag-filter",
  "--test-concurrency", "--diagnostic-dir", "--redirect-warnings", "--title", "--cpu-prof-dir",
  "--cpu-prof-interval", "--cpu-prof-name", "--heap-prof-dir", "--heap-prof-interval", "--heap-prof-name",
  "--report-dir", "--report-directory", "--report-filename", "--report-signal", "--watch-path",
  "--watch-kill-signal", "--allow-fs-read", "--allow-fs-write", "--disable-proto", "--disable-warning",
  "--dns-result-order", "--icu-data-dir", "--openssl-config", "--snapshot-blob", "--build-sea",
  "--build-snapshot-config", "--experimental-sea-config", "--experimental-package-map",
  "--heapsnapshot-near-heap-limit", "--heapsnapshot-signal", "--max-http-header-size",
  "--max-old-space-size", "--max-old-space-size-percentage", "--network-family-autoselection-attempt-timeout",
  "--process-timeout", "--secure-heap", "--secure-heap-min", "--tls-cipher-list", "--tls-keylog",
  "--trace-event-categories", "--trace-event-file-pattern", "--trace-require-module",
  "--unhandled-rejections", "--use-largepages", "--v8-pool-size", "--vfs-load", "--run", "--inspect-publish-uid",
  "--bench-isolation", "--bench-name-pattern", "--bench-reporter", "--bench-reporter-destination",
  "--bench-samples", "--bench-warmup",
]);

/** Splits a single shell command into `{ val, start, end }` tokens, returning `null` on unclosed quotes. */
function tokenize(cmd) {
  const out = [];
  for (let i = 0; i < cmd.length;) {
    while (i < cmd.length && /\s/.test(cmd[i])) i++;
    if (i >= cmd.length) break;
    const start = i;
    let val = "", q = "";
    while (i < cmd.length && (q || !/\s/.test(cmd[i]))) {
      const c = cmd[i];
      if (q) {
        if (c === "\\" && q === '"' && i + 1 < cmd.length && (cmd[i + 1] === '"' || cmd[i + 1] === "\\")) { val += cmd[i + 1]; i += 2; }
        else if (c === q) { q = ""; i++; }
        else { val += c; i++; }
      } else if (c === '"' || c === "'") { q = c; i++; }
      else { val += c; i++; }
    }
    if (q) return null;
    out.push({ val, start, end: i });
  }
  return out;
}

/** Finds Node's `--test` flag before any positional script, `--`, or `-e`/`-p` eval flag. */
function analyzeNode(cmd) {
  const tokens = tokenize(cmd);
  if (!tokens || tokens.length < 2 || !/^(?:.*[/\\])?node(?:\.exe)?$/i.test(tokens[0].val)) return null;
  let testEnd = -1, hasConcurrency = false, hasPositional = false;
  for (let i = 1; i < tokens.length; i++) {
    const v = tokens[i].val;
    if (v === "--" || v === "-" || !v.startsWith("-")) { hasPositional = true; break; }
    if (/^(?:--(?:eval|print)(?:=|$)|-[^-]*[ep])/.test(v)) return null;
    if (v === "--test") testEnd = tokens[i].end;
    if (v === "--test-concurrency" || v.startsWith("--test-concurrency=")) hasConcurrency = true;
    if (!v.includes("=") && NODE_ARG_FLAGS.has(v)) i++;
  }
  return testEnd >= 0 ? { testEnd, hasConcurrency, hasPositional } : null;
}

/** These read their cap only from the command line. `has` is a cap that is there already, or a bare `--`, after which a flag counts as a file. */
const RUNNERS = [
  { key: "jest", is: /^\s*(?:(?:npx|pnpm\s+exec|yarn|bunx)\s+)?jest(?=\s|$)/, has: /(?:^|\s)(?:--max-?workers(?=[=\s]|$)|--run-?in-?band(?=[=\s]|$)|-w(?=[=\s\d]|$)|-i(?=\s|$)|--(?=\s|$))/i, flag: "--maxWorkers" },
  { key: "playwright", is: /^\s*(?:(?:npx|pnpm\s+exec|yarn|bunx)\s+)?playwright\s+test(?=\s|$)/, has: /(?:^|\s)(?:--workers(?=[=\s]|$)|-j(?=[=\s\d]|$)|--(?=\s|$))/, flag: "--workers" },
];
const runnerFor = (cmd) => RUNNERS.find((r) => r.is.test(cmd) && !r.has.test(cmd));

const CONFIG_EXTS = ["ts", "js", "mjs", "cjs", "mts", "cts"];

function stripComments(src) {
  let out = "", q = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (q) {
      out += c;
      if (c === "\\") { out += n ?? ""; i++; }
      else if (c === q) q = "";
    } else if (c === "'" || c === '"' || c === "`") { q = c; out += c; }
    else if (c === "/" && n === "/" && src[i - 1] !== "\\") { while (i < src.length && src[i] !== "\n") i++; out += "\n"; }
    else if (c === "/" && n === "*") { i += 2; while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++; i++; out += " "; }
    else out += c;
  }
  return out;
}

/** Extracts raw JS/TS property value expressions for `key` outside strings (or shorthand `{ key }`). */
function propExprs(clean, key) {
  const out = [];
  let q = "";
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = ""; continue; }
    let matchedLen = 0;
    if ((c === "'" || c === '"') && clean.startsWith(key, i + 1) && clean[i + 1 + key.length] === c) {
      matchedLen = key.length + 2;
    } else if (c === "'" || c === '"' || c === "`") { q = c; continue; }
    else if (clean.startsWith(key, i) && (!clean[i - 1] || !/[\w$.]/.test(clean[i - 1]))) {
      matchedLen = key.length;
    }
    if (!matchedLen) continue;
    let j = i + matchedLen;
    while (j < clean.length && /\s/.test(clean[j])) j++;
    if (clean[j] === ":" && clean[j + 1] !== ":") {
      j++;
      const start = j;
      let d = 0, sq = "";
      for (; j < clean.length; j++) {
        const ch = clean[j];
        if (sq) { if (ch === "\\") j++; else if (ch === sq) sq = ""; }
        else if (ch === "'" || ch === '"' || ch === "`") sq = ch;
        else if (ch === "(" || ch === "[" || ch === "{") d++;
        else if (ch === ")" || ch === "]" || ch === "}") { if (d === 0) break; d--; }
        else if (d === 0 && (ch === "," || ch === ";")) break;
      }
      const expr = clean.slice(start, j).trim();
      if (expr && !/^(?:number|string|boolean|any|unknown|never|void)(?:\s*\|\s*(?:undefined|null|string|number|boolean))*$/.test(expr)) {
        out.push(expr);
      }
      i = j;
    } else if (matchedLen === key.length && (clean[j] === "," || clean[j] === "}")) {
      out.push(key);
    }
  }
  return out;
}

const FAIL = { ok: false, value: undefined };

/** Evaluates simple pure JS config expressions (literals, process.env, os.cpus, Math, ternary, logic) without running project code. */
function evalJs(src, vars, env, cores) {
  const tokens = [];
  for (let i = 0; i < src.length;) {
    if (/\s/.test(src[i])) { i++; continue; }
    const two = src.slice(i, i + 3);
    if (two === "===" || two === "!==") { tokens.push(two); i += 3; continue; }
    const op2 = src.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||", "??"].includes(op2)) { tokens.push(op2); i += 2; continue; }
    if ("()[].,?:!+-*/<>".includes(src[i])) { tokens.push(src[i]); i++; continue; }
    if (src[i] === "'" || src[i] === '"' || src[i] === "`") {
      const q = src[i++];
      let s = "";
      while (i < src.length && src[i] !== q) {
        if (src[i] === "\\" && i + 1 < src.length) { s += src[i + 1]; i += 2; }
        else { if (q === "`" && src[i] === "$" && src[i + 1] === "{") return FAIL; s += src[i++]; }
      }
      if (src[i] !== q) return FAIL;
      i++;
      tokens.push({ str: s });
      continue;
    }
    const num = /^\d+(?:\.\d+)?/.exec(src.slice(i));
    if (num && !/[\w$]/.test(src[i + num[0].length] ?? "")) { tokens.push({ num: Number(num[0]) }); i += num[0].length; continue; }
    const id = /^[A-Za-z_$][\w$]*/.exec(src.slice(i));
    if (id) { tokens.push({ id: id[0] }); i += id[0].length; continue; }
    return FAIL;
  }
  let pos = 0;
  const peek = () => tokens[pos], eat = (v) => (tokens[pos] === v ? (pos++, true) : false);
  const ternary = () => {
    const c = nullish();
    if (!eat("?")) return c;
    const t = ternary();
    if (!eat(":")) throw FAIL;
    const f = ternary();
    return c ? t : f;
  };
  const bin = (next, ops) => {
    let left = next();
    while (ops.includes(peek())) {
      const op = tokens[pos++];
      if (op === "&&") { const r = next(); left = left && r; }
      else if (op === "||") { const r = next(); left = left || r; }
      else if (op === "??") { const r = next(); left = left ?? r; }
      else {
        const r = next();
        if (op === "===") left = left === r;
        else if (op === "!==") left = left !== r;
        else if (op === "==") left = left === r || (left == null && r == null);
        else if (op === "!=") left = !(left === r || (left == null && r == null));
        else if (op === "<") left = left < r;
        else if (op === "<=") left = left <= r;
        else if (op === ">") left = left > r;
        else if (op === ">=") left = left >= r;
        else if (op === "+") left = left + r;
        else if (op === "-") left = left - r;
        else if (op === "*") left = left * r;
        else if (op === "/") left = left / r;
      }
    }
    return left;
  };
  const nullish = () => bin(orExpr, ["??"]);
  const orExpr = () => bin(andExpr, ["||"]);
  const andExpr = () => bin(eqExpr, ["&&"]);
  const eqExpr = () => bin(relExpr, ["===", "!==", "==", "!="]);
  const relExpr = () => bin(addExpr, ["<", "<=", ">", ">="]);
  const addExpr = () => bin(mulExpr, ["+", "-"]);
  const mulExpr = () => bin(unary, ["*", "/"]);
  const unary = () => (eat("!") ? !unary() : eat("-") ? -unary() : eat("+") ? +unary() : primary());
  const args = () => {
    const out = [];
    if (!eat(")")) { do out.push(ternary()); while (eat(",")); if (!eat(")")) throw FAIL; }
    return out;
  };
  const primary = () => {
    const t = tokens[pos++];
    if (!t) throw FAIL;
    if (t === "(") { const v = ternary(); if (!eat(")")) throw FAIL; return v; }
    if (typeof t === "object" && "num" in t) return t.num;
    if (typeof t === "object" && "str" in t) return t.str;
    const id = t.id;
    if (!id) throw FAIL;
    if (id === "true") return true;
    if (id === "false") return false;
    if (id === "undefined") return undefined;
    if (id === "null") return null;
    if (id === "process" && eat(".") && peek()?.id === "env" && pos++) {
      if (eat(".") && peek()?.id) return env[tokens[pos++].id];
      if (eat("[")) { const k = ternary(); if (!eat("]")) throw FAIL; return env[String(k)]; }
      throw FAIL;
    }
    if (id === "os" && eat(".") && peek()?.id) {
      const m = tokens[pos++].id;
      if (m === "cpus" && eat("(") && eat(")") && eat(".") && peek()?.id === "length" && pos++) return cores;
      if (m === "availableParallelism" && eat("(") && eat(")")) return cores;
      throw FAIL;
    }
    if (id === "Math" && eat(".") && peek()?.id) {
      const fn = tokens[pos++].id;
      if (["min", "max", "floor", "ceil", "round"].includes(fn) && eat("(")) return Math[fn](...args());
      throw FAIL;
    }
    if (["Number", "Boolean", "String", "parseInt"].includes(id) && eat("(")) {
      const a = args();
      return id === "Number" ? Number(a[0]) : id === "Boolean" ? Boolean(a[0]) : id === "String" ? String(a[0]) : parseInt(a[0], a[1]);
    }
    if (vars.has(id) && !eat("(") && !eat(".")) return vars.get(id);
    throw FAIL;
  };
  try {
    const value = ternary();
    return pos === tokens.length ? { ok: true, value } : FAIL;
  } catch {
    return FAIL;
  }
}

function parseVars(clean, env, cores) {
  const vars = new Map();
  for (const m of clean.matchAll(/(?:^|[;\n])\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g)) {
    let j = m.index + m[0].length, d = 0, sq = "";
    for (; j < clean.length; j++) {
      const ch = clean[j];
      if (sq) { if (ch === "\\") j++; else if (ch === sq) sq = ""; }
      else if (ch === "'" || ch === '"' || ch === "`") sq = ch;
      else if (ch === "(" || ch === "[" || ch === "{") d++;
      else if (ch === ")" || ch === "]" || ch === "}") { if (d === 0) break; d--; }
      else if (d === 0 && ch === ";") break;
      else if (d === 0 && ch === "\n" && !/^\s*(?:[?:.]|&&|\|\||\?\?)/.test(clean.slice(j + 1))) break;
    }
    const r = evalJs(clean.slice(m.index + m[0].length, j).trim(), vars, env, cores);
    if (r.ok) vars.set(m[1], r.value);
  }
  return vars;
}

function asWorkers(val, cores) {
  if (val === undefined || val === null || val === false) return null;
  if (typeof val === "number" && Number.isFinite(val) && val >= 1) return Math.floor(val);
  if (typeof val === "string") {
    const s = val.trim();
    if (/^\d+(?:\.\d+)?%$/.test(s)) return Math.max(1, Math.floor((cores * parseFloat(s)) / 100));
    if (/^\d+(?:\.\d+)?$/.test(s) && Number(s) >= 1) return Math.floor(Number(s));
  }
  return null;
}

const minCap = (a, b) => (a === null ? b : b === null ? a : Math.min(a, b));

function readPropLimit(clean, vars, key, env, cores, asBoolLimit) {
  let limit = null;
  for (const expr of propExprs(clean, key)) {
    const r = evalJs(expr, vars, env, cores);
    if (!r.ok) { limit = minCap(limit, 1); continue; }
    if (asBoolLimit) { if (r.value === asBoolLimit.val) limit = minCap(limit, 1); }
    else limit = minCap(limit, asWorkers(r.value, cores));
  }
  return limit;
}

function configArg(cmd) {
  const tokens = tokenize(cmd) ?? [];
  for (let i = 1; i < tokens.length; i++) {
    const v = tokens[i].val;
    if (v === "--") break;
    if ((v === "-c" || v === "--config") && tokens[i + 1]) return tokens[i + 1].val;
    if (v.startsWith("--config=")) return v.slice(9);
    if (v.startsWith("-c=")) return v.slice(3);
  }
  return "";
}

function firstConfig(dir, names, extra) {
  const candidates = [];
  if (extra) {
    const p = path.resolve(dir, extra);
    try {
      const st = fs.statSync(p);
      if (st.isFile()) candidates.push(p);
      else if (st.isDirectory()) for (const n of names) candidates.push(path.join(p, n));
    } catch {}
  }
  for (const n of names) candidates.push(path.join(dir, n));
  return candidates.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) ?? "";
}

/** Reads any lower worker limits configured by the project itself so MnM never raises parallelism above them. */
function configLimits(dir, pkg, extraCfg, runnerKey, baseEnv, cores) {
  const out = { playwright: null, jest: null, vitest: { workers: null, threads: null, forks: null, hasConfig: false } };
  if (!dir) return out;
  // sh() always sets CI="1" unless caller explicitly overrides CI in env.
  const env = { ...baseEnv, ...("CI" in baseEnv ? {} : { CI: "1" }) };
  const readClean = (p) => {
    const raw = p ? readText(p) : "";
    if (!raw) return null;
    const clean = stripComments(raw);
    return { clean, vars: parseVars(clean, env, cores) };
  };

  const pwFile = firstConfig(dir, CONFIG_EXTS.map((e) => `playwright.config.${e}`), runnerKey === "playwright" ? extraCfg : "");
  const pw = readClean(pwFile);
  if (pw) out.playwright = readPropLimit(pw.clean, pw.vars, "workers", env, cores);

  const jestJson = pkg?.jest && typeof pkg.jest === "object" ? pkg.jest : parseJson(readText(path.join(dir, "jest.config.json")));
  if (jestJson && typeof jestJson === "object") {
    if (jestJson.runInBand === true) out.jest = 1;
    else out.jest = asWorkers(jestJson.maxWorkers, cores);
  }
  const jestFile = firstConfig(dir, CONFIG_EXTS.map((e) => `jest.config.${e}`), runnerKey === "jest" ? extraCfg : "");
  const jest = readClean(jestFile);
  if (jest) {
    out.jest = minCap(out.jest, readPropLimit(jest.clean, jest.vars, "runInBand", env, cores, { val: true }));
    out.jest = minCap(out.jest, readPropLimit(jest.clean, jest.vars, "maxWorkers", env, cores));
  }

  const vitestFiles = [
    ...CONFIG_EXTS.map((e) => `vitest.config.${e}`),
    ...CONFIG_EXTS.map((e) => `vite.config.${e}`),
  ];
  const vitestFile = firstConfig(dir, vitestFiles, runnerKey === "vitest" ? extraCfg : "");
  const vitest = readClean(vitestFile);
  if (vitest && (!/vite\.config\./i.test(vitestFile) || /\b(?:test|fileParallelism|maxWorkers|maxThreads|maxForks|singleThread|singleFork)\s*:/.test(vitest.clean))) {
    const { clean, vars } = vitest;
    const serial = readPropLimit(clean, vars, "fileParallelism", env, cores, { val: false });
    const w = minCap(serial, readPropLimit(clean, vars, "maxWorkers", env, cores));
    const t = minCap(w, minCap(readPropLimit(clean, vars, "singleThread", env, cores, { val: true }), readPropLimit(clean, vars, "maxThreads", env, cores)));
    const f = minCap(w, minCap(readPropLimit(clean, vars, "singleFork", env, cores, { val: true }), readPropLimit(clean, vars, "maxForks", env, cores)));
    const pools = propExprs(clean, "pool").map((e) => evalJs(e, vars, env, cores)).filter((r) => r.ok).map((r) => r.value);
    const pool = pools.at(-1);
    const wWithPool = minCap(w, pool === "forks" ? f : pool === "threads" ? t : null);
    out.vitest = { workers: wWithPool, threads: t, forks: f, hasConfig: true };
  }
  return out;
}

const isVitest = (cmd) => /^\s*(?:(?:npx|pnpm\s+exec|yarn|bunx)\s+)?vitest(?=\s|$)/.test(cmd);
const OTHER_RUNNER = /^\s*(?:(?:npx|pnpm\s+exec|yarn|bunx)\s+)?(?:node(?:\.exe)?|jest|playwright|pytest|python(?:\d+(?:\.\d+)?)?|cargo|go)\b/i;

function usesVitest(cmd, pkg, hasConfig) {
  if (!cmd.trim()) return false;
  if (/\bvitest\b/i.test(cmd)) return true;
  const tm = /^\s*(?:npm|pnpm|yarn|bun)\s+(?:(test|t|tst)(?:\s|$)|run\s+([\w:.-]+))/.exec(cmd);
  if (tm) {
    const name = tm[2] ?? "test";
    const raw = pkg?.scripts && Object.hasOwn(pkg.scripts, name) ? pkg.scripts[name] : "";
    if (typeof raw === "string") {
      if (/\bvitest\b/i.test(raw)) return true;
      if (OTHER_RUNNER.test(raw)) return false;
    }
  }
  const hasDep = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((k) => {
    const d = pkg?.[k];
    return d && typeof d === "object" && Object.hasOwn(d, "vitest");
  });
  return (hasConfig || hasDep) && !OTHER_RUNNER.test(cmd);
}

/** Vitest 1-3 ignore VITEST_MAX_WORKERS and crash if MAX is set below default/config MIN without VITEST_MIN_*. */
function applyVitestPoolEnv(outEnv, baseEnv, limits, n) {
  for (const [cap, maxKey, minKey] of [
    [limits.vitest.threads, "VITEST_MAX_THREADS", "VITEST_MIN_THREADS"],
    [limits.vitest.forks, "VITEST_MAX_FORKS", "VITEST_MIN_FORKS"],
  ]) {
    if ((cap !== null && cap <= n) || baseEnv[maxKey]) continue;
    const minVal = Number(baseEnv[minKey]);
    if (Number.isFinite(minVal) && minVal > n) continue;
    outEnv[maxKey] = String(n);
    if (!baseEnv[minKey]) outEnv[minKey] = "1";
  }
}

/** `cmd`, run in `dir`, with its test runner capped: run the `cmd` this returns with the `env` it returns. Only reads files in `dir`. */
export function capCommand(cmd, dir = "", { workers = runnerWorkers(), env = process.env, cores = os.availableParallelism() } = {}) {
  const n = whole(workers);
  const outEnv = runnerEnv(n, env);
  const pkg = dir ? parseJson(readText(path.join(dir, "package.json"))) : null;
  const { pm, script } = resolveScript(cmd, pkg);
  const testScript = !script && !CHAINED.test(cmd) && /^\s*(?:npm|pnpm|yarn|bun)\s+(?:test|t|tst)(?:\s|$)/.test(cmd) && typeof pkg?.scripts?.test === "string" && !CHAINED.test(pkg.scripts.test) ? pkg.scripts.test : "";
  const probe = script || testScript;
  const target = probe || (CHAINED.test(cmd) ? "" : cmd);
  const runnerKey = runnerFor(target)?.key ?? (isVitest(target) ? "vitest" : "");
  const extraCfg = configArg(cmd) || (probe ? configArg(probe) : "");
  const limits = configLimits(dir, pkg, extraCfg, runnerKey, env, cores);

  if (limits.playwright !== null && limits.playwright <= n) delete outEnv.PLAYWRIGHT_WORKERS;
  if (limits.jest !== null && limits.jest <= n) delete outEnv.JEST_WORKERS;
  if (limits.vitest.workers !== null && limits.vitest.workers <= n) delete outEnv.VITEST_MAX_WORKERS;
  if (usesVitest(cmd, pkg, limits.vitest.hasConfig)) applyVitestPoolEnv(outEnv, env, limits, n);

  return { cmd: rewrite(cmd, script, pm, limits, n), env: outEnv, workers: n };
}

function resolveScript(cmd, pkg) {
  if (CHAINED.test(cmd)) return { pm: "", name: "", script: "" };
  const m = /^\s*(npm|pnpm|yarn|bun)\s+run\s+([\w:.-]+)\s*$/.exec(cmd);
  if (!m) return { pm: "", name: "", script: "" };
  const [, pm, name] = m;
  const raw = pkg?.scripts && Object.hasOwn(pkg.scripts, name) ? pkg.scripts[name] : "";
  const script = typeof raw === "string" && !CHAINED.test(raw) ? raw : "";
  return { pm, name, script };
}

function rewrite(cmd, script, pm, limits, n) {
  if (CHAINED.test(cmd)) return cmd;
  const node = analyzeNode(cmd);
  if (node) return node.hasConcurrency ? cmd : `${cmd.slice(0, node.testEnd)} --test-concurrency=${n}${cmd.slice(node.testEnd)}`;
  const direct = runnerFor(cmd);
  if (direct) {
    if (limits[direct.key] !== null && limits[direct.key] <= n) return cmd;
    return `${cmd} ${direct.flag}=${n}`;
  }
  if (!script) return cmd;
  const sNode = analyzeNode(script);
  let flag = sNode && !sNode.hasPositional && !sNode.hasConcurrency ? "--test-concurrency" : "";
  if (!flag) {
    const sr = runnerFor(script);
    if (sr && (limits[sr.key] === null || limits[sr.key] > n)) flag = sr.flag;
  }
  // pnpm, since version 7, and yarn hand a "--" on to the script, where the flag after it counts as a file.
  return flag ? `${cmd}${pm === "npm" || pm === "bun" ? " -- " : " "}${flag}=${n}` : cmd;
}
