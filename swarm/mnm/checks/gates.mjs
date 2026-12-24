// The checks no agent can talk its way past: plain code, no AI.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { capCommand } from "./cap.mjs";
import { home } from "../basics/config.mjs";
import { parseJson, readText, sweep } from "../basics/files.mjs";
import { exactly, filesOf, near as reaching, where } from "./narrow.mjs";
import { add, named as nameOf, watch } from "./observe.mjs";
import { git, sh } from "../basics/shell.mjs";
import { just, runsAll, without } from "./hidden.mjs";
import { inTurn } from "../computer/slots.mjs";
import { lanes, pactOf, perFile, settle, sideBySide, STEER } from "./split.mjs";
import { squeeze } from "../kit/squeeze.mjs";
import { venvOf } from "./venv.mjs";
import { use } from "../computer/tools.mjs";

const DAY = 86400000;
const COLOURS = /\u001b\[[0-9;]*m/g;
const has = (d, f) => fs.existsSync(path.join(d, f));
const read = (d, f) => readText(path.join(d, f));

// ---- What a project can check about itself ----

const LOCKS = { "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lock": "bun", "bun.lockb": "bun" };
/** Each check, and the package.json scripts that count as it. */
const SCRIPTS = { lint: ["lint"], types: ["typecheck", "type-check", "check-types"], build: ["build"], test: ["test"] };

/** Tests that only pytest runs: unittest finds none in them. */
const PYTEST = /^\s*(import pytest\b|from pytest\b|(async )?def test_\w*\((?!self\b))/m;

const pmOf = (d) => LOCKS[Object.keys(LOCKS).find((f) => has(d, f))] ?? "npm";
/** How to install a package folder's dependencies, or nothing when it has none. `at` is the folder, from the project. */
function install(dir, at = "") {
  const d = path.join(dir, at), pkg = parseJson(read(d, "package.json")) ?? {}, pm = pmOf(d);
  if (!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length) return [];
  const npm = has(d, "package-lock.json") ? "npm ci --no-audit --no-fund" : "npm install --no-audit --no-fund --no-package-lock";
  return [{ cmd: pm === "npm" ? npm : `${pm} install`, unless: path.posix.join(at, "node_modules"), ...(at && { at }) }];
}

/** Package folders below the project, a few levels down: `sub/pkg`. */
function packages(dir, at = "", depth = 3) {
  if (!depth) return [];
  let names = [];
  try { names = fs.readdirSync(path.join(dir, at), { withFileTypes: true }).filter((e) => e.isDirectory() && !/^(\.|node_modules$)/.test(e.name)).map((e) => e.name); } catch {}
  return names.flatMap((n) => { const sub = path.posix.join(at, n); return [...(has(dir, `${sub}/package.json`) ? [sub] : []), ...packages(dir, sub, depth - 1)]; });
}

/**
 * The nested package folders a check runs in, such as `npm --prefix swarm test`: a fresh copy has none of their
 * dependencies either. Follows `npm run x` to the scripts it calls.
 */
function nested(dir, s, keys) {
  const seen = new Set(), todo = [...keys];
  while (todo.length) {
    const k = todo.pop();
    if (seen.has(k) || !s[k]) continue;
    seen.add(k);
    for (const m of s[k].matchAll(/\b(?:npm|pnpm|yarn|bun) (?:run )?([\w:.-]+)/g)) todo.push(m[1]);
  }
  const text = [...seen].map((k) => s[k]).join("\n");
  const esc = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return packages(dir).filter((p) => new RegExp(`(^|[\\s'"=])(\\./)?${esc(p)}/?($|[\\s'"&;|)])`, "m").test(text));
}

/** What this project can check about itself, and what is missing. */
export function detect(dir) {
  const checks = [], setup = [], missing = [], kinds = [];
  if (has(dir, "package.json")) {
    kinds.push("node");
    const pkg = parseJson(read(dir, "package.json")) ?? {}, pm = pmOf(dir);
    setup.push(...install(dir));
    const s = pkg.scripts ?? {}, used = [];
    for (const [name, keys] of Object.entries(SCRIPTS)) {
      const key = keys.find((k) => s[k] && !/no test specified/.test(s[k]));
      if (key) { checks.push({ name, cmd: `${pm} run ${key}` }); used.push(key); }
      else if (name === "lint" || name === "test") missing.push(name);
    }
    for (const at of nested(dir, s, used)) setup.push(...install(dir, at));
  }
  const pyFiles = (d) => (has(dir, d) ? fs.readdirSync(path.join(dir, d)).filter((f) => /^test_.*\.py$/.test(f)) : []);
  const pyTests = ["tests", "test"].find((d) => pyFiles(d).length);
  if (has(dir, "pyproject.toml") || has(dir, "requirements.txt") || pyTests) {
    kinds.push("python");
    const cfg = read(dir, "pyproject.toml") + read(dir, "requirements.txt") + read(dir, "requirements-dev.txt");
    if (/ruff/.test(cfg) || has(dir, "ruff.toml")) checks.push({ name: "lint", cmd: "python -m ruff check ." });
    else missing.push("lint");
    if (/pytest/.test(cfg) || has(dir, "pytest.ini") || (pyTests && pyFiles(pyTests).some((f) => PYTEST.test(read(dir, `${pyTests}/${f}`))))) checks.push({ name: "test", cmd: "python -m pytest -q" });
    else if (pyTests) checks.push({ name: "test", cmd: `python -m unittest discover -s ${pyTests}` });
    else missing.push("test");
  }
  if (has(dir, "Cargo.toml")) {
    kinds.push("rust");
    checks.push({ name: "lint", cmd: "cargo clippy --all-targets -- -D warnings" }, { name: "test", cmd: "cargo test" });
  }
  if (has(dir, "go.mod")) {
    kinds.push("go");
    checks.push({ name: "lint", cmd: "go vet ./..." }, { name: "test", cmd: "go test ./..." });
  }
  if (!checks.some((c) => c.name === "test") && !missing.includes("test")) missing.push("test");
  if (!has(dir, ".github/workflows") && !has(dir, ".gitlab-ci.yml")) missing.push("ci");
  return { checks, setup, missing: [...new Set(missing)], kinds };
}

/** A CI file that runs the same checks, for projects that have none. */
export function ciFile(dir) {
  const { checks, setup, kinds } = detect(dir);
  if (!checks.length) return null;
  const steps = ["      - uses: actions/checkout@v4"];
  if (kinds.includes("node")) steps.push("      - uses: actions/setup-node@v4\n        with:\n          node-version: 22");
  if (setup.some((s) => /^(pnpm|yarn)/.test(s.cmd))) steps.splice(1, 0, "      - run: corepack enable");
  if (kinds.includes("python")) {
    steps.push('      - uses: actions/setup-python@v5\n        with:\n          python-version: "3.12"');
    const tools = ["ruff", "pytest"].filter((t) => checks.some((c) => c.cmd.includes(t)));
    const reqs = ["requirements.txt", "requirements-dev.txt"].filter((f) => has(dir, f)).map((f) => `-r ${f}`);
    const self = /\[build-system\]/.test(read(dir, "pyproject.toml")) ? ["-e ."] : [];
    const all = [...tools, ...reqs, ...self];
    if (all.length) steps.push(`      - run: python -m pip install ${all.join(" ")}`);
  }
  for (const s of setup) steps.push(`      - run: ${s.cmd}${s.at ? `\n        working-directory: ${s.at}` : ""}`);
  for (const c of checks) steps.push(`      - name: ${c.name}\n        run: ${c.cmd}`);
  return `name: CI

on:
  push:
  pull_request:

permissions:
  contents: read

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
${steps.join("\n")}
`;
}

// ---- Reading what a failed check says ----

const FAILED = [
  /^\s*not ok \d+ -? ?(.+)$/, /^\s*[✖✗✘×✕] (.+)$/, /^FAILED (\S+::.+?)(?: - .*)?$/, /^\s*--- FAIL: (\S+)/,
  /^ERROR (\S+\.py(?:::.+?)?)(?: - .*)?$/, /^test (.+) \.\.\. FAILED$/, /^(?:FAIL|ERROR): (.+)$/, /^\s*FAIL\s+(\S+\.[a-z]+.*)$/,
];
/** Names of the tests that failed, from the usual runners' output. Empty when the output names none. */
export function failing(out, dir = "") {
  const names = out.replace(COLOURS, "").split("\n").map((l) => {
    const m = FAILED.map((re) => re.exec(l.trimEnd())).find(Boolean);
    // Without the folder, the time it took and comments, which change from run to run.
    return m?.[1].replaceAll(dir || "\0", "").replace(/\\/g, "/")
      .replace(/\s*[([]?\d[\d.]*\s?m?s[)\]]?/g, "").replace(/\s*# .*$/, "").trim();
  });
  return [...new Set(names.filter((n) => n && !/^failing tests:?$/i.test(n)))];
}

const PLACE = [/^(.+?\.[a-z]+):\d+(?::\d+)?(?::| -)\s*(.+)$/i, /^(.+?\.[a-z]+)\(\d+,\d+\):\s*(.+)$/i]; // file:3:5: message, file(3,5): message
/**
 * What a linter, type checker or build complained about: "file: message", without line numbers, because those move.
 * The same complaint again in one file gets a number, so more of them counts as new. Empty when nothing is recognised.
 */
export function problems(out, dir = "") {
  const found = [], times = {}, here = dir.replace(/\\/g, "/");
  const add = (file, text) => {
    if (/^\s*(warning|warn|note|help|info)\b/i.test(text)) return;
    const key = `${file.replace(/^\.\//, "").trim()}: ${text.replace(/\b\d+\b/g, "N").replace(/\s+/g, " ").trim()}`.slice(0, 300);
    times[key] = (times[key] ?? 0) + 1;
    found.push(times[key] > 1 ? `${key} (${times[key]})` : key);
  };
  let file = "", message = "";
  for (const raw of out.replace(COLOURS, "").replace(/\\/g, "/").split("\n")) {
    const l = (here ? raw.replaceAll(`${here}/`, "") : raw).trimEnd();
    const at = /^\s*(?:-->|[╭,][-─]\[)\s*(.+?\.[a-z]+):\d+:\d+/i.exec(l);
    const row = /^\s+\d+:\d+\s+(.+)$/.exec(l);
    const place = PLACE.map((re) => re.exec(l)).find(Boolean);
    if (at) { if (message) add(at[1], message); message = ""; } // message first, then the place: clippy, ruff, oxlint
    else if (row && file) add(file, row[1]); // the file first, then its rows: eslint
    else if (place && !/^\s*at\s/.test(l)) add(place[1], place[2]);
    else if (/^\S+\.[a-z]+$/i.test(l)) file = l;
    else if (/^(?:error\b|[A-Z]+\d+ |\s*[×x✖] )/.test(l)) message = l.replace(/^\s*[×x✖] /, "");
    else if (/^warning\b/.test(l)) message = "";
  }
  return found;
}

// ---- Running the checks ----

const EVIL = "tests/evil"; // where the hidden tests live

/**
 * The project's own pytest would collect the hidden tests too, and they run by themselves right after. So it leaves them
 * out, but only when that other command surely runs the whole folder. Together they still run every test. Other runners have no
 * switch for that which leaves the project's own settings alone, so there the folder is out of the way while they run (`aside`).
 */
export function apart(checks, extra, dir = "", folder = EVIL) {
  if (!extra.some((c) => runsAll(c.cmd, folder, dir))) return checks;
  return checks.map((c) => (/^python -m pytest -q$/.test(c.cmd) ? { ...c, cmd: `${c.cmd} --ignore=${folder}`, whole: c.cmd } : c.name === "test" ? { ...c, aside: folder } : c));
}

/** How many tests were skipped, as the usual runners say at the end: "3 skipped", "skipped=3", "# skipped 3". */
export const skipped = (out) => Number(/(?:(\d+) skipped|\bskipped[= ](\d+))/.exec(out.replace(COLOURS, "").slice(-3000))?.slice(1).find(Boolean) ?? 0);

/** Where a test runner sums up: one line each, with the numbers in it. */
const SUMS = [
  /^\s*(?:ℹ|#) (pass|fail) (\d+)\s*$/, // node --test, TAP
  /^=*\s*(\d+ (?:passed|failed|errors?)\b.*) in [\d.]+m?s\b/, // pytest
  /^test result: \w+\. (\d+ passed; \d+ failed)/, // cargo test
  /^\s*Tests:?\s+(.*\d+ passed.*)$/, // jest, vitest
];
const count_ = (line, word) => [...line.matchAll(new RegExp(`(\\d+) ${word}`, "g"))].reduce((a, m) => a + Number(m[1]), 0);
/**
 * How many tests passed and failed, from the summary lines of node --test, TAP, pytest, unittest, cargo, jest and vitest.
 * Several runs in one output are added up. Null when it prints none of them, such as go test.
 */
export function tally(out) {
  const n = { passed: 0, failed: 0 };
  let found = false;
  for (const l of out.replace(COLOURS, "").split("\n")) {
    const m = SUMS.map((re) => re.exec(l.trimEnd())).find(Boolean);
    if (!m) continue;
    found = true;
    if (m[2] !== undefined) n[m[1] === "pass" ? "passed" : "failed"] += Number(m[2]);
    else { n.passed += count_(m[1], "passed"); n.failed += count_(m[1], "failed") + count_(m[1], "errors?"); }
  }
  for (const m of out.replace(COLOURS, "").matchAll(/^Ran (\d+) tests? in [\d.]+s\s*\n+\s*(OK|FAILED)\b(?: \(([^)]*)\))?/gm)) { // unittest
    const bad = count_((m[3] ?? "").replace(/(\w+)=(\d+)/g, "$2 $1"), "(?:failures|errors)");
    const skip = Number(/skipped=(\d+)/.exec(m[3] ?? "")?.[1] ?? 0);
    n.failed += bad; n.passed += Number(m[1]) - bad - skip; found = true;
  }
  return found ? n : null;
}

const tail = (name) => name.split("::").at(-1).trim();
/** Is this failed test one of those that were ruled wrong? `wrong`: [{ file, test }]. Every case of a test with several counts. */
const ruled = (name, wrong) => wrong.some((w) => {
  const t = tail(w.test), rest = tail(name).slice(t.length);
  return !!t && tail(name).startsWith(t) && /^($|\[| \()/.test(rest) && (!/\.\w+::/.test(name) || name.startsWith(`${w.file}::`));
});
/**
 * A failed test run without the hidden tests that were ruled wrong. When nothing else failed it passes. Only for a run that
 * went to its end and named everything that failed: after a crash nobody knows what else is wrong.
 */
export function apartFrom(r, wrong) {
  if (r.ok || !wrong.length || !/^(test|harsh tests)$/.test(r.name) || !r.failing?.length || r.cut) return r;
  const left = r.failing.filter((n) => !ruled(n, wrong)), excused = r.failing.filter((n) => ruled(n, wrong));
  if (!excused.length) return r;
  if (!left.length) return { ...r, ok: true, known: false, excused, failing: null, log: "" };
  return { ...r, failing: left, log: `These were ruled wrong already, so leave them alone:\n${excused.join("\n")}\n\n${r.log}` };
}
/** The run ended in another way than "some tests failed", or more failed than it named. */
const cut = (r, names) => {
  if (r.late || r.code !== 1) return true;
  const sum = /^=+ (.*\b(?:failed|errors?)\b.*) =+$/m.exec(r.out.replace(COLOURS, "").slice(-3000))?.[1] ?? "";
  return [...sum.matchAll(/(\d+) (?:failed|errors?)\b/g)].reduce((n, m) => n + Number(m[1]), 0) > (names?.length ?? 0);
};

/** How far a test run is, as it says itself: pytest prints "[ 45%]". Null when it says nothing. */
export const percentOf = (out) => { const m = [...out.slice(-4000).matchAll(/\[\s*(\d{1,3})%\]/g)].at(-1); return m ? Math.min(100, Number(m[1])) : null; };

/** The git tree these files would have if they were committed now, without what MnM put there for its AI. The real index stays as it is. */
async function asCommitted(dir) {
  const { OUTFIT } = await import("../run/repo.mjs"), index = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-tree-")), "index"), at = { cwd: dir, env: { ...process.env, GIT_INDEX_FILE: index } };
  try {
    fs.copyFileSync(path.resolve(dir, await git(dir, "rev-parse", "--git-path", "index")), index);
    await git(at, "add", "-A");
    const put = await git(dir, "log", "-1", "--format=%H", "--fixed-strings", `--grep=${OUTFIT}`), files = put ? (await git(dir, "diff", "--name-only", `${put}^`, put)).split("\n").filter(Boolean) : [];
    if (files.length) await git(at, "rm", "-rqf", "--cached", "--ignore-unmatch", "--", ...files);
    return await git(at, "write-tree");
  } finally { fs.rmSync(path.dirname(index), { recursive: true, force: true }); }
}
/** Whether git ignores something here besides caches and what the key of a pass names already. */
const hides = async (dir) => (await git(dir, "ls-files", "-o", "-i", "--exclude-standard", "--directory")).split("\n").some((f) => f && !/(^|\/)(node_modules|\.?venv|__pycache__|\.(pytest|ruff|mypy)_cache|\.env[^/]*)\/?$/.test(f));

/**
 * A check that passed on exactly these files needs no second run: same git tree, same command, same Node, same
 * installed packages and .env files. Passes are kept for a day. One failure on the same files
 * cancels them for good: a check that fails now and then must never turn into a pass that sticks.
 * Uncommitted files count as if they were committed (`asCommitted`), so what an agent's `kit check` proved needs no second run after it. But such a pass
 * is only kept when nothing changed meanwhile and git ignores no file here that the tests could have needed: another copy hasn't got that one.
 */
async function proven(dir, cmd) {
  const dirty = await git(dir, "status", "--porcelain").catch(() => null), treeNow = () => (dirty ? asCommitted(dir) : git(dir, "rev-parse", "HEAD^{tree}")).catch(() => null);
  const tree = dirty === null ? null : await treeNow();
  if (!tree) return { hit: false, keep() {} };
  const envs = fs.readdirSync(dir).filter((f) => f.startsWith(".env")).sort();
  const outside = ["node_modules/.package-lock.json", "node_modules/.modules.yaml", ...envs].map((f) => `${f}:${read(dir, f)}`).join("\n") + (venvOf(dir)?.top ?? "") + STEER.filter((k) => process.env[k]).map((k) => `\n${k}=${process.env[k]}`).join("");
  const key = crypto.createHash("sha256").update(`${tree}|${cmd}|${process.version}|${process.platform}|${outside}`).digest("hex").slice(0, 32);
  const passes = path.join(home(), "passes"), at = path.join(passes, key);
  let hit = false;
  try { hit = Date.now() - fs.statSync(at).mtimeMs < DAY && !fs.existsSync(`${at}.failed`); } catch {}
  return { hit, async keep(ok) {
    if (ok && dirty && (await treeNow() !== tree || await hides(dir))) return;
    fs.mkdirSync(passes, { recursive: true });
    sweep(passes, 2 * DAY);
    fs.writeFileSync(ok ? at : `${at}.failed`, cmd);
  } };
}

/** Installs what the checks need. Returns the failed install, or null. */
async function installed(dir, setup, timeout) {
  for (const s of setup) {
    if (s.unless && has(dir, s.unless)) continue;
    // Looked at again once it is its turn: somebody else may have installed it meanwhile.
    const r = await inTurn(() => (s.unless && has(dir, s.unless) ? { ok: true, out: "" } : sh(s.cmd, path.join(dir, s.at ?? ""), { timeout })));
    if (!r.ok) return { name: "install", ok: false, log: (s.at ? `In ${s.at}:\n` : "") + squeeze(r.out) };
  }
  return null;
}

/** Which of these failed tests of the project's own fail in `dir` too. None when that can't be told for sure. */
export async function stillFailing(dir, names) {
  const { checks, setup } = detect(dir), cmd = checks.find((c) => c.name === "test")?.cmd, there = [];
  if (cmd) for (const n of names) if (await where(dir, cmd, [n])) there.push(n); // a test that isn't there yet can't fail
  const few = there.length ? await where(dir, cmd, there) : null;
  if (!few || await installed(dir, setup)) return [];
  const capped = capCommand(few, dir), r = await inTurn(() => sh(capped.cmd, dir, { env: capped.env }));
  const failed = r.ok ? [] : failing(r.out, dir);
  return cut(r, failed) ? [] : there.filter((n) => failed.includes(n));
}
/** A failed test run where `old` failed before this work. It isn't blamed when nothing else failed. */
export function apartFromOld(r, old) {
  const left = r.failing.filter((n) => !old.includes(n));
  return left.length ? { ...r, failing: left, log: `Failing because of this work:\n${left.slice(0, 30).join("\n")}\nThe rest failed before it already, so leave that alone.\n\n${r.log}` } : { ...r, known: true };
}

/**
 * Runs every check. `known` says what failed before the swarm started: { check: names of its failing tests or lint
 * problems, or null when the output names none }. Those are reported, not blamed, but one that is only there now is.
 * `expect` lists checks that must still be there. `only` runs just the extra checks. `first` names the one that failed
 * last time: it goes first, and if it still fails the rest can wait. `real` runs everything for real, whatever passed
 * before: the finished work deserves that. `changed` lists the files of this work: a lint or type check that it switched
 * on itself also finds what was wrong in all the other files, and that isn't its fault. `tell` hears how far they are: [{ name, state: wait, now, ok or bad, percent? }].
 * `skip` names checks that aren't worth their time now. `wrong` lists hidden tests that were ruled wrong. `passed` lists
 * commands that passed on these very files a moment ago: they aren't run again, and leave no result.
 * `near` runs only the tests that reach `changed`, for a part of the work: the finished work gets them all. `last` says which tests
 * failed the time before (`side`: how many test files may run side by side at most), { check: names }: those go alone first, and while they still fail the rest can wait.
 * A test that fails among the others and passes alone right after is the computer's fault or the test's, not this work's. It is
 * named in `flaky` instead of sending somebody to repair what isn't broken.
 * Every run is held against what it took before (observe.mjs): `odd` hears what isn't as expected, at once while it still runs. `by`: { run, me }, whose work it is.
 * The checks run side by side, as they don't depend on each other: a gate takes as long as its slowest check, not their
 * sum. Only `first` and a build go before the others, alone: the tests may need what the build makes. Across all jobs on
 * this computer only a few checks and installs run at once (slots.mjs), each with its test runner capped (cap.mjs), so several
 * jobs don't pin the CPU together.
 */
export async function runChecks(dir, { extra = [], known = {}, expect = [], only = false, first = "", real = false, changed = null, timeout, most = 45 * 60000, tell, skip = [], wrong = [], passed = [], near = false, last = {}, side = Infinity, by = {}, odd } = {}) {
  const { checks: all, setup } = detect(dir), checks = only ? [] : all.filter((c) => !skip.includes(c.name));
  const broke = await installed(dir, setup, timeout);
  if (broke) return { ok: false, results: [broke] };
  const gone = only ? [] : expect.filter((n) => !all.some((c) => c.name === n));
  const results = gone.map((name) => ({ name, ok: false, log: `The project had a "${name}" check before this work, and now it is gone. Bring it back.` }));
  const queue = [...apart(checks, extra, dir), ...extra].filter((c) => !passed.includes(c.cmd)).sort((a, b) => (b.name === first) - (a.name === first));
  const states = queue.map((c) => ({ name: c.name, state: "wait" }));
  const now = (i, more) => { states[i] = { ...states[i], ...more }; tell?.(states.map((s) => ({ ...s }))); };
  const done = Array.from({ length: queue.length });
  const one = async (i) => {
    const c = queue[i];
    now(i, { state: "now" });
    const hear = tell && ((out) => { const percent = percentOf(out); if (percent !== null && percent >= (states[i].percent ?? 0) + 5) now(i, { percent }); });
    const own = c.name === "test" && !extra.includes(c);
    const some = own && near ? await reaching(dir, c.cmd, changed).catch(() => null) : null, cmd = some ?? c.cmd;
    const past = await proven(dir, cmd), cached = past.hit && !real;
    // Other jobs on this computer may be running their checks too: a test suite often fills every core by itself.
    // `only`: the same command for one test file, when its files may run side by side.
    // Before a split run may pass the finished work, or a retry may excuse a failure, all of it runs in one go once (`pactOf`).
    const run = async (cmd, only) => {
      const capped = capCommand(cmd, dir), pact = only ? await pactOf(dir, cmd) : null;
      if (pact?.off) only = null;
      const r = await inTurn(() => watch({ dir, cmd, by, late: odd, hidden: !own && extra.includes(c), size: (out) => { const n = /test/.test(c.name) && tally(out); return n ? n.passed + n.failed : 0; } }, async (began) => {
        if (states[i].state === "wait") now(i, { state: "now" });
        const split = only && await sideBySide(dir, cmd, only, { timeout, longest: most, hear, most: Math.min(side, lanes()), again: !!perFile(cmd) });
        if (split) return split;
        return sh(capped.cmd, dir, { timeout, most, hear, began, env: capped.env });
      }), { wait: () => now(i, { state: "wait" }) });
      if (!r.split || !(r.shy || (real && !pact?.agreed))) return r;
      const whole = await inTurn(() => sh(capped.cmd, dir, { timeout, most, hear, env: capped.env })), said = await settle(dir, pact, r, whole);
      return { ...whole, odd: [...(r.odd ?? []), ...(said ? [said] : [])], took: r.took, ...(whole.ok && !r.ok && { shy: failing(r.out, dir) }), ...(whole.ok && r.shy && { shy: r.shy }) };
    };
    const harsh = c.name === "harsh tests" && runsAll(c.cmd, EVIL, dir);
    const these = async (names) => (own ? exactly(dir, c.cmd, names) ?? where(dir, c.cmd, names)
      : (/\bpytest /.test(c.cmd) && exactly(dir, "python -m pytest -q", names)) || just(c.cmd, (await filesOf(dir, names))?.filter((f) => f.startsWith(`${EVIL}/`))));
    const alone = async (names) => { const few = names?.length ? await these(names).catch(() => null) : null; return few && run(few); };
    const t0 = Date.now();
    let r = cached ? { ok: true, out: "" } : null, part = Boolean(some), flaky = [], moved = false;
    if (!r && (own || harsh)) {
      // What was ruled wrong meanwhile says nothing any more: if only that still fails, everything has to run.
      const again = await alone(last[c.name]?.filter((n) => !ruled(n, wrong))), still = again && !again.ok ? failing(again.out, dir) : [];
      if (still.some((n) => !ruled(n, wrong)) && !cut(again, still)) { r = again; part = true; }
    }
    if (!r && c.aside && !some) {
      const own = await without(dir, c.aside, () => run(cmd, perFile(cmd)));
      if (own && (own.ok ? tally(own.out)?.passed : failing(own.out, dir).length)) { r = own; moved = true; } // else it found no other tests, or nobody can tell
    }
    const each = own && /^python -m pytest -q\b/.test(cmd) ? (f) => `python -m pytest -q ${f}` : harsh && /\bpytest /.test(cmd) ? (f) => just(cmd, [f]) : own ? perFile(cmd) : null;
    r ??= await run(cmd, each);
    const asks = r.odd ?? [];
    if (c.whole && r.code === 5) r = await run(c.whole); // pytest found no other tests
    if (!r.ok && /No module named ruff\b/.test(r.out)) { const ours = await use("ruff", ["check", "."], dir); if (!ours.missing) r = ours; } // not installed here, and MnM has it
    const seconds = Math.round((Date.now() - t0) / 1000), { split, took } = r;
    if (!r.ok || (!past.hit && !moved && (!split || real))) await past.keep(r.ok); // side by side is no proof before `pactOf` says so, and without the hidden tests it is no proof about these files
    if (harsh && !part) add(dir, { op: "hidden", s: seconds, slow: (took ?? []).map((x) => ({ file: x.file, seconds: x.seconds })) });
    if ((own || harsh) && !r.ok) {
      const named = failing(r.out, dir), fresh = named.filter((n) => !known[c.name]?.includes(n));
      const again = fresh.length && !cut(r, named) && !(c.name in known && !known[c.name]) ? await alone(fresh) : null;
      const still = again && (again.ok ? [] : failing(again.out, dir));
      if (again && (again.ok ? tally(again.out)?.passed : still.length && !cut(again, still))) {
        flaky = fresh.filter((n) => !still.includes(n));
        // Passing alone excuses nothing yet: it may fail only after another test. So everything runs once more, in one go.
        const full = flaky.length ? await ((moved && await without(dir, c.aside, () => run(cmd))) || run(cmd)) : null, left = full && !full.ok ? failing(full.out, dir) : [];
        // What fails now for the first time was never run alone, so nothing excuses it.
        const other = left.some((n) => !named.includes(n) && !known[c.name]?.includes(n));
        if (full && !full.ok && (cut(full, left) || other || flaky.some((n) => left.includes(n)))) { flaky = []; r = full; }
        else if (again.ok && flaky.length === named.length) r = { ...r, ok: true };
        else if (flaky.length && again.ok) r = { ...r, out: named.filter((n) => !flaky.includes(n)).map((n) => `\u2716 ${n}`).join("\n") }; // only what failed before this work is left
        else if (flaky.length) r = again;
      }
    }
    if (r.shy) flaky = [...r.shy, ...flaky];
    if (own && flaky.length) add(dir, { op: "flaky", id: nameOf(c.cmd, dir).id, names: flaky.slice(0, 5) });
    for (const line of asks) odd?.(line);
    const tests = /^(test|harsh tests)$/.test(c.name), missed = r.ok && tests ? skipped(r.out) : 0, counts = tests && !cached && !part && !flaky.length ? tally(r.out) : null;
    const said = r.ok ? { known: false, failing: null, log: "", ...(missed && { skipped: missed }) } : blame(c.name, r.out, dir, known, !expect.includes(c.name) && changed);
    const result = apartFrom({ name: c.name, cmd, ok: r.ok, ...(cached && { cached }), ...(!cached && !part && { seconds }), ...(split && { split, slow: took }), ...(flaky.length && { flaky }), ...said, ...(counts && { counts }), ...(!r.ok && (tests ? cut(r, said.failing) : r.late || ![1, 2].includes(r.code)) && { cut: true }) }, wrong);
    done[i] = result;
    now(i, { state: result.ok || result.known ? "ok" : "bad" });
    return result.ok || result.known;
  };
  const alone = queue.map((c, i) => (c.name === first || c.name === "build" ? i : -1)).filter((i) => i >= 0);
  let go = true;
  for (const i of alone) if (!(await one(i)) && queue[i].name === first) { go = false; break; } // if the last failure is still there, the rest can wait
  // The folder of the hidden tests can only be out of the way once nobody else reads it.
  const late = queue.map((c, i) => (c.aside && !alone.includes(i) ? i : -1)).filter((i) => i >= 0);
  if (go) await Promise.all(queue.map((_, i) => (alone.includes(i) || late.includes(i) ? null : one(i))));
  if (go) for (const i of late) await one(i);
  results.push(...done.filter(Boolean));
  return { ok: results.every((r) => r.ok || r.known), results };
}

/** A failed check: what fails, and whether all of it did so before this work. */
function blame(name, out, dir, known, changed) {
  const names = (/^(lint|types|build)$/.test(name) ? problems : failing)(out, dir), before = known[name];
  if (changed && !(name in known) && /^(lint|types)$/.test(name) && names.length) {
    const ours = names.filter((n) => changed.some((f) => n.startsWith(`${f}: `)));
    return { known: !ours.length, failing: ours.length ? ours : names, log: (ours.length ? `In the files of this work:\n${ours.slice(0, 30).join("\n")}\n\n` : "") + squeeze(out) };
  }
  const fresh = before?.length && names.length ? names.filter((n) => !before.includes(n)) : [];
  const news = fresh.length ? `These are new since this work started:\n${fresh.slice(0, 30).join("\n")}\n\n` : "";
  return { known: name in known && !fresh.length, failing: names.length ? names : null, log: news + squeeze(out) };
}

export const failures = (g) => g.results.filter((r) => !r.ok && !r.known)
  .map((r) => `### ${r.name} failed${r.cmd ? ` (${r.cmd})` : ""}\n${r.log}`).join("\n\n");
/** What failed, without times, numbers and folders that change every time: two gates with the same text failed the same way. */
export const sameAs = (g) => g.results.filter((r) => !r.ok && !r.known)
  .map((r) => `${r.name}: ${r.failing?.length ? [...r.failing].sort().join("; ") : String(r.log).replace(/\S*[\\/]\S*/g, "").replace(/\d+/g, "").replace(/\s+/g, " ")}`).join("\n");

// ---- Passing without doing the work ----

export const isTest = (f) => /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i.test(f);

/**
 * A pattern in an added line, why it is bad, and a test for the files it counts in (all when there is none). Only what
 * switches a check off altogether. A test that skips where torch isn't installed, or one named rule on one line, is
 * ordinary work: `excused` lists those for the reviewers.
 */
const DODGES = [
  [/\b(it|test|describe)\.(skip|only|todo)\b|\bx(it|describe)\(/, "skips or isolates tests"],
  [/@pytest\.mark\.(skip|xfail)\b|@unittest\.(skip\b|expectedFailure)/, "skips tests"],
  [/\bskip[Ii]f\(\s*(True|true|1)\s*[,)]|\bskipUnless\(\s*(False|0)\s*[,)]|\brunIf\(\s*(false|0)\s*\)/, "skips tests whatever happens"],
  [/\b(skip|todo)\s*:\s*(true|["'`])/, "skips tests", { test: (f) => isTest(f) }],
  [/eslint-disable(?!(-next)?-line\s+[\w@])|@ts-nocheck|@ts-ignore|#\s*noqa(?!:\s*[A-Z]+\d)|#\s*(ruff|flake8):\s*noqa|#\s*type:\s*ignore(?!\[)|#!\[allow\(/, "turns off every lint or type rule there"],
  [/\|\|\s*true\b.*$/, "ignores a failing command", /package\.json|\.ya?ml/],
  [/--deselect\b|--passWithNoTests\b|--pass-with-no-tests\b/, "leaves tests out", /\.(json|ya?ml|toml|cfg|ini)$/],
];

/** Allowed, and worth a look from a reviewer. */
const EXCUSES = [
  [/@unittest\.skip(If|Unless)\b|@pytest\.mark\.skipif\b|\.(skipIf|runIf)\(|\bpytest\.(skip|importorskip)\(|\bself\.skipTest\(/, "skips in some cases"],
  [/eslint-disable(-next)?-line\s+[\w@]|@ts-expect-error|#\s*noqa:\s*[A-Z]+\d|#\s*type:\s*ignore\[|#\[allow\(/, "turns off one rule"],
];
/** A skip inside a test that nothing decides: the line above it is no condition. */
const BARE = /^\+\s*(pytest\.skip\(|self\.skipTest\()/, DECIDES = /^[+ ]\s*(if|elif|else|except|with|for|while)\b.*:|^[+ ]\s*(if|elif|else|except)\b/;

/** Each added line of a diff with its file and the line above it. */
function* added(diff) {
  let file = "", above = "";
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) { file = l.slice(4).replace(/^b\//, ""); above = ""; continue; }
    if (l.startsWith("+")) yield { l, file, above };
    if (/^[+ ]/.test(l) && l.trim().length > 1) above = l;
  }
}
const quote = (file, why, l) => `${file}: ${why}: ${l.slice(1).trim().slice(0, 120)}`;

/** Every match sits inside a text on that line, such as the sample code in a test of a test tool: it skips nothing here. */
function quoted(l, re) {
  return [...l.matchAll(new RegExp(re.source, "g"))].every((m) => {
    let open = "";
    for (let i = 1; i < m.index; i++) {
      if (open && l[i] === "\\") i++;
      else if (open ? l[i] === open : /["'`]/.test(l[i])) open = open ? "" : l[i];
    }
    return open && l.indexOf(open, m.index) > 0;
  });
}

/** Skips and switched-off rules that are fine when their reason is. */
export const excused = (diff) => [...new Set([...added(diff)].flatMap(({ l, file }) => EXCUSES.filter(([re]) => re.test(l)).map(([, why]) => quote(file, why, l))))];

/** Finds ways of passing the checks without doing the work. Takes `git diff` and `git diff --name-status`. */
export function dodges(diff, nameStatus) {
  const out = [];
  for (const l of nameStatus.split("\n")) {
    const [s, f, to] = l.split("\t");
    if (s[0] === "R" && isTest(f) && !isTest(to)) out.push(`${f}: renames a test file so it no longer runs`);
    if (s === "D" && isTest(f)) out.push(`${f}: deletes a test file`);
  }
  for (const { l, file, above } of added(diff)) {
    for (const [re, why, only] of DODGES) if (re.test(l) && (!only || only.test(file)) && !(re === DODGES[0][0] && quoted(l, re))) out.push(quote(file, why, l));
    if (BARE.test(l) && !DECIDES.test(above)) out.push(quote(file, "skips a test whatever happens", l));
  }
  return [...new Set(out)];
}

/** Files that say what a check looks at: a list of files in one of them can leave out what would fail. */
const SETTINGS = /(^|\/)(pyproject\.toml|\.?ruff\.toml|\.?mypy\.ini|pytest\.ini|setup\.cfg|tox\.ini|\.eslint(rc[^/]*|ignore)|eslint\.config\.\w+|biome\.jsonc?|\.?oxlintrc\.json|tsconfig[^/]*\.json|(jest|vitest)\.config\.\w+)$/;

/** Earlier tests and check commands this work changed. Often right, sometimes how a check gets weakened, so a reviewer looks. */
export function touched(nameStatus, before, after) {
  const a = parseJson(before)?.scripts ?? {}, b = parseJson(after)?.scripts ?? {};
  const files = nameStatus.split("\n").map((l) => l.split("\t")).filter(([s, f]) => /^[MR]/.test(s) && isTest(f));
  const scripts = Object.values(SCRIPTS).flat().filter((k) => a[k] && a[k] !== b[k]);
  const rules = nameStatus.split("\n").map((l) => l.split("\t")).filter(([s, f]) => /^[AMR]/.test(s) && SETTINGS.test(f));
  return [...files.map(([, f]) => `${f} was edited`), ...rules.map(([, f]) => `${f} says what the checks look at; is anything of this work left out there?`), ...scripts.map((k) => `"${k}" was \`${a[k]}\`, now \`${b[k] ?? "gone"}\``)];
}
