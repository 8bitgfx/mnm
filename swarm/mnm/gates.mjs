// The checks no agent can talk its way past: plain code, no AI.
import fs from "node:fs";
import path from "node:path";
import { sh } from "./shell.mjs";

const has = (d, f) => fs.existsSync(path.join(d, f));
const read = (d, f) => { try { return fs.readFileSync(path.join(d, f), "utf8"); } catch { return ""; } };

/** What this project can check about itself, and what is missing. */
export function detect(dir) {
  const checks = [], setup = [], missing = [], kinds = [];
  if (has(dir, "package.json")) {
    kinds.push("node");
    let pkg = {}; try { pkg = JSON.parse(read(dir, "package.json")); } catch {}
    const pm = has(dir, "pnpm-lock.yaml") ? "pnpm" : has(dir, "yarn.lock") ? "yarn" : has(dir, "bun.lock") || has(dir, "bun.lockb") ? "bun" : "npm";
    if (Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length) {
      setup.push({ cmd: pm === "npm" ? (has(dir, "package-lock.json") ? "npm ci --no-audit --no-fund" : "npm install --no-audit --no-fund --no-package-lock") : `${pm} install`, unless: "node_modules" });
    }
    const s = pkg.scripts ?? {};
    for (const [name, keys] of [["lint", ["lint"]], ["types", ["typecheck", "type-check", "check-types"]], ["build", ["build"]], ["test", ["test"]]]) {
      const key = keys.find((k) => s[k] && !/no test specified/.test(s[k]));
      if (key) checks.push({ name, cmd: `${pm} run ${key}` });
      else if (name === "lint" || name === "test") missing.push(name);
    }
  }
  const pyTests = ["tests", "test"].find((d) => has(dir, d) && fs.readdirSync(path.join(dir, d)).some((f) => /^test_.*\.py$/.test(f)));
  if (has(dir, "pyproject.toml") || has(dir, "requirements.txt") || pyTests) {
    kinds.push("python");
    const cfg = read(dir, "pyproject.toml") + read(dir, "requirements.txt") + read(dir, "requirements-dev.txt");
    if (/ruff/.test(cfg) || has(dir, "ruff.toml")) checks.push({ name: "lint", cmd: "python -m ruff check ." }); else missing.push("lint");
    if (/pytest/.test(cfg) || has(dir, "pytest.ini")) checks.push({ name: "test", cmd: "python -m pytest -q" });
    else if (pyTests) checks.push({ name: "test", cmd: `python -m unittest discover -s ${pyTests}` });
    else missing.push("test");
  }
  if (has(dir, "Cargo.toml")) { kinds.push("rust"); checks.push({ name: "lint", cmd: "cargo clippy --all-targets -- -D warnings" }, { name: "test", cmd: "cargo test" }); }
  if (has(dir, "go.mod")) { kinds.push("go"); checks.push({ name: "lint", cmd: "go vet ./..." }, { name: "test", cmd: "go test ./..." }); }
  if (!checks.some((c) => c.name === "test") && !missing.includes("test")) missing.push("test");
  if (!has(dir, ".github/workflows") && !has(dir, ".gitlab-ci.yml")) missing.push("ci");
  return { checks, setup, missing: [...new Set(missing)], kinds };
}

const tail = (s, n = 3500) => (s.length > n ? "…" + s.slice(-n) : s);

const FAILED = [/^\s*not ok \d+ -? ?(.+)$/, /^\s*[✖✗✘×✕] (.+)$/, /^FAILED (\S+::.+?)(?: - .*)?$/, /^\s*--- FAIL: (\S+)/, /^test (.+) \.\.\. FAILED$/, /^(?:FAIL|ERROR): (.+)$/, /^\s*FAIL\s+(\S+\.[a-z]+.*)$/];
/** Names of the tests that failed, from the usual runners' output. Empty when the output names none. */
export const failing = (out, dir = "") => [...new Set(out.replace(/\u001b\[[0-9;]*m/g, "").split("\n").flatMap((l) => {
  const m = FAILED.map((re) => re.exec(l.trimEnd())).find(Boolean);
  const name = m?.[1].replaceAll(dir || "\0", "").replace(/\\/g, "/").replace(/\s*[([]?\d[\d.]*\s?m?s[)\]]?/g, "").replace(/\s*# .*$/, "").trim();
  return name && !/^failing tests:?$/i.test(name) ? [name] : [];
}))];

/**
 * Runs every check. `known` says what failed before the swarm started: { check: names of its failing tests, or null }.
 * Those are reported, not blamed, but a test that only fails now is. `expect` lists checks that must still be there.
 * `only` runs just the extra checks.
 */
export async function runChecks(dir, { extra = [], known = {}, expect = [], only = false, timeout } = {}) {
  const { checks: all, setup } = detect(dir), checks = only ? [] : all;
  for (const s of setup) {
    if (s.unless && has(dir, s.unless)) continue;
    const r = await sh(s.cmd, dir, { timeout });
    if (!r.ok) return { ok: false, results: [{ name: "install", ok: false, log: tail(r.out) }] };
  }
  const results = only ? [] : expect.filter((n) => !all.some((c) => c.name === n))
    .map((name) => ({ name, ok: false, log: `The project had a "${name}" check before this work, and now it is gone. Bring it back.` }));
  for (const c of [...checks, ...extra]) {
    const r = await sh(c.cmd, dir, { timeout });
    const names = r.ok ? [] : failing(r.out, dir), before = known[c.name];
    const fresh = before?.length && names.length ? names.filter((n) => !before.includes(n)) : [];
    results.push({ name: c.name, cmd: c.cmd, ok: r.ok, known: !r.ok && c.name in known && !fresh.length, failing: names.length ? names : null,
      log: r.ok ? "" : (fresh.length ? `These failed only after this work:\n${fresh.slice(0, 30).join("\n")}\n\n` : "") + tail(r.out) });
  }
  return { ok: results.every((r) => r.ok || r.known), results };
}

export const failures = (g) => g.results.filter((r) => !r.ok && !r.known)
  .map((r) => `### ${r.name} failed${r.cmd ? ` (${r.cmd})` : ""}\n${r.log}`).join("\n\n");

export const isTest = (f) => /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i.test(f);
const DODGES = [
  [/\b(it|test|describe)\.(skip|only|todo)\b|\bx(it|describe)\(/, "skips or isolates tests"],
  [/@pytest\.mark\.(skip|xfail)|@unittest\.skip|pytest\.skip\(/, "skips tests"],
  [/\b(skip|todo)\s*:\s*(true|["'`])/, "skips tests", { test: (f) => isTest(f) }],
  [/eslint-disable|@ts-nocheck|@ts-ignore|#\s*noqa|#\s*type:\s*ignore|#\[allow\(/, "turns off a lint or type rule"],
  [/\|\|\s*true\b.*$/, "ignores a failing command", /package\.json|\.ya?ml/],
];

/** Finds ways of passing the checks without doing the work. Takes `git diff` and `git diff --name-status`. */
export function dodges(diff, nameStatus) {
  const out = [];
  for (const l of nameStatus.split("\n")) {
    const [s, f, to] = l.split("\t");
    if (s[0] === "R" && isTest(f) && !isTest(to)) out.push(`${f}: renames a test file so it no longer runs`);
    if (s === "D" && isTest(f)) out.push(`${f}: deletes a test file`);
  }
  let file = "";
  for (const l of diff.split("\n")) {
    if (l.startsWith("+++ ")) file = l.slice(4).replace(/^b\//, "");
    else if (l.startsWith("+")) for (const [re, why, only] of DODGES) if (re.test(l) && (!only || only.test(file))) out.push(`${file}: ${why}: ${l.slice(1).trim().slice(0, 120)}`);
  }
  return [...new Set(out)];
}

/** Earlier tests and check commands this work changed. Often right, sometimes how a check gets weakened, so a reviewer looks. */
export function touched(nameStatus, before, after) {
  const scripts = (t) => { try { return JSON.parse(t).scripts ?? {}; } catch { return {}; } };
  const a = scripts(before), b = scripts(after);
  return [
    ...nameStatus.split("\n").map((l) => l.split("\t")).filter(([s, f]) => /^[MR]/.test(s) && isTest(f)).map(([, f]) => `${f} was edited`),
    ...["lint", "typecheck", "type-check", "check-types", "build", "test"].filter((k) => a[k] && a[k] !== b[k]).map((k) => `"${k}" was \`${a[k]}\`, now \`${b[k] ?? "gone"}\``),
  ];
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
    const self = /\[(build-system|project)\]/.test(read(dir, "pyproject.toml")) && /\[build-system\]/.test(read(dir, "pyproject.toml")) ? ["-e ."] : [];
    const all = [...tools, ...reqs, ...self];
    if (all.length) steps.push(`      - run: python -m pip install ${all.join(" ")}`);
  }
  for (const s of setup) steps.push(`      - run: ${s.cmd}`);
  for (const c of checks) steps.push(`      - name: ${c.name}\n        run: ${c.cmd}`);
  return `name: CI\n\non:\n  push:\n  pull_request:\n\npermissions:\n  contents: read\n\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n${steps.join("\n")}\n`;
}
