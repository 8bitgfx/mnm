// Programs the agents can count on. Setup downloads them into ~/.mnm/tools at fixed versions, so nothing global changes.
// Each is tried once; one that can't run here (blocked, or no download for this computer) is left out and said out loud.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { home } from "./config.mjs";
import { sh } from "./shell.mjs";

export const TOOLS = [
  { name: "rg", npm: "@vscode/ripgrep@1.18.0", file: "rg", use: "rg <pattern>: fast text search that skips ignored files" },
  { name: "ast-grep", npm: "@ast-grep/cli@0.51.4", file: "ast-grep", use: "ast-grep run -p \"foo($A)\" -l ts [-r \"bar($A)\"]: finds code by its shape. With -r and -U it changes every place at once: much cheaper than editing many files by hand" },
  { name: "oxlint", npm: "oxlint@1.98.0", js: "oxlint/bin/oxlint", use: "oxlint <files>: finds real mistakes in JavaScript and TypeScript, no setup needed" },
  { name: "ruff", pip: "ruff==0.17.7", file: "ruff", use: "ruff check <files>: the same for Python" },
  { name: "jscpd", npm: "jscpd@5.4.3", js: "jscpd/run-jscpd.js", use: "jscpd --ignore-identifiers --reporters ai --no-tips <folder>: copied code, in any language" },
  { name: "secretlint", npm: "secretlint@14.1.0", js: "secretlint/bin/secretlint.js", args: (at) => ["--maskSecrets", "--secretlintrc", path.join(at, "secrets.json")], use: "secretlint <files>: passwords and keys left in files" },
];

const dir = () => path.join(home(), "tools");
const listFile = () => path.join(dir(), "ready.json");
/** [{ name, use, run: [program, ...first arguments] }] for the tools that ran here. */
export function ready() { try { return JSON.parse(fs.readFileSync(listFile(), "utf8")).tools; } catch { return []; } }

/** Runs one without a shell, so `$A` and quotes arrive as typed. */
export function use(name, args, cwd, { timeout = 120000 } = {}) {
  const t = ready().find((x) => x.name === name);
  if (!t) return Promise.resolve({ ok: false, code: -1, missing: true, out: `${name} is not available on this computer.` });
  return new Promise((done) => {
    // No input at all: given an open pipe, ripgrep without a folder waits for text on it forever.
    const p = spawn(t.run[0], [...t.run.slice(1), ...args], { cwd, timeout, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const out = [], err = [];
    let size = 0;
    const add = (to) => (b) => { if ((size += b.length) < 1 << 26) to.push(b); };
    p.stdout.on("data", add(out)); p.stderr.on("data", add(err));
    p.on("error", (e) => done({ ok: false, code: -1, out: e.message }));
    p.on("close", (code) => done({ ok: code === 0, code: code ?? -1, out: Buffer.concat([...out, ...err]).toString() + (code === null ? `\n[stopped after ${timeout / 1000}s]` : "") }));
  });
}

function find(at, name) {
  const want = process.platform === "win32" ? `${name}.exe` : name;
  let found = [];
  try { found = fs.readdirSync(at, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name === want).map((e) => path.join(e.parentPath, e.name)); } catch {}
  return found.find((f) => !/[\\/]\.bin[\\/]/.test(f));
}

/** Safe to repeat: does nothing when these versions are already here. npm can skip a tool's program without an error, so what doesn't run gets a second, clean download. */
export async function getTools() {
  const first = await download();
  if (!TOOLS.some((t) => t.npm && first.missing.includes(t.name))) return first;
  for (const f of ["node_modules", "package-lock.json"]) fs.rmSync(path.join(dir(), f), { recursive: true, force: true, maxRetries: 3 });
  return download();
}

async function download() {
  const print = TOOLS.map((t) => t.npm ?? t.pip).join(" ");
  try { const old = JSON.parse(fs.readFileSync(listFile(), "utf8")); if (old.print === print && !old.missing.length) return old; } catch {}
  fs.mkdirSync(dir(), { recursive: true });
  if (!fs.existsSync(path.join(dir(), "package.json"))) fs.writeFileSync(path.join(dir(), "package.json"), '{ "private": true }\n');
  const opts = { timeout: 600000 }, py = path.join(dir(), "py");
  // --ignore-scripts: these packages carry the finished program, so nothing of theirs runs while installing.
  await sh(`npm install --save-exact --ignore-scripts --no-audit --no-fund ${TOOLS.flatMap((t) => t.npm ?? []).join(" ")}`, dir(), opts);
  for (const p of TOOLS.flatMap((t) => t.pip ?? [])) {
    for (const cmd of [`uv pip install --target "${py}" --no-deps --only-binary :all: ${p}`, `python -m pip install --quiet --upgrade --target "${py}" --no-deps --only-binary :all: ${p}`, `python3 -m pip install --quiet --upgrade --target "${py}" --no-deps --only-binary :all: ${p}`]) if ((await sh(cmd, dir(), opts)).ok) break;
  }
  fs.writeFileSync(path.join(dir(), "secrets.json"), JSON.stringify({ rules: [{ id: "@secretlint/secretlint-rule-preset-recommend" }] }));
  const tools = [], missing = [];
  for (const t of TOOLS) {
    const at = t.js ? path.join(dir(), "node_modules", t.js) : find(path.join(dir(), t.npm ? "node_modules" : "py"), t.file);
    const run = !at || !fs.existsSync(at) ? null : [...(t.js ? [process.execPath, at] : [at]), ...(t.args?.(dir()) ?? [])];
    if (run && process.platform !== "win32" && !t.js) fs.chmodSync(at, 0o755);
    const works = run && await new Promise((r) => execFile(run[0], [...run.slice(1), "--version"], { timeout: 30000, windowsHide: true }, (e) => r(!e)));
    if (works) tools.push({ name: t.name, use: t.use, run }); else missing.push(t.name);
  }
  const out = { print, tools, missing };
  fs.writeFileSync(listFile(), JSON.stringify(out, null, 2));
  return out;
}
