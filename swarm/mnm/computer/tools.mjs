// Programs the agents can count on. Setup downloads them into ~/.mnm/tools at fixed versions, so nothing global changes.
// Each is tried once; one that can't run here (blocked, or no download for this computer) is left out and said out loud.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { ensureExtras } from "./extras.mjs";
import { readJson } from "../basics/files.mjs";
import { sh } from "../basics/shell.mjs";

const TOOLS = [
  { name: "rg", npm: "@vscode/ripgrep@1.18.0", file: "rg", use: "rg <pattern>: fast text search that skips ignored files" },
  { name: "ast-grep", npm: "@ast-grep/cli@0.51.4", file: "ast-grep",
    use: "ast-grep run -p \"foo($A)\" -l ts [-r \"bar($A)\"]: finds code by its shape. With -r and -U it changes every place at once: much cheaper than editing many files by hand" },
  { name: "oxlint", npm: "oxlint@1.99.0", js: "oxlint/bin/oxlint", use: "oxlint <files>: finds real mistakes in JavaScript and TypeScript, no setup needed" },
  { name: "ruff", pip: "ruff==0.17.8", file: "ruff", use: "ruff check <files>: the same for Python" },
  { name: "jscpd", npm: "jscpd@5.4.4", js: "jscpd/run-jscpd.js",
    use: "jscpd --ignore-identifiers --reporters ai --no-tips <folder>: copied code, in any language" },
  { name: "codegraph", npm: "@colbymchenry/codegraph@1.6.7", js: "@colbymchenry/codegraph/npm-shim.js",
    use: "graph <names of functions, types or files>: their source, what calls them and what a change reaches, in one answer. Before you open several files; names work better than a sentence. --callers <name>, --impact <name>: only that" },
  { name: "secretlint", npm: "secretlint@15.1.0",
    js: "secretlint/bin/secretlint.js",
    args: (at) => ["--maskSecrets", "--secretlintrc", path.join(at, "secrets.json")],
    use: "secretlint <files>: passwords and keys left in files" },
];

/** What MnM's own code imports. Agents don't start these, so they aren't in the list of tools. `sums`: what npm has to have downloaded, or it isn't used. */
export const LIBRARIES = [
  { name: "fast-check", sums: {
    "fast-check@5.0.1": "sha512-QhqzI5HwDBlYie0+RelgFvb/M8vadSaq23nAGsVU8KDYrVAog+2xMJ7OOLLhQEsCR4hjQ+UMSNMXaBBnKjZ7fA==",
    "pure-rand@8.4.2": "sha512-vvuOGgcuPJAirlHvuQw1TrOiw7ptaIXXmIbNuiNOY6lNGJJH49PQ1Kj4nd783nPdQhQdicgOjVI2yI/9BD6/Ng==",
  } },
];

const dir = () => path.join(home(), "tools");
/** Its folder, or "" while it isn't here in this version and with these sums. */
export function library(name) {
  const l = LIBRARIES.find((x) => x.name === name), at = path.join(dir(), "lib", name), lock = readJson(path.join(at, "package-lock.json"))?.packages ?? {};
  const whole = Object.entries(l.sums).every(([spec, sum]) => { const [n, version] = spec.split("@"), p = lock[`node_modules/${n}`]; return p?.version === version && p.integrity === sum && fs.existsSync(path.join(at, "node_modules", n, "package.json")); });
  return whole ? path.join(at, "node_modules", name) : "";
}
/** Downloads what isn't here yet. Returns the names of those that didn't come. */
export async function getLibraries() {
  for (const { name, sums } of LIBRARIES.filter((l) => !library(l.name))) {
    const at = path.join(dir(), "lib", name);
    fs.rmSync(at, { recursive: true, force: true, maxRetries: 3 });
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, "package.json"), '{ "private": true }\n');
    await sh(`npm install --save-exact --ignore-scripts --no-audit --no-fund ${Object.keys(sums).join(" ")}`, at, { timeout: 600000 });
  }
  return LIBRARIES.map((l) => l.name).filter((n) => !library(n));
}
const listFile = () => path.join(dir(), "ready.json");
/** [{ name, use, run: [program, ...first arguments] }] for the tools that ran here. */
export const ready = () => readJson(listFile())?.tools ?? [];

/** Runs one without a shell, so `$A` and quotes arrive as typed. */
export function use(name, args, cwd, { timeout = 120000, env } = {}) {
  const t = ready().find((x) => x.name === name);
  if (!t) return Promise.resolve({ ok: false, code: -1, missing: true, out: `${name} is not available on this computer.` });
  return new Promise((done) => {
    // No input at all: given an open pipe, ripgrep without a folder waits for text on it forever.
    const p = spawn(t.run[0], [...t.run.slice(1), ...args], { cwd, timeout, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], ...(env && { env: { ...process.env, ...env } }) });
    const out = [], err = [];
    let size = 0;
    const add = (to) => (b) => { if ((size += b.length) < 1 << 26) to.push(b); };
    p.stdout.on("data", add(out)); p.stderr.on("data", add(err));
    p.on("error", (e) => done({ ok: false, code: -1, out: e.message }));
    p.on("close", (code) => {
      const late = code === null ? `\n[stopped after ${timeout / 1000}s]` : "";
      done({ ok: code === 0, code: code ?? -1, out: Buffer.concat([...out, ...err]).toString() + late });
    });
  });
}

function find(at, name) {
  const want = process.platform === "win32" ? `${name}.exe` : name;
  let all = [];
  try { all = fs.readdirSync(at, { recursive: true, withFileTypes: true }); } catch {}
  const found = all.filter((e) => e.isFile() && e.name === want).map((e) => path.join(e.parentPath, e.name));
  return found.find((f) => !/[\\/]\.bin[\\/]/.test(f));
}

/**
 * Safe to repeat: does nothing when these versions are already here. npm can skip a tool's program without an error,
 * so what doesn't run gets a second, clean download.
 */
export async function getTools() {
  let out = await download();
  if (TOOLS.some((t) => t.npm && out.missing.includes(t.name))) {
    for (const f of ["node_modules", "package-lock.json"]) fs.rmSync(path.join(dir(), f), { recursive: true, force: true, maxRetries: 3 });
    out = await download();
  }
  out = { ...out, missing: [...out.missing.filter((n) => !LIBRARIES.some((l) => l.name === n)), ...await getLibraries()] };
  fs.writeFileSync(listFile(), JSON.stringify(out, null, 2)); // the doctor reads it
  const extras = await ensureExtras().catch(() => null);
  return extras ? { ...out, extras } : out;
}

async function download() {
  const print = TOOLS.map((t) => t.npm ?? t.pip).join(" ");
  const old = readJson(listFile());
  if (old?.print === print && TOOLS.every((t) => old.tools.some((x) => x.name === t.name))) return old;
  fs.mkdirSync(dir(), { recursive: true });
  if (!fs.existsSync(path.join(dir(), "package.json"))) fs.writeFileSync(path.join(dir(), "package.json"), '{ "private": true }\n');
  const opts = { timeout: 600000 }, py = path.join(dir(), "py");
  // --ignore-scripts: these packages carry the finished program, so nothing of theirs runs while installing.
  await sh(`npm install --save-exact --ignore-scripts --no-audit --no-fund ${TOOLS.flatMap((t) => t.npm ?? []).join(" ")}`, dir(), opts);
  for (const p of TOOLS.flatMap((t) => t.pip ?? [])) {
    const into = `--target "${py}" --no-deps --only-binary :all: ${p}`;
    for (const pip of ["uv pip install", "python -m pip install --quiet --upgrade", "python3 -m pip install --quiet --upgrade"]) {
      if ((await sh(`${pip} ${into}`, dir(), opts)).ok) break;
    }
  }
  fs.writeFileSync(path.join(dir(), "secrets.json"), JSON.stringify({ rules: [{ id: "@secretlint/secretlint-rule-preset-recommend" }] }));
  const tools = [], missing = [];
  for (const t of TOOLS) {
    const at = t.js ? path.join(dir(), "node_modules", t.js) : find(path.join(dir(), t.npm ? "node_modules" : "py"), t.file);
    const run = !at || !fs.existsSync(at) ? null : [...(t.js ? [process.execPath, at] : [at]), ...(t.args?.(dir()) ?? [])];
    if (run && process.platform !== "win32" && !t.js) fs.chmodSync(at, 0o755);
    const works = run && await new Promise((r) => {
      try { execFile(run[0], [...run.slice(1), "--version"], { timeout: 30000, windowsHide: true }, (e) => r(!e)); }
      catch { r(false); }
    });
    if (works) tools.push({ name: t.name, use: t.use, run }); else missing.push(t.name);
  }
  const out = { print, tools, missing };
  fs.writeFileSync(listFile(), JSON.stringify(out, null, 2));
  return out;
}
