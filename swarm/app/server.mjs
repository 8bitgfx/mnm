// Local server for the Swarm Inspector panel. Node built-ins only, 127.0.0.1 only. See docs/SWARM-API.md.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lacking } from "../mnm/models/able.mjs";
import { goOn } from "../mnm/contact/carry.mjs";
import { benchmarksFor } from "../mnm/models/benchmarks.mjs";
import { checkSettings, configFile, home, loadConfig, merge, SPEEDS } from "../mnm/basics/config.mjs";
import { contextView } from "../mnm/computer/context.mjs";
import { filesIn, jsonLines } from "../mnm/basics/files.mjs";
import { firstRun } from "../mnm/computer/firstrun.mjs";
import { missingEnd } from "../mnm/computer/halt.mjs";
import { entry, overview } from "../mnm/memory/library.mjs";
import { leftIn, paused, readModels, speedsOf, statuses, usageNote } from "../mnm/models/providers.mjs";
import { launch } from "../mnm/contact/launch.mjs";
import { rootOf, startable } from "../mnm/run/repo.mjs";
import { all as sharedTasks } from "../mnm/tasks/refs.mjs";
import { decide, end as endShare, shares } from "../mnm/tasks/shares.mjs";
import { waitingOn } from "../mnm/tasks/task.mjs";
import { allow, deny } from "../mnm/chat/account.mjs";
import { rank, thinking } from "../mnm/models/router.mjs";
import { addRule, removeRule, rules, USER } from "../mnm/memory/rules.mjs";
import { note as noteMnm } from "../mnm/improve/improve.mjs";
import { note, runFile, runsDir } from "../mnm/run/runs.mjs";
import { benchmarks, benchmarksAt, hasKey, loadBenchmarks, readRecord, saveScoresKey } from "../mnm/models/scores.mjs";
import { setSharing, sharing } from "../mnm/memory/share.mjs";
import { t3Async, workflowsOn } from "../mnm/basics/t3.mjs";
import { watchTemp } from "../mnm/basics/tidy.mjs";
import { awake } from "../mnm/models/local.mjs";
import { keep, OWN_WORDS, tell, waitingFor } from "../mnm/contact/talk.mjs";
import * as Mods from "../mnm/mods/modwatch.mjs";
import * as Keys from "../mnm/basics/mykeys.mjs";
import { get as getMod, library as modLibrary } from "../mnm/mods/modlibrary.mjs";
import { decline as declineMod, install as installMod, list as modList, needKeys, offer as offerMod, remove as removeMod, turn as turnMod } from "../mnm/mods/store.mjs";
import { readReport } from "../mnm/reports/showtell.mjs";
import { spend } from "../mnm/reports/spend.mjs";
import { resume, watchRuns } from "../mnm/contact/watch.mjs";
import { drop, send as sendReport, start as startFix, view, watchForImprovements } from "./improve.mjs";
import * as chats from "./chat.mjs";
import * as updates from "./update.mjs";
import { news, reloadSeen, reopened, showPanel, waiting, watchForUpdates } from "./update.mjs";

export const PORT = 47821;
/** What T3 Code's window calls itself. */
const APP = "t3code://app";
const HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;
const RUN_ID = /^[a-z0-9-]{1,64}$/;
const SAFE_ARG = /^[A-Za-z0-9][\w.:-]{0,127}$/; // never starts with "-", so it can't pass as a flag
const MAX_BODY = 1024 * 1024;

/** Changes when this code does, so an update can tell that the running server is an old one. */
const MNM = fileURLToPath(new URL("../mnm/", import.meta.url));
const HELPERS = filesIn(MNM).map((f) => path.join(MNM, f));
const BUILD = [new URL(import.meta.url), new URL("./update.mjs", import.meta.url), new URL("./improve.mjs", import.meta.url), new URL("./chat.mjs", import.meta.url), ...HELPERS]
  .reduce((h, f) => h.update(fs.readFileSync(f)), crypto.createHash("sha256")).digest("hex").slice(0, 12);

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
/** A whole sentence that already says what the user can do, so the panel shows it as it is. */
const advise = (message) => { throw Object.assign(new HttpError(400, message), { advice: true }); };

// ---- settings: only the user's overrides go to swarm.json

export function saveConfig(body) {
  checkSettings(body);
  const file = configFile();
  let mine = {};
  try { mine = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) {
    if (e.code !== "ENOENT") fail(500, `${file} is not valid JSON`);
  }
  // Only choosing it switches Auto on, from now, and choosing it again changes nothing.
  if (Object.hasOwn(body, "contribute")) mine.autoSince = body.contribute === "auto" ? loadConfig().autoSince ?? new Date().toISOString() : undefined;
  fs.mkdirSync(home(), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(merge(mine, body), null, 2) + "\n");
  fs.renameSync(tmp, file);
  return loadConfig();
}

/** Settings for one run. Says so now, not minutes into the run, when a role has nobody to do its work. */
export async function runOptions(options) {
  if (options == null) return undefined;
  checkSettings(options);
  const problem = lacking({ config: merge(loadConfig(), options), models: await awake(readModels()), all: readModels({ used: true }) });
  if (problem) advise(problem);
  return options;
}

// ---- runs

/** The ids of every run that has a log. Throws when there is no folder yet. */
const runIds = () => fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(0, -6)).filter((id) => RUN_ID.test(id));

function readEvents(id) {
  if (!RUN_ID.test(id)) fail(400, "Bad run id");
  try {
    const events = jsonLines(fs.readFileSync(runFile(id), "utf8")), extra = missingEnd(events);
    return extra ? [...events, extra] : events;
  } catch (e) {
    if (e.code === "ENOENT") fail(404, "No such run");
    throw e;
  }
}

function summary(id, events, mtime) {
  const start = events.find((e) => e.type === "start"), end = events.findLast((e) => e.type === "end");
  const asked = new Map(events.filter((e) => e.type === "question").map((e) => [e.id, e.state])); // the last state of each
  const waiting = end ? 0 : [...asked.values()].filter((s) => s === "open").length;
  const phase = events.findLast((e) => e.type === "phase")?.phase;
  return { id, runId: start?.runId ?? null, goal: start?.goal ?? "", mode: start?.mode ?? "build", project: start?.project ?? "", thread: start?.thread ?? null, parent: start?.parent ?? null, startedAt: start?.at ?? mtime,
    endedAt: end?.at ?? null, phase: end ? "done" : phase ?? null, ok: end ? end.ok : null, waiting };
}

function listRuns() {
  let ids = [];
  try { ids = runIds(); } catch {}
  return ids.flatMap((id) => {
    try { return [summary(id, readEvents(id), fs.statSync(runFile(id)).mtime.toISOString())]; } catch { return []; }
  }).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}

/** The T3 run id, from the run's start event. */
function t3Run(id) {
  const r = readEvents(id).find((e) => e.type === "start")?.runId;
  if (typeof r !== "string" || !SAFE_ARG.test(r)) fail(409, "This run has no T3 run id yet");
  return r;
}

// ---- stream: tail every runs/*.jsonl

/** What was added to a run's log since `st.offset`, as events. */
function readNew(id, st) {
  const fd = fs.openSync(runFile(id), "r");
  try {
    const size = fs.fstatSync(fd).size;
    if (size < st.offset) st.offset = 0; // truncated or replaced
    if (size === st.offset) return null;
    const buf = Buffer.alloc(size - st.offset);
    fs.readSync(fd, buf, 0, buf.length, st.offset);
    const end = buf.lastIndexOf(10) + 1; // only whole lines; the rest waits for its newline
    st.offset += end;
    return jsonLines(buf.subarray(0, end).toString("utf8"));
  } finally { fs.closeSync(fd); }
}

function tailer(emit, pollMs) {
  const seen = new Map(); // run id -> { offset, quiet }; quiet: what was there before anyone listened is not news
  let watcher = null, timer = null, busy = false, first = true;
  const scan = () => {
    if (busy) return;
    busy = true;
    try {
      let ids = [];
      try { ids = runIds(); } catch { watch(); }
      for (const id of ids) {
        const st = seen.get(id) ?? seen.set(id, { offset: 0, quiet: first }).get(id);
        try {
          const events = readNew(id, st);
          if (!events) continue;
          if (!st.quiet) for (const event of events) emit({ run: id, event });
          st.quiet = false;
        } catch {}
      }
    } finally { busy = false; first = false; }
  };
  // fs.watch is unreliable on Windows, so it only nudges; the poll is what guarantees it.
  const watch = () => {
    if (watcher) return;
    try {
      watcher = fs.watch(runsDir(), () => scan());
      watcher.on("error", () => { watcher?.close(); watcher = null; });
    } catch {}
  };
  scan(); watch();
  timer = setInterval(() => { watch(); scan(); }, pollMs);
  return () => { clearInterval(timer); watcher?.close(); };
}

// ---- which thread an agent works in, so that the panel can show what it is doing right now

/** T3 knows the thread of a step as soon as the agent starts. This asks for it, and adds it to the run's log. */
function threadFinder(t3, waits) {
  const busy = new Set();
  const missing = (events) => {
    if (events.some((e) => e.type === "end")) return [];
    const have = new Set(events.filter((e) => e.thread && e.step).map((e) => e.step));
    const open = new Map(); // who is at work, and in which step
    for (const e of events) {
      const who = e.type === "job" ? e.job : e.who;
      if (e.step && (e.type === "thinking" || e.state === "working")) open.set(who, e.step);
      else if (e.type === "said" || e.state === "done" || e.state === "failed") open.delete(who);
    }
    return [...open.values()].filter((s) => !have.has(s));
  };
  return async (id) => {
    if (busy.has(id)) return;
    busy.add(id);
    try {
      for (const ms of waits) {
        await new Promise((r) => setTimeout(r, ms));
        const want = missing(readEvents(id));
        if (!want.length) return;
        const { steps } = JSON.parse(await t3(["workflow", "show", t3Run(id), "--json"]));
        for (const s of steps) if (s.threadId && want.includes(s.name)) note(id, { type: "thread", step: s.name, thread: s.threadId });
      }
    } catch {} finally { busy.delete(id); }
  };
}

// ---- models

/** The window with the least left, or the pause after a limit was hit. Null when the provider reports nothing. */
function quotaOf(p) {
  const until = paused()[p.instanceId];
  if (until) return { left: 0, resetsAt: new Date(until).toISOString(), label: "Limit reached" };
  const windows = (p.usageLimits?.windows ?? []).map((x) => ({ left: leftIn(x), resetsAt: x.resetsAt ?? null, label: x.label ?? x.id }));
  return windows.sort((a, b) => a.left - b.left)[0] ?? null;
}

function providers(config) {
  try {
    return statuses().map((p) => ({
      id: p.instanceId, name: p.displayName ?? p.name ?? p.instanceId,
      enabled: !!p.enabled && p.status !== "disabled" && config.providers[p.instanceId] !== false,
      quota: quotaOf(p), note: usageNote(p),
      // The faster modes any of its models has, for the choice in Settings.
      speeds: SPEEDS.filter((s) => (p.models ?? []).some((m) => speedsOf(m.capabilities?.optionDescriptors).speeds.some((x) => x.speed === s))),
    }));
  } catch { return []; }
}

async function models() {
  const config = loadConfig();
  let all = [];
  try { all = readModels(); } catch {}
  const up = new Set((await awake(all)).map((m) => m.id));
  const bench = await benchmarks(), record = readRecord();
  const own = (m) => {
    const rows = Object.entries(record).filter(([k]) => k.startsWith(`${m.id}|`)).map(([, r]) => r);
    return rows.length ? { n: rows.reduce((n, r) => n + r.n, 0), passed: rows.reduce((n, r) => n + r.passed, 0) } : null;
  };
  const pick = (role, difficulty, o = {}) => rank({ role, difficulty, config, models: all.filter((m) => up.has(m.id)), aa: bench, record, ...o }).slice(0, 4)
    .map((r) => ({ id: r.id, score: Math.round(r.score * 1000) / 1000, effort: r.effort, why: r.why }));
  const wildConfig = thinking(config, "wildcard", config.council?.effort?.wildcard ?? "medium");
  return {
    providers: providers(config),
    scoresAt: benchmarksAt(), scoresKey: hasKey("AA_API_KEY"),
    models: all.map((m) => ({
      id: m.id, name: m.name, provider: m.instanceId, family: m.family, free: m.free, ...(m.local && { local: up.has(m.id) ? "on" : "off" }), efforts: m.efforts, quota: m.quota,
      benchmarks: benchmarksFor(bench, m.model), record: own(m),
    })),
    picks: {
      council: pick("council"), wildcard: pick("wildcard", undefined, { need: "wildcard", config: wildConfig }), manager: pick("manager"),
      easy: pick("worker", "easy"), medium: pick("worker", "medium"), hard: pick("worker", "hard"),
    },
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
    req.on("data", (c) => {
      size += c.length;
      if (size <= MAX_BODY) return parts.push(c);
      reject(new HttpError(413, "Body over 1 MB"));
      req.destroy();
    });
    req.on("end", () => {
      const text = Buffer.concat(parts).toString("utf8");
      if (!text.trim()) return resolve({});
      try { resolve(JSON.parse(text)); } catch { reject(new HttpError(400, "Body is not valid JSON")); }
    });
    req.on("error", reject);
  });
}

const version = () => JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
const installedNow = (update) => ({ ...update.state(), version: version() });
const isFolder = (p) => typeof p === "string" && p !== "" && fs.existsSync(p) && fs.statSync(p).isDirectory();

export function createServer({ t3 = t3Async, pollMs = 500, waits = [700, 1500, 4000, 10000, 20000], update = updates, world } = {}) {
  const clients = new Set(), findThreads = threadFinder(t3, waits);
  let stop = null, left = null;
  const send = (res, status, data) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };

  function page(req, res) {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache", "Content-Security-Policy": "frame-ancestors 'none'",
    });
    res.end(fs.readFileSync(new URL("../panel.html", import.meta.url)));
  }

  function stream(req, res) {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(": hello\n\n");
    const beat = setInterval(() => res.write(": ping\n\n"), 15000);
    clients.add(res);
    clearTimeout(left);
    if (reopened()) try { showPanel(); } catch {}
    stop ??= tailer((e) => {
      for (const c of clients) c.write(`data: ${JSON.stringify(e)}\n\n`);
      if (e.event.step && e.event.type !== "thread") void findThreads(e.run);
    }, pollMs);
    res.on("close", () => {
      clearInterval(beat);
      clients.delete(res);
      if (clients.size) return;
      stop?.(); stop = null;
      // Nobody came back: T3 Code is closed. The best moment for a panel that an update left ready.
      if (server.listening) left = setTimeout(() => { try { showPanel(); } catch {} }, 10000).unref();
    });
  }

  async function startRun(req, res) {
    const { project, goal, options, notes } = await body(req);
    if (typeof goal !== "string" || !goal.trim() || goal.length > 50000) fail(400, goal?.length > 50000 ? "That is too long to start with" : "goal must be a non-empty string");
    if (notes != null && (typeof notes !== "string" || notes.length > 50000)) fail(400, "notes must be a string");
    if (!isFolder(project)) advise("This folder isn't there any more. Choose another one.");
    await startable(project).catch((e) => advise(e.message));
    const input = { project: path.resolve(project), goal, options: await runOptions(options), from: "user", ...(notes && { notes }) };
    const { run } = await launch(input, { t3 })
      .catch((e) => (workflowsOn() === false ? advise("Turn on Workflows first, in T3 Code's Settings under Labs.") : fail(502, e.message)));
    send(res, 202, { ok: true, run });
  }

  /** "Go on with this" on a finished job: a new run that knows what this one found, with what is new. The user's tap is the go-ahead. */
  async function goOnWith(req, res, id) {
    const { text } = await body(req);
    if (typeof text !== "string" || !text.trim() || text.length > 50000) fail(400, "Say what is new: text must be a non-empty string");
    readEvents(id); // 404 when there is no such run
    let input;
    try { input = goOn(id, { what: text }); } catch (e) { fail(e.status ?? 400, e.message); }
    if (!isFolder(input.project)) advise("This job's folder isn't there any more.");
    await startable(input.project).catch((e) => advise(e.message));
    const { run } = await launch({ ...input, options: await runOptions(input.options), from: "user" }, { t3 })
      .catch((e) => (workflowsOn() === false ? advise("Turn on Workflows first, in T3 Code's Settings under Labs.") : fail(502, e.message)));
    send(res, 202, { ok: true, run, parent: id });
  }

  async function answer(req, res, id) {
    const { wait, choice, reason, always } = await body(req);
    if (typeof wait !== "string" || !wait || wait.startsWith("-")) fail(400, "wait must be the question's wait name"); // such as "question 1"
    if (typeof choice !== "string" || !choice) fail(400, "choice must be a non-empty string");
    if (reason != null && (typeof reason !== "string" || reason.length > 2000)) fail(400, "reason must be a string");
    const runId = t3Run(id), events = readEvents(id), asked = events.findLast((e) => e.type === "question" && e.wait === wait);
    if (!asked) fail(404, "No such question in this run");
    // T3 Code takes both without a word: an answer nobody reads any more, and one that nobody can read.
    if (events.some((e) => e.type === "end")) fail(409, "This job is over, so nobody reads the answer any more");
    if (asked.state === "answered") fail(409, asked.unanswered ? "The time was up, so the team decided" : "This question is answered already");
    if (!asked.choices?.includes(choice)) fail(400, "choice must be one of the question's choices");
    // What the user typed themselves can be a rule. A choice somebody else wrote is none.
    if (reason) keep(id, USER, reason, always === true, asked.title);
    send(res, 200, { ok: true, output: await deliver(runId, wait, choice, reason) });
  }
  const deliver = async (runId, wait, choice, reason) =>
    (await t3(["workflow", "signal", JSON.stringify({ choice, ...(reason ? { reason } : {}) }), "--run", runId, "--wait", wait])).trim();

  /** Says at once that the message was passed on. Their answer, if any, comes through the stream. */
  async function message(req, res, id) {
    const { to, text, always } = await body(req);
    if (typeof text !== "string" || !text.trim() || text.length > 5000) fail(400, "text must be a non-empty string");
    if (typeof to !== "string" || !to || to.length > 200) fail(400, "to must be a name, or all");
    const asks = waitingFor(readEvents(id)); // 404 when there is no such run
    // What the user says to whoever asked an open question is the answer. They shouldn't have to say it twice.
    if (asks && to.toLowerCase() === (asks.who ?? "Questioner").toLowerCase() && text.trim().length <= 2000) {
      keep(id, USER, text.trim(), always === true, asks.title);
      await deliver(t3Run(id), asks.wait, OWN_WORDS, text.trim());
      return send(res, 202, { ok: true, answered: asks.wait });
    }
    const answer = tell(id, { to, text: text.trim(), always: always === true }, t3);
    answer.catch(() => {});
    // Long enough to hear that nobody has that name.
    await Promise.race([answer, new Promise((r) => setTimeout(r, 100))]);
    send(res, 202, { ok: true });
  }

  /** Goes into the vault and never comes back out of this server. */
  async function scoresKey(req, res) {
    const { key } = await body(req);
    if (typeof key !== "string" || !/^[\x21-\x7e]{8,200}$/.test(key)) fail(400, "That doesn't look like a key");
    send(res, 200, { works: await saveScoresKey(key) });
  }

  /** The notebook of the project this folder belongs to. */
  const bookOf = (project) => (isFolder(project) ? rootOf(project).catch(() => fail(400, "This folder is not a git project")) : fail(400, "project must be an existing folder"));
  const sendRules = (res, root) => send(res, 200, { project: root, rules: rules(root).map(({ id, text, at }) => ({ id, text, at })) });
  /** Changes the project's rules and answers with the new list. */
  const changeRules = (change) => async (req, res) => {
    const b = await body(req), root = await bookOf(b.project);
    change(root, b);
    sendRules(res, root);
  };

  /** What the user says about MnM itself. Kept on this computer. */
  async function feedback(req, res) {
    const { text, wish, project } = await body(req);
    if (typeof text !== "string" || !text.trim() || text.length > 5000) fail(400, "text must be a non-empty string");
    await noteMnm({ kind: wish ? "wish" : "problem", text, by: "user", typed: true, project: isFolder(project) ? project : null });
    send(res, 200, view());
  }

  /** "Fix this": the one way a job on MnM itself starts. */
  async function fixIt(req, res) {
    const { id } = await body(req);
    if (typeof id !== "string" || !SAFE_ARG.test(id)) fail(400, "id must be that of a report");
    try { await startFix(id); } catch (e) { fail(409, e.message); }
    send(res, 200, view());
  }

  /** "Send it" and "Don't send it". `print` says which version the user had in front of them. */
  async function settle(req, res, yes) {
    const { id, print } = await body(req);
    if (typeof id !== "string" || !SAFE_ARG.test(id) || (yes && (typeof print !== "string" || !print))) fail(400, "id and print must be those of a report");
    try { if (yes) await sendReport(id, print); else drop(id); } catch (e) { fail(409, e.message); }
    send(res, 200, view());
  }

  /** Whatever stops a connection is said in a sentence that helps. None of them holds a key. */
  /** What waits for the user's yes, and what is shared now. */
  const shareRows = () => shares().filter((s) => ["asked", "on"].includes(s.state)).map(({ id, root, kind, title, goal, files, check, state, why, at, parts }) => ({ id, project: root, kind, title, goal, files, check, state, why, at, parts: parts.length }));
  const toUser = (e) => fail(e.status ?? (["Error", "TaskError"].includes(e.constructor.name) ? 409 : 500), e.message);
  /** Connects a project to the user's own bot. `key`: its token, which goes into the vault and never comes back out. */
  const connectChat = (keyed) => async (req, res) => {
    const { chat, project, key, server, me, move, remote } = await body(req);
    if (remote != null && (typeof remote !== "string" || !remote || remote.length > 100)) fail(400, "remote must be the name of a remote");
    if (!isFolder(project)) fail(400, "project must be an existing folder");
    if (server != null && (typeof server !== "string" || server.length > 100)) fail(400, "server must be the id or name of a server");
    if (keyed && (typeof key !== "string" || !/^[\x21-\x7e]{20,1000}$/.test(key.trim()))) fail(400, "That doesn't look like a key");
    const now = await chats.connect({ chat, project, server, remote, choose: true, move: move === true, ...(keyed && { key: key.trim(), me }) }, world).catch(toUser);
    if (now.need === "key") (world?.browse ?? chats.openBrowser)(chats.STEPS[chat].page); // here and not in the panel, where a browser would block it
    send(res, 200, now);
  };
  async function chatPeople(req, res) {
    const { id, user, name, allow: yes } = await body(req);
    if (![id, user].every((x) => typeof x === "string" && x) || typeof yes !== "boolean") fail(400, "id and user must be ids, allow true or false");
    if (yes) allow(id, { id: user, name }); else deny(id, user);
    send(res, 200, await chats.overview());
  }

  const sendMods = (res, more) => send(res, 200, { ...more, mods: modList() });
  /** Changes something about a mod, says so to every panel, and answers with the new list. */
  const changeMod = (change) => async (req, res) => {
    const b = await body(req);
    await change(b).catch(toUser);
    Mods.changed();
    sendMods(res);
  };

  /** The names of the user's keys and what asks for one. A value goes in here and never comes back out. */
  const sendKeys = (res, more) => send(res, 200, { ...more, keys: Keys.keys(), asks: Keys.asks() });
  const changeKeys = (change) => async (req, res) => {
    const b = await body(req);
    let saved;
    try { saved = change(b); } catch (e) { toUser(e); }
    keysChanged();
    sendKeys(res, typeof saved === "string" ? { saved } : {});
  };
  let keysSeen = Keys.print();
  const keysChanged = () => { keysSeen = Keys.print(); for (const c of clients) c.write(`data: ${JSON.stringify({ keys: true })}\n\n`); };
  // An agent asks for one from its own program, so this looks whether something is new.
  const keysTimer = setInterval(() => { try { if (keysSeen !== Keys.print()) keysChanged(); } catch {} }, 1000).unref();

  const ROUTES = {
    "GET /": page,
    // `?v=2` is a panel that puts a waiting one in place by itself when the user pauses; to an older one, `news` says to restart.
    "GET /api/health": (req, res) => {
      const now = new URL(req.url, "http://x").searchParams.get("v") === "2";
      send(res, 200, { ok: true, build: BUILD, version: version(), news: news({ old: !now }), waiting: waiting(), workflows: workflowsOn() });
    },
    // Runs live in T3 Code, so nothing is lost when this server makes way for a newer one.
    "POST /api/quit": (req, res) => {
      send(res, 200, { ok: true });
      setTimeout(() => { server.close(); server.closeAllConnections(); }, 50);
    },
    "GET /api/models": async (req, res) => send(res, 200, await models()),
    // Asks every source again now, instead of once a day.
    "POST /api/models/refresh": async (req, res) => { await loadBenchmarks({ fresh: true }); send(res, 200, await models()); },
    "GET /api/context": async (req, res) => send(res, 200, await contextView(loadConfig())),
    "GET /api/config": (req, res) => send(res, 200, loadConfig()),
    "PUT /api/config": async (req, res) => send(res, 200, saveConfig(await body(req))),
    "GET /api/setup": (req, res) => send(res, 200, firstRun()),
    "POST /api/setup/scores-key": scoresKey,
    "GET /api/update": (req, res) => send(res, 200, installedNow(update)),
    // Only looks. Installing is a request of its own.
    "POST /api/update/check": async (req, res) => {
      await update.ask({ again: true }).catch((e) => fail(502, e.message));
      send(res, 200, installedNow(update));
    },
    // The user clicked, or paused. T3 Code reloads its window by itself when its frontend changes; its own log says whether it did.
    "POST /api/update/show": (req, res) => {
      const shown = showPanel();
      send(res, 200, { shown });
      if (shown) setTimeout(() => {
        const seen = reloadSeen();
        if (seen !== null) console.log(seen ? "T3 Code's window reloaded with the new panel." : "A new panel is in place, but T3 Code's window hasn't reloaded. It shows when T3 Code opens again.");
      }, 20000).unref();
    },
    "POST /api/update": async (req, res) => {
      await update.updateNow().catch((e) => fail(e.status ?? 502, e.message));
      send(res, 202, installedNow(update));
    },
    "GET /api/improve": (req, res) => send(res, 200, view()),
    "POST /api/improve": feedback,
    "POST /api/improve/fix": fixIt,
    "POST /api/improve/send": (req, res) => settle(req, res, true),
    "POST /api/improve/drop": (req, res) => settle(req, res, false),
    "GET /api/stream": stream,
    "GET /api/share": async (req, res) => send(res, 200, sharing(await bookOf(new URL(req.url, "http://x").searchParams.get("project")))),
    "PUT /api/share": async (req, res) => {
      const { project, on } = await body(req);
      if (typeof on !== "boolean") fail(400, "on must be true or false");
      send(res, 200, await setSharing(await bookOf(project), on));
    },
    "GET /api/chat": async (req, res) => send(res, 200, await chats.overview(new URL(req.url, "http://127.0.0.1").searchParams.get("project"))),
    "POST /api/chat/start": connectChat(false),
    "POST /api/chat/key": connectChat(true),
    // Slack sends the browser here after the user clicked Allow. The only GET that does something, so it needs the state of a setup that was started here.
    "GET /api/chat/slack": (req, res) => chats.backPage(new URL(req.url, "http://127.0.0.1"), res, world),
    "POST /api/chat/people": chatPeople,
    "POST /api/chat/off": async (req, res) => {
      const { id } = await body(req);
      if (typeof id !== "string" || !/^\w+:/.test(id)) fail(400, "id must be that of a bot"); // never a whole chat: that would take every bot there
      await chats.off(id);
      send(res, 200, await chats.overview());
    },
    // Ends a setup that waits. The bots that work go on.
    "POST /api/chat/cancel": async (req, res) => { chats.cancel((await body(req)).chat); send(res, 200, await chats.overview()); },
    "GET /api/tasks": async (req, res) => {
      const root = await bookOf(new URL(req.url, "http://127.0.0.1").searchParams.get("project")), rows = await sharedTasks(root).catch(toUser);
      send(res, 200, { project: root, tasks: rows.map(({ task, since }) => ({ ...task, waitingOn: waitingOn(task, Date.now(), since) })) });
    },
    "GET /api/shares": async (req, res) => send(res, 200, shareRows()),
    "POST /api/shares": async (req, res) => {
      const { id, do: what } = await body(req);
      if (typeof id !== "string" || !["yes", "no", "end"].includes(what)) fail(400, "id must be a shared goal, do yes, no or end");
      await (what === "end" ? endShare(id) : decide(id, what === "yes")).catch(toUser);
      send(res, 200, shareRows());
    },
    "POST /api/pick-folder": async (req, res) => {
      const { from } = await body(req);
      picking ??= pickFolder(typeof from === "string" ? from : null).finally(() => { picking = null; }); // one window at a time
      send(res, 200, { path: await picking });
    },
    "GET /api/library": async (req, res) => {
      const q = new URL(req.url, "http://127.0.0.1").searchParams, root = await bookOf(q.get("project")), id = q.get("id");
      if (!id) return send(res, 200, { project: root, entries: overview(root) });
      send(res, 200, entry(root, id) ?? fail(404, "That isn't in the library any more"));
    },
    "GET /api/rules": async (req, res) => sendRules(res, await bookOf(new URL(req.url, "http://127.0.0.1").searchParams.get("project"))),
    "POST /api/rules": changeRules((root, b) => addRule(root, typeof b.text === "string" ? b.text : "")),
    "POST /api/rules/remove": changeRules((root, b) => removeRule(root, String(b.id))),
    "GET /api/keys": (req, res) => sendKeys(res),
    "POST /api/keys": changeKeys(({ name, value, about }) => Keys.keep({ name, value, about })),
    "POST /api/keys/remove": changeKeys(({ name }) => { Keys.forget(String(name)); }),
    "POST /api/keys/no": changeKeys(({ name }) => { Keys.drop(String(name)); }),
    "GET /api/mods": (req, res) => sendMods(res),
    "GET /api/mods/screen": (req, res) => {
      const id = new URL(req.url, "http://127.0.0.1").searchParams.get("id");
      try { send(res, 200, { html: Mods.screen(id) }); } catch (e) { toUser(e); }
    },
    "GET /api/mods/library": async (req, res) => send(res, 200, await modLibrary({ fresh: new URL(req.url, "http://127.0.0.1").searchParams.get("fresh") === "1" })),
    "POST /api/mods/get": changeMod(({ id, hash = "" }) => getMod(id, { seen: hash, mine: true })),
    "POST /api/mods/add": changeMod(async ({ from, id }) => {
      if (typeof from === "string" && from.trim() && !/^[a-z][\w+.-]+:|@/i.test(from) && !path.isAbsolute(from.trim())) fail(400, "Give the whole path of the folder, or a git link");
      await offerMod(from, id);
    }),
    "POST /api/mods/install": changeMod(({ id, hash = "" }) => installMod(id, hash)),
    "POST /api/mods/turn": changeMod(({ id, on }) => turnMod(id, on)),
    "POST /api/mods/no": changeMod(async ({ id }) => declineMod(id)),
    "POST /api/mods/needs": changeMod(async ({ id }) => needKeys(id)),
    "POST /api/mods/remove": changeMod(({ id }) => removeMod(id)),
    "POST /api/mods/check": changeMod(async ({ id }) => {
      if (!modList().some((m) => m.id === id && m.state === "on")) fail(409, "This mod isn't on");
      await Mods.check(id);
    }),
    "POST /api/mods/act": async (req, res) => {
      const { id, action } = await body(req);
      sendMods(res, await Mods.act(id, action).catch(toUser));
    },
    "GET /api/runs": (req, res) => send(res, 200, listRuns()),
    "POST /api/runs": startRun,
    "GET /api/runs/:id": (req, res, id) => {
      send(res, 200, { id, events: readEvents(id) });
      void findThreads(id);
    },
    // Null when T3 Code's numbers can't be read.
    "GET /api/runs/:id/spend": async (req, res, id) => { readEvents(id); send(res, 200, await spend(id)); },
    "GET /api/runs/:id/report": (req, res, id) => {
      readEvents(id);
      const file = new URL(req.url, "http://127.0.0.1").searchParams.get("file");
      if (file !== null && !/^[a-z0-9-]{1,80}$/.test(file)) fail(400, "Bad report name");
      send(res, 200, readReport(id, file ?? undefined) ?? fail(404, "No such report"));
    },
    "POST /api/runs/:id/explain": async (req, res, id) => {
      const events = readEvents(id), project = events.find((e) => e.type === "start")?.project;
      if (!project || !events.some((e) => e.type === "end")) fail(409, "This run hasn't ended yet");
      // The same key while one is on its way, so a second tap starts nothing.
      const key = `mnm-explain-${id}-${events.filter((e) => e.type === "simple").length}`;
      await launch({ project, goal: "Say in plain words how a run ended", explain: id }, { t3, key }).catch((e) => fail(502, e.message));
      send(res, 202, { ok: true });
    },
    "POST /api/runs/:id/cancel": async (req, res, id) => {
      const out = await t3(["workflow", "cancel", t3Run(id), "--reason", "Cancelled from the Swarm Inspector"]);
      send(res, 200, { ok: true, output: out.trim() });
    },
    // "Try now", for a run that stands still. One that ended or was stopped stays that way.
    "POST /api/runs/:id/resume": async (req, res, id) => {
      if (readEvents(id).some((e) => e.type === "end")) fail(409, "This run has ended");
      await resume(id, t3Run(id), t3, "You told it to go on.").catch((e) => fail(409, `T3 Code can't go on with this run: ${e.message}`));
      send(res, 200, { ok: true });
    },
    "POST /api/runs/:id/answer": answer,
    "POST /api/runs/:id/tell": message,
    "POST /api/runs/:id/continue": goOnWith,
  };

  async function route(req, res, url) {
    const p = url.pathname.replace(/\/+$/, "") || "/", run = /^\/api\/runs\/([^/]+)(\/cancel|\/resume|\/answer|\/tell|\/spend|\/explain|\/continue|\/report)?$/.exec(p);
    let id;
    if (run) try { id = decodeURIComponent(run[1]); } catch { fail(400, "Bad run id"); }
    const name = `${req.method} ${run ? `/api/runs/:id${run[2] ?? ""}` : p}`;
    if (!Object.hasOwn(ROUTES, name)) fail(404, "Not found");
    await ROUTES[name](req, res, id);
  }

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    try {
      // Host first (blocks DNS rebinding), then Origin, then the header a browser can't add cross-site without a preflight.
      if (!HOST.test(req.headers.host ?? "")) fail(403, "Bad Host header");
      // Only T3 Code and the panel on this very port. Another page on localhost is somebody's app, and may be anything.
      if (origin !== undefined && origin !== APP && origin !== `http://${req.headers.host}`) fail(403, "Origin not allowed");
      // A picture, script or link in any website also reaches this server, without an Origin, and a GET may ask git or the network. T3 Code's requests have no Origin
      // either and are cross-site too, but they are fetches of a script, and only those say "cors": a website's own fetch in that mode always has its Origin, refused above.
      // So paths needn't be refused by how they look: a project may well be on a network drive or in WSL. The page itself and Slack's way back are links people follow.
      const from = req.headers["sec-fetch-site"], path_ = (req.url ?? "").split("?")[0];
      if (from && !["same-origin", "none"].includes(from) && req.headers["sec-fetch-mode"] !== "cors" && !(req.headers["sec-fetch-mode"] === "navigate" && ["/", "/api/chat/slack"].includes(path_))) fail(403, "Not for other websites");
      // T3 Code's app takes its own Origin off every request, and then refuses an answer that doesn't name it.
      res.setHeader("Access-Control-Allow-Origin", origin ?? APP); res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-MnM", "Access-Control-Max-Age": "600",
        });
        return res.end();
      }
      if (req.method !== "GET" && req.headers["x-mnm"] !== "1") fail(403, "Missing X-MnM header");
      await route(req, res, new URL(req.url, "http://127.0.0.1"));
    } catch (e) {
      if (res.headersSent) return res.end();
      const status = e.status ?? 500;
      send(res, status, { error: status === 500 ? `Server error: ${e.message}` : e.message, ...(e.advice && { advice: true }) });
    }
  });
  // Not about a run. A panel from before mods passes over it.
  const deaf = Mods.onChange(() => { for (const c of clients) c.write(`data: ${JSON.stringify({ mods: true })}\n\n`); });
  server.on("close", () => { deaf(); clearInterval(keysTimer); clearTimeout(left); stop?.(); for (const c of clients) c.end(); });
  return server;
}

export function startServer(port = PORT, opts) {
  const server = createServer(opts);
  return new Promise((resolve, reject) => {
    server.once("error", async (e) => {
      if (e.code !== "EADDRINUSE") return reject(e);
      // A busy one of ours can take longer to answer than `healthy` waits.
      const ours = await healthy(port, 10000);
      reject(Object.assign(new Error(ours ? `MnM's server is running already on port ${port}, so this one stops.` : `Port ${port} is in use by another program. Try --port <n>.`), { ours }));
    });
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

/** Asks an older server of ours on this port to stop, or `any` of ours. False when it can't. */
export async function retire(port = PORT, { any = false } = {}) {
  const url = `http://127.0.0.1:${port}/api`;
  // Without a server this fails at once. One that is busy may take its time, and must not be taken for none.
  const now = await fetch(`${url}/health`, { signal: AbortSignal.timeout(10000) }).then((r) => r.json()).catch(() => null);
  if (!now?.ok || (now.build === BUILD && !any)) return true;
  await fetch(`${url}/quit`, { method: "POST", headers: { "X-MnM": "1" } }).catch(() => {});
  for (let i = 0; i < 20; i++) {
    if (!(await healthy(port))) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

/** True when one of our servers answers on this port. */
export async function healthy(port = PORT, patience = 1000) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(patience) });
    return (await r.json()).ok === true;
  } catch { return false; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.on("uncaughtException", (e) => console.error(`${new Date().toISOString()} mnm swarm uncaught: ${e?.stack ?? e}`));
  process.on("unhandledRejection", (e) => console.error(`${new Date().toISOString()} mnm swarm unhandled: ${e?.stack ?? e}`));
  const at = process.argv.indexOf("--port");
  startServer(at >= 0 ? Number(process.argv[at + 1]) : PORT).then((server) => { watchForUpdates(); import("./setup.mjs").then((s) => s.followT3()); watchRuns(); watchForImprovements(); watchTemp(); server.on("close", chats.watchChats()); server.on("close", Mods.watchMods()); }).catch((e) => { console.error(`${new Date().toISOString()} mnm swarm: ${e.message}`); process.exit(e.ours ? 0 : 1); });
}
