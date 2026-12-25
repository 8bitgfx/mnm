// What the tests share: a folder with files in it, and a model as readModels() returns it.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import "./fast-spawn.mjs";
import { familyOf } from "../mnm/models/providers.mjs";

const SWARM_DIR = path.resolve(import.meta.dirname, "..");

/** Ensures `effect` is resolvable from `swarm/test/` (installing `swarm/node_modules` once if missing, serialized across parallel test workers). */
export async function ensureEffect({ dir = SWARM_DIR, has, install } = {}) {
  const ready = has ?? (() => {
    if (dir !== SWARM_DIR) return fs.existsSync(path.join(dir, "node_modules/effect/package.json"));
    try { import.meta.resolve("effect"); return true; } catch { return false; }
  });
  const lock = path.join(process.env.MNM_TEST_TMP ?? os.tmpdir(), `mnm-swarm-deps-${crypto.createHash("sha256").update(path.resolve(dir)).digest("hex").slice(0, 12)}.lock`);
  if (ready() && !fs.existsSync(lock)) return;
  const deadline = Date.now() + 120_000;
  for (;;) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e?.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 120_000) { fs.rmSync(lock, { recursive: true, force: true }); continue; } } catch {}
      if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${lock}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  try {
    if (ready()) return;
    if (install) { await install(dir); return; }
    await new Promise((ok, no) => {
      const p = spawn("npm ci --ignore-scripts --no-audit --no-fund --prefer-offline", {
        cwd: dir, shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      p.stdout.on("data", (b) => { out += b; });
      p.stderr.on("data", (b) => { out += b; });
      p.on("error", no);
      p.on("close", (code) => (code === 0 ? ok() : no(new Error(`npm ci in ${dir} failed (${code}):\n${out}`))));
    });
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

// Track only this worker's directories. Other test processes share the system temp folder.
const owned = [];
export function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  if (!owned.length) process.once("exit", () => {
    for (const root of owned.reverse()) {
      try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
      catch {} // a process that a test left running on purpose is still in there. That is no failed test
    }
  });
  owned.push(dir);
  return dir;
}

/** A new folder with these files. What isn't text is written as JSON. */
export const folder = (files) => {
  const d = tempDir("mnm-t-");
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), typeof t === "string" ? t : JSON.stringify(t)); }
  return d;
};
// Installing and removing MnM in a test must not switch the autostart of the person who runs it.
process.env.MNM_STARTUP_DIR = tempDir("mnm-startup-");
/** The same, as a git project with one commit. */
export const repo = (files) => {
  const d = folder(files);
  for (const a of [["init", "--quiet"], ["config", "core.autocrlf", "false"], ["add", "."], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "-m", "x"]]) execFileSync("git", a, { cwd: d });
  return d;
};
export const model = (id, left, extra = {}) => {
  const [instanceId, m] = id.split(":");
  return { id, instanceId, model: m, name: m, family: familyOf(m), effortId: "effort", efforts: ["low", "medium", "high", "xhigh", "max"], quota: left == null ? null : { left, ahead: 50 }, free: /-free$/.test(m), ...extra };
};
/** Runs `f` with a home of its own, and puts the old one back. */
export async function withHome(files, f) {
  const before = process.env.MNM_HOME;
  process.env.MNM_HOME = folder(files);
  try { return await f(); } finally { if (before === undefined) delete process.env.MNM_HOME; else process.env.MNM_HOME = before; }
}
