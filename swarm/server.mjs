// Local server for the Swarm Inspector panel. Node built-ins only, 127.0.0.1 only. See docs/SWARM.md.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { execFile } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { home, loadConfig, merge } from "./mnm/config.mjs";
import { cacheDir, paused, readModels, usageNote } from "./mnm/providers.mjs";
import { rank } from "./mnm/router.mjs";
import * as scores from "./mnm/scores.mjs";
import { t3Async } from "./mnm/t3.mjs";

export const PORT = 47821;
const ORIGIN = /^(t3code:\/\/app|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;
const HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;
const RUN_ID = /^[a-z0-9-]{1,64}$/;
const SAFE_ARG = /^[A-Za-z0-9][\w.:-]{0,127}$/; // never starts with "-", so it can't pass as a flag
const MAX_BODY = 1024 * 1024;

/** Changes when this code does, so an update can tell that the running server is an old one. */
const BUILD = [new URL(import.meta.url), ...fs.readdirSync(new URL("./mnm/", import.meta.url)).sort().map((f) => new URL(`./mnm/${f}`, import.meta.url))]
  .reduce((h, f) => h.update(fs.readFileSync(f)), crypto.createHash("sha256")).digest("hex").slice(0, 12);

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };

// ---- settings: only the user's overrides go to swarm.json

const str = (max = 200) => (v) => typeof v === "string" && v.length > 0 && v.length <= max;
const list = (v) => Array.isArray(v) && v.length <= 100 && v.every(str());
const bool = (v) => typeof v === "boolean";
const pct = (v) => typeof v === "number" && v >= 0 && v <= 100;
const SCHEMA = {
  roles: { council: list, manager: list, worker: list },
  effort: { council: str(20), manager: str(20), worker: { easy: str(20), medium: str(20), hard: str(20) } },
  quotaFloor: { council: pct, manager: pct, worker: pct },
  providers: (v) => v && typeof v === "object" && !Array.isArray(v) && Object.entries(v).every(([k, x]) => str(100)(k) && typeof x === "boolean"),
  freeModels: bool, harshTests: bool, laneReview: bool, improve: bool, review: bool, ask: bool, council: { debate: bool },
  size: (v) => ["auto", "small", "normal", "large"].includes(v),
  only: list,
  off: (v) => Array.isArray(v) && v.length <= 2000 && v.every(str()),
  workers: (v) => Number.isInteger(v) && v >= 1 && v <= 32,
  askTimeout: str(50),
};

function check(body, schema, at = "") {
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, `${at || "body"} must be an object`);
  for (const [k, v] of Object.entries(body)) {
    const s = Object.hasOwn(schema, k) ? schema[k] : null;
    if (!s) fail(400, `Unknown setting: ${at}${k}`);
    if (typeof s === "function") { if (!s(v)) fail(400, `Wrong value for ${at}${k}`); }
    else check(v, s, `${at}${k}.`);
  }
}

function saveConfig(body) {
  check(body, SCHEMA);
  const file = path.join(home(), "swarm.json");
  let mine = {};
  try { mine = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { if (e.code !== "ENOENT") fail(500, `${file} is not valid JSON`); }
  fs.mkdirSync(home(), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(merge(mine, body), null, 2) + "\n");
  fs.renameSync(tmp, file);
  return loadConfig();
}

/** Settings for one run. Says so now, not minutes into the run, when nobody is left to do the work. */
export function runOptions(options) {
  if (options == null) return undefined;
  check(options, SCHEMA);
  const config = merge(loadConfig(), options);
  if (!rank({ role: "council", config, models: readModels() }).length) fail(400, "None of the AIs picked for this run can be used right now");
  return options;
}

// ---- runs

const runsDir = () => path.join(home(), "runs");
const runFile = (id) => { if (!RUN_ID.test(id)) fail(400, "Bad run id"); return path.join(runsDir(), `${id}.jsonl`); };
const parseLines = (text) => text.split("\n").flatMap((l) => { try { return l.trim() ? [JSON.parse(l)] : []; } catch { return []; } });

function readEvents(id) {
  try { return parseLines(fs.readFileSync(runFile(id), "utf8")); } catch (e) { if (e.code === "ENOENT") fail(404, "No such run"); throw e; }
}

function summary(id, events, mtime) {
  const start = events.find((e) => e.type === "start"), end = events.findLast((e) => e.type === "end");
  const phase = events.findLast((e) => e.type === "phase")?.phase;
  return { id, runId: start?.runId ?? null, goal: start?.goal ?? "", project: start?.project ?? "", startedAt: start?.at ?? mtime,
    endedAt: end?.at ?? null, phase: end ? "done" : phase ?? null, ok: end ? end.ok : null };
}

function listRuns() {
  let files = [];
  try { files = fs.readdirSync(runsDir()).filter((f) => RUN_ID.test(f.slice(0, -6)) && f.endsWith(".jsonl")); } catch {}
  return files.flatMap((f) => {
    try {
      const p = path.join(runsDir(), f);
      return [summary(f.slice(0, -6), parseLines(fs.readFileSync(p, "utf8")), fs.statSync(p).mtime.toISOString())];
    } catch { return []; }
  }).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}

/** The T3 run id, from the run's start event. */
function t3Run(id) {
  const r = readEvents(id).find((e) => e.type === "start")?.runId;
  if (typeof r !== "string" || !SAFE_ARG.test(r)) fail(409, "This run has no T3 run id yet");
  return r;
}

// ---- stream: tail every runs/*.jsonl

function tailer(emit, pollMs) {
  const seen = new Map(); // file -> { offset, quiet }
  let watcher = null, timer = null, busy = false, first = true;
  const scan = () => {
    if (busy) return; busy = true;
    try {
      let files = [];
      try { files = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl") && RUN_ID.test(f.slice(0, -6))); } catch { watch(); }
      for (const f of files) {
        const st = seen.get(f) ?? seen.set(f, { offset: 0, quiet: first }).get(f);
        let fd;
        try {
          fd = fs.openSync(path.join(runsDir(), f), "r");
          const size = fs.fstatSync(fd).size;
          if (size < st.offset) st.offset = 0; // truncated or replaced
          if (size === st.offset) continue;
          const buf = Buffer.alloc(size - st.offset);
          fs.readSync(fd, buf, 0, buf.length, st.offset);
          const end = buf.lastIndexOf(10) + 1; // only whole lines; the rest waits for its newline
          st.offset += end;
          for (const event of parseLines(buf.subarray(0, end).toString("utf8"))) if (!st.quiet) emit({ run: f.slice(0, -6), event });
          st.quiet = false;
        } catch {} finally { if (fd != null) fs.closeSync(fd); }
      }
    } finally { busy = false; first = false; }
  };
  // fs.watch is unreliable on Windows, so it only nudges; the poll is what guarantees it.
  const watch = () => {
    if (watcher) return;
    try { watcher = fs.watch(runsDir(), () => scan()); watcher.on("error", () => { watcher?.close(); watcher = null; }); } catch {}
  };
  scan(); watch();
  timer = setInterval(() => { watch(); scan(); }, pollMs);
  return () => { clearInterval(timer); watcher?.close(); };
}

// ---- models

function providers(config) {
  const out = [];
  try {
    for (const f of fs.readdirSync(cacheDir()).filter((x) => x.endsWith(".json"))) {
      let p; try { p = JSON.parse(fs.readFileSync(path.join(cacheDir(), f), "utf8")); } catch { continue; }
      const id = p.instanceId ?? f.slice(0, -5);
      const w = (p.usageLimits?.windows ?? []).map((x) => ({ left: 100 - x.usedPercent, resetsAt: x.resetsAt ?? null, label: x.label ?? x.id })).sort((a, b) => a.left - b.left)[0];
      out.push({ id, name: p.displayName ?? p.name ?? id, enabled: !!p.enabled && p.status !== "disabled" && config.providers[id] !== false, quota: paused()[id] ? { left: 0, resetsAt: new Date(paused()[id]).toISOString(), label: "Limit reached" } : w ?? null, note: usageNote({ ...p, instanceId: id }) });
    }
  } catch {}
  return out;
}

async function models() {
  const config = loadConfig();
  let all = [];
  try { all = readModels(); } catch {}
  // New benchmark loaders when scores.mjs has them, the old ones otherwise.
  const bench = scores.loadBenchmarks ? await scores.loadBenchmarks() : await scores.loadAA();
  const benchFor = scores.benchmarksFor ?? scores.aaFor;
  const record = scores.readRecord();
  const own = (m) => Object.entries(record).filter(([k]) => k.startsWith(`${m.id}|`)).reduce((a, [, r]) => ({ n: a.n + r.n, passed: a.passed + r.passed }), { n: 0, passed: 0 });
  const pick = (role, difficulty) => rank({ role, difficulty, config, models: all, aa: bench, record }).slice(0, 4)
    .map((r) => ({ id: r.id, score: Math.round(r.score * 1000) / 1000, effort: r.effort, why: r.why }));
  return {
    providers: providers(config),
    models: all.map((m) => ({ id: m.id, name: m.name, provider: m.instanceId, family: m.family, free: m.free, efforts: m.efforts, quota: m.quota, benchmarks: benchFor(bench, m.model) ?? null, record: own(m).n ? own(m) : null })),
    picks: { council: pick("council"), manager: pick("manager"), easy: pick("worker", "easy"), medium: pick("worker", "medium"), hard: pick("worker", "hard") },
  };
}

// ---- folder window

const PS = `Add-Type -AssemblyName System.Windows.Forms
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = 'Choose a project for MnM'
if ($env:MNM_FROM) { $d.SelectedPath = $env:MNM_FROM }
$top = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
[Console]::OutputEncoding = [Text.Encoding]::UTF8
if ($d.ShowDialog($top) -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }`;
const DIALOG = {
  win32: ["powershell.exe", ["-NoProfile", "-STA", "-Command", PS]],
  darwin: ["osascript", ["-e", 'POSIX path of (choose folder with prompt "Choose a project for MnM")']],
}[process.platform] ?? ["zenity", ["--file-selection", "--directory", "--title=Choose a project for MnM"]];

/** Null when the user cancels, which these report as a failure with nothing on stdout. */
const pickFolder = (from) => new Promise((resolve, reject) =>
  execFile(...DIALOG, { encoding: "utf8", windowsHide: true, timeout: 600000, env: { ...process.env, MNM_FROM: from ?? "" } }, (e, out) =>
    e?.code === "ENOENT" ? reject(new HttpError(501, "No folder window on this computer")) : resolve(out?.trim().replace(/(?<=.)\/$/, "") || null)));
let picking = null;

// ---- server

function body(req) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers["content-length"]) > MAX_BODY) return reject(new HttpError(413, "Body over 1 MB"));
    const parts = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, "Body over 1 MB")); req.destroy(); } else parts.push(c); });
    req.on("end", () => {
      const text = Buffer.concat(parts).toString("utf8");
      if (!text.trim()) return resolve({});
      try { resolve(JSON.parse(text)); } catch { reject(new HttpError(400, "Body is not valid JSON")); }
    });
    req.on("error", reject);
  });
}

export function createServer({ t3 = t3Async, pollMs = 500 } = {}) {
  const clients = new Set();
  let stop = null;
  const send = (res, status, data) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };

  async function route(req, res, url) {
    const m = req.method, p = url.pathname.replace(/\/+$/, "") || "/";
    let r;
    if (m === "GET" && p === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", "Content-Security-Policy": "frame-ancestors 'none'" });
      return res.end(fs.readFileSync(new URL("./panel.html", import.meta.url)));
    }
    if (m === "GET" && p === "/api/health") return send(res, 200, { ok: true, build: BUILD, version: JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version });
    // Runs live in T3 Code, so nothing is lost when this server makes way for a newer one.
    if (m === "POST" && p === "/api/quit") { send(res, 200, { ok: true }); setTimeout(() => { server.close(); server.closeAllConnections(); }, 50); return; }
    if (m === "GET" && p === "/api/runs") return send(res, 200, listRuns());
    if (m === "GET" && p === "/api/models") return send(res, 200, await models());
    if (m === "GET" && p === "/api/config") return send(res, 200, loadConfig());
    if (m === "PUT" && p === "/api/config") return send(res, 200, saveConfig(await body(req)));
    if (m === "GET" && p === "/api/stream") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      res.write(": hello\n\n");
      const beat = setInterval(() => res.write(": ping\n\n"), 15000);
      clients.add(res);
      stop ??= tailer((e) => { for (const c of clients) c.write(`data: ${JSON.stringify(e)}\n\n`); }, pollMs);
      res.on("close", () => { clearInterval(beat); clients.delete(res); if (!clients.size) { stop?.(); stop = null; } });
      return;
    }
    if (m === "POST" && p === "/api/pick-folder") {
      const { from } = await body(req);
      picking ??= pickFolder(typeof from === "string" ? from : null).finally(() => { picking = null; }); // one window at a time
      return send(res, 200, { path: await picking });
    }
    if (m === "POST" && p === "/api/runs") {
      const { project, goal, options } = await body(req);
      if (typeof goal !== "string" || !goal.trim() || goal.length > 50000) fail(400, "goal must be a non-empty string");
      if (typeof project !== "string" || !project || !fs.existsSync(project) || !fs.statSync(project).isDirectory()) fail(400, "project must be an existing folder");
      const out = await t3(["workflow", "start", "mnm-swarm", "--key", `mnm-${Date.now()}`, "--input", JSON.stringify({ project: path.resolve(project), goal, options: runOptions(options) })]);
      return send(res, 202, { ok: true, output: out.trim() });
    }
    if ((r = /^\/api\/runs\/([^/]+)(?:\/(cancel|answer))?$/.exec(p))) {
      let id; try { id = decodeURIComponent(r[1]); } catch { fail(400, "Bad run id"); }
      if (m === "GET" && !r[2]) { runFile(id); return send(res, 200, { id, events: readEvents(id) }); }
      if (m === "POST" && r[2] === "cancel") {
        const out = await t3(["workflow", "cancel", t3Run(id), "--reason", "Cancelled from the Swarm Inspector"]);
        return send(res, 200, { ok: true, output: out.trim() });
      }
      if (m === "POST" && r[2] === "answer") {
        const { wait, choice, reason } = await body(req);
        if (typeof wait !== "string" || !SAFE_ARG.test(wait)) fail(400, "wait must be the question's wait name");
        if (typeof choice !== "string" || !choice || choice.length > 500) fail(400, "choice must be a non-empty string");
        if (reason != null && (typeof reason !== "string" || reason.length > 2000)) fail(400, "reason must be a string");
        const runId = t3Run(id);
        if (!readEvents(id).some((e) => e.type === "question" && e.wait === wait)) fail(404, "No such question in this run");
        const out = await t3(["workflow", "signal", JSON.stringify({ choice, ...(reason ? { reason } : {}) }), "--run", runId, "--wait", wait]);
        return send(res, 200, { ok: true, output: out.trim() });
      }
    }
    fail(404, "Not found");
  }

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    try {
      // Host first (blocks DNS rebinding), then Origin, then the header a browser can't add cross-site without a preflight.
      if (!HOST.test(req.headers.host ?? "")) fail(403, "Bad Host header");
      if (origin !== undefined && !ORIGIN.test(origin)) fail(403, "Origin not allowed");
      if (origin) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-MnM", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      if (req.method !== "GET" && req.headers["x-mnm"] !== "1") fail(403, "Missing X-MnM header");
      await route(req, res, new URL(req.url, "http://127.0.0.1"));
    } catch (e) {
      if (res.headersSent) return res.end();
      const status = e.status ?? 500;
      send(res, status, { error: status === 500 ? `Server error: ${e.message}` : e.message });
    }
  });
  server.on("close", () => { stop?.(); for (const c of clients) c.end(); });
  return server;
}

export function startServer(port = PORT, opts) {
  const server = createServer(opts);
  return new Promise((resolve, reject) => {
    server.once("error", (e) => reject(e.code === "EADDRINUSE" ? new Error(`Port ${port} is in use by something else. Try --port <n>.`) : e));
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

/** Asks an older server of ours on this port to stop. False when it can't. */
export async function retire(port = PORT) {
  const url = `http://127.0.0.1:${port}/api`;
  const now = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.json()).catch(() => null);
  if (!now?.ok || now.build === BUILD) return true;
  await fetch(`${url}/quit`, { method: "POST", headers: { "X-MnM": "1" } }).catch(() => {});
  for (let i = 0; i < 20; i++) { if (!(await healthy(port))) return true; await new Promise((r) => setTimeout(r, 100)); }
  return false;
}

/** True when one of our servers answers on this port. */
export async function healthy(port = PORT) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) });
    return (await r.json()).ok === true;
  } catch { return false; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = process.argv.indexOf("--port");
  startServer(at >= 0 ? Number(process.argv[at + 1]) : PORT).catch((e) => { console.error(`mnm swarm: ${e.message}`); process.exit(1); });
}
