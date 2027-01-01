// MnM updates itself: when main on GitHub, in the repo it was installed from, has a newer commit whose checks passed, it installs exactly that one.
// The server looks every hour, `mnm swarm update` does it right away. `node update.mjs <commit>` does the installing.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { home, loadConfig, t3Home } from "../mnm/basics/config.mjs";
import { jsonLines, parseJson, readJson, readText } from "../mnm/basics/files.mjs";
import { gaveUp, waitsUntil } from "../mnm/run/persist.mjs";
import { runFile, runsDir } from "../mnm/run/runs.mjs";
import { git } from "../mnm/basics/shell.mjs";
import { t3Async, workflowsOn } from "../mnm/basics/t3.mjs";
import { atWork } from "../mnm/computer/versions.mjs";

const REPO = "8bitgfx/mnm";
/** Where an MnM can update itself from. An install stays with the one it came from; from anywhere else, such as a fork, it counts as REPO. */
const REPOS = [REPO, "8bitgfx/MNM-Singularity"];
/** The repo in a git address, or null when it is none of ours. */
const repoIn = (url) => { const at = /github\.com[/:]([^/]+\/[^/#]+?)(?:\.git)?\/?(?:#.*)?$/i.exec((url ?? "").trim())?.[1].toLowerCase(); return REPOS.find((r) => r.toLowerCase() === at) ?? null; };
/** The repo of an install. One from before this was written down came from REPO. */
export const repoOf = (have) => REPOS.find((r) => r === have?.repo) ?? REPO;
const setupOf = (repo) => `npx -y github:${repo} swarm setup`;
const SHA = /^[0-9a-f]{40}$/;
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** How often the same commit may fail before MnM waits for the next one. */
const TRIES = 3;
/** What setup exits with when it has to wait for something else. Nobody's fault, so it isn't counted. */
export const BUSY = 75;
/** Set while setup runs for an update: T3 Code is open then, and the user may be typing in it. */
export const updating = () => !!process.env.MNM_UPDATE;

const at = (...parts) => path.join(home(), ...parts);
const failFile = () => at("update.json"), lockFile = () => at("update.lock");
export const logFile = () => at("update.log");
export const exists = (...parts) => fs.existsSync(path.join(...parts));

/** Renames a folder. Windows refuses while a virus scanner still looks at it, so it tries again. */
export async function move(from, to) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(from, to); } catch (e) { if (i >= 20) throw e; }
    await new Promise((r) => setTimeout(r, 250));
  }
}

// ---- which commit is installed. It is kept inside the app folder, so the two can't disagree.

/** { commit, clean, repo } of the folder MnM is being installed from. The commit is null when nobody can tell. */
export async function sourceOf(top) {
  if (exists(top, ".git")) {
    // The remote its branch follows, or else origin.
    const repo = repoIn(await git(top, "ls-remote", "--get-url").catch(() => "")) ?? REPO;
    try { return { commit: await git(top, "rev-parse", "HEAD"), clean: !(await git(top, "status", "--porcelain")), repo }; } catch {}
  }
  // npx leaves no .git, but npm writes down what it fetched.
  const from = readJson(path.join(top, "../.package-lock.json"))?.packages?.[`node_modules/${path.basename(top)}`]?.resolved;
  const repo = repoIn(from);
  return { commit: (repo && /#([0-9a-f]{40})$/.exec(from)?.[1]) || null, clean: true, repo: repo ?? REPO };
}

const record = () => at("app/installed.json");
export const installed = () => readJson(record());

// ---- is there something to install?

/**
 * A GitHub token if this computer has one: GH_TOKEN, GITHUB_TOKEN, or the GitHub CLI's. Without one, GitHub allows 60 questions
 * an hour for the whole network, which a few computers checking for updates use up.
 */
let known;
export function token(env = process.env, cli = () => execFileSync("gh", ["auth", "token"], { encoding: "utf8", timeout: 5000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] })) {
  if (env.GH_TOKEN || env.GITHUB_TOKEN) return env.GH_TOKEN || env.GITHUB_TOKEN;
  if (known === undefined) { try { known = cli().trim() || null; } catch { known = null; } }
  return known;
}

/** What a refusal from GitHub means, in words. */
export function refused(status, headers) {
  if ((status === 403 || status === 429) && headers.get("x-ratelimit-remaining") === "0") {
    const at = new Date(Number(headers.get("x-ratelimit-reset")) * 1000);
    const when = Number.isNaN(at.getTime()) ? "within the hour" : `at ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    return `GitHub's hourly limit for this network is used up; it starts again ${when}. Signing in with the GitHub CLI (gh auth login) raises the limit.`;
  }
  return `GitHub answered ${status}`;
}

export const github = async (what, { key = token(), repo = REPO } = {}) => {
  const res = await fetch(`https://api.github.com/repos/${repo}${what && `/${what}`}`, {
    headers: { "User-Agent": "mnm-updater", Accept: "application/vnd.github+json", ...(key && { Authorization: `Bearer ${key}` }) }, signal: AbortSignal.timeout(15000),
  }).catch(() => { throw new Error("GitHub can't be reached right now. Try again later."); });
  if (!res.ok) throw Object.assign(new Error(refused(res.status, res.headers)), { status: res.status });
  return res.json();
};

/** The mark that `npm run ci` (bin/ci.mjs) leaves on a commit it tested on the owner's computer. */
const MARK = "mnm/local-ci";
/** "passed", "failed", or "running" when that isn't known yet. The owner's own mark decides; anybody else's doesn't count, or whoever may write to the repo could wave a version through. */
async function tested(get, sha, repo) {
  const marks = await get(`commits/${sha}/statuses?per_page=100`), owner = repo.split("/")[0].toLowerCase();
  const mark = Array.isArray(marks) ? marks.find((m) => m.context === MARK && m.creator?.login?.toLowerCase() === owner) : null; // the newest comes first
  if (mark) return mark.state === "success" ? "passed" : mark.state === "pending" ? "running" : "failed";
  const { check_runs: checks = [] } = await get(`commits/${sha}/check-runs?per_page=100`);
  if (!checks.length || checks.some((c) => c.status !== "completed")) return "running";
  // Jobs show up one after the other: while "passed", the last one, isn't there, some may still have to begin.
  if (checks.some((c) => c.name === "plan") && !checks.some((c) => c.name === "passed")) return "running";
  const good = ["success", "neutral", "skipped"];
  return checks.every((c) => good.includes(c.conclusion)) && checks.some((c) => c.conclusion === "success") ? "passed" : "failed";
}

/** The decision: the newest version that passed, also while a later one is still being checked. `sha` is there only when it should be installed; `why` is for people. Throws when GitHub can't be asked. */
export async function check({ have = installed(), get = (what) => github(what, { repo: repoOf(have) }), failed = readJson(failFile()), again = false } = {}) {
  const repo = repoOf(have);
  const no = (why) => ({ sha: null, why });
  if (!SHA.test(have?.commit ?? "")) return no(`Nobody wrote down which version is installed. Run this once: ${setupOf(repo)}`);
  if (!have.clean) return no("MnM was installed from a folder with changes of its own, so it is left alone.");
  let sha;
  try { sha = (await get("git/ref/heads/main")).object?.sha; } catch (e) {
    // GitHub says 404 about a private repo to whoever may not see it. Another repo's MnM is never taken instead.
    if (repo === REPO || ![401, 404].includes(e.status)) throw e;
    return no(`This MnM comes from ${repo}, and this computer can't open that repo, so it is left alone. Sign in to GitHub (gh auth login) with an account that can.`);
  }
  if (!SHA.test(sha ?? "")) return no("GitHub didn't say which version is the newest.");
  if (sha === have.commit) return { ...no("MnM is up to date."), current: true };
  let status, commits;
  try { ({ status, commits = [] } = await get(`compare/${have.commit}...${sha}`)); } catch (e) { if (e.status !== 404) throw e; }
  if (status !== "ahead") return no("The installed version isn't an earlier one of main, so it is left alone.");
  const take = (one) => (!again && failed?.sha === one && failed.tries >= TRIES ? no("The newest version didn't install. Waiting for the next one.") : { sha: one, why: "A new version is ready to install." });
  const how = await tested(get, sha, repo);
  if (how === "passed") return take(sha);
  // Most commits have no checks of their own, only the last one of each push. So GitHub is asked which ones passed.
  const { workflow_runs: ran = [] } = await get("actions/runs?branch=main&event=push&status=success&per_page=50");
  const good = new Set(ran.map((r) => r.head_sha)), one = commits.map((c) => c.sha).findLast((c) => SHA.test(c) && good.has(c));
  if (one && await tested(get, one, repo) === "passed") return take(one);
  return no(how === "running" ? "A new version is still being checked. Try again later." : "The newest version didn't pass its checks, so it is skipped.");
}

/**
 * Is a run going on? One whose log has no end may have died, so T3 Code is asked. A paused one can still go on,
 * unless MnM gave up on it. When nothing is written for a week it no longer counts, except while it waits for a limit to end.
 */
export async function running(t3 = t3Async) {
  let logs = [];
  try { logs = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(0, -6)); } catch {}
  for (const id of logs) {
    const events = jsonLines(readText(runFile(id)));
    if (events.some((e) => e.type === "end") || Date.now() - Math.max(fs.statSync(runFile(id)).mtimeMs, waitsUntil(events)) > 7 * DAY) continue;
    const runId = events.find((e) => e.type === "start")?.runId;
    try {
      const said = parseJson(await t3(["workflow", "show", String(runId), "--json"]));
      if (["completed", "stopped", "skipped", "cancelled"].includes(said?.run?.status)) continue;
      if (said?.run?.status === "paused" && gaveUp(events)) continue;
    } catch {}
    return true;
  }
  return false;
}

/** When the T3 Code that is open now was started, in ms. 0: none is open. Null: nobody can tell. */
function openSince() {
  const now = readJson(path.join(t3Home(), "userdata/server-runtime.json"));
  if (!Number.isInteger(now?.pid)) return null;
  try { process.kill(now.pid, 0); } catch (e) { if (e.code !== "EPERM") return 0; }
  return Date.parse(now.startedAt) || null;
}

/**
 * May the workflow in T3 Code's folder change now? A run keeps the version it started with (mnm/computer/versions.mjs), so one that is going on isn't in
 * the way. Only while its own code is at work, such as a project's tests, because T3 Code would start that again. The rest of an update never waits.
 */
export async function inTheWay(t3 = t3Async) {
  if (openSince() === 0 || workflowsOn() === false) return false; // nothing runs at all
  return (await atWork(t3)) ?? running(t3);
}

// ---- installing it

/** Held by a process that is gone, or for a day (Windows hands out process ids again), it no longer counts. */
export function locked() {
  const held = readJson(lockFile());
  if (!held || Date.now() - held.at > DAY) return false;
  try { process.kill(held.pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
/** Keeps two updates, or an update and a setup by hand, from doing the same work at once. */
export function lock() {
  if (locked()) return false;
  fs.mkdirSync(home(), { recursive: true });
  fs.rmSync(lockFile(), { force: true });
  try { fs.writeFileSync(lockFile(), JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: "wx" }); return true; } catch { return false; }
}

export const unlock = () => fs.rmSync(lockFile(), { force: true });

// ---- the one part that waits. When T3 Code's workflows change it starts again each step of a run that takes longer than 15 seconds, such as a
// ---- project's tests. So an update puts in everything else at once (app, server, panel, skill) and writes down that the workflow is owed.
// ---- Until it goes in, a new run gets the old workflow, whole and with its own helpers, and keeps it after (mnm/computer/versions.mjs).

const owedFile = () => at("workflow-next.json");
/** { commit, at } while the workflow of the installed app still has to go into T3 Code's folder, else null. */
export const owed = () => readJson(owedFile());
/** Writes down that the workflow of `commit` is owed, or with null that nothing is. */
export function owe(commit) {
  if (!commit) return fs.rmSync(owedFile(), { force: true });
  fs.mkdirSync(home(), { recursive: true });
  fs.writeFileSync(owedFile(), JSON.stringify({ commit, at: new Date().toISOString() }));
}
/** The plain line for people while it is owed. */
export const owedNote = () => (owed() ? "MnM's job engine part follows by itself when the tests that are running now end." : null);

const cli = (app, ...args) => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, [path.join(app, "swarm/cli.mjs"), ...args], { cwd: home(), stdio: "ignore", windowsHide: true });
  p.on("error", reject);
  p.on("exit", (code) => (code ? reject(new Error(`mnm swarm ${args[0]} exited with ${code}`)) : resolve()));
});

/** Puts the owed workflow in, from the installed app, once no run's own code is at work. True when it went in. A failure is tried again next time. */
export async function land({ t3 = t3Async, put = () => cli(at("app"), "install") } = {}) {
  if (!owed() || locked() || await inTheWay(t3)) return false;
  if (!lock()) return false;
  try {
    if (!owed()) return false;
    await put();
    owe(null);
    return true;
  } finally { unlock(); }
}

const runSetup = (src, sha) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(src, "swarm/cli.mjs"), "setup"], {
    cwd: src, env: { ...process.env, MNM_UPDATE: sha }, stdio: ["ignore", "inherit", "inherit"], windowsHide: true, timeout: HOUR,
  });
  p.on("error", (e) => { console.error(e.message); resolve(1); });
  p.on("exit", (code) => resolve(code ?? 1));
});

/** Gets exactly this commit and runs its own setup, which keeps the old version until the new one works. Returns the exit code. */
export async function install(sha, { from, setup = runSetup } = {}) {
  if (!SHA.test(sha)) throw new Error("Not a commit");
  if (!lock()) { console.log("Another update is under way."); return BUSY; }
  const repo = repoOf(installed()), src = at("update"), clean = () => fs.rmSync(src, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  let code = 1;
  try {
    clean();
    fs.mkdirSync(src, { recursive: true });
    await git(src, "init", "--quiet");
    // git signs in with what this computer already has, the GitHub CLI as well for a private repo, and never waits for somebody to type.
    const sign = ["-c", "credential.interactive=false", ...(repo === REPO ? [] : ["-c", "credential.https://github.com.helper=!gh auth git-credential"])];
    await git(src, ...sign, "-c", "core.longpaths=true", "fetch", "--quiet", "--depth", "1", from ?? `https://github.com/${repo}.git`, sha);
    await git(src, "-c", "core.longpaths=true", "-c", "core.autocrlf=false", "checkout", "--quiet", "--detach", sha);
    code = await setup(src, sha);
  } catch (e) { console.error(`mnm swarm: ${e.message}`); }
  try {
    if (code && code !== BUSY) {
      const old = readJson(failFile());
      fs.writeFileSync(failFile(), JSON.stringify({ sha, tries: old?.sha === sha ? old.tries + 1 : 1, at: new Date().toISOString() }));
    }
    clean();
  } catch {} finally { unlock(); }
  return code;
}

/** After a setup that worked, what failed before no longer matters. */
export const settled = () => fs.rmSync(failFile(), { force: true });

// ---- the panel inside T3 Code. T3 Code reloads its window as soon as index.html in its frontend changes (a reload, not a
// ---- restart: its server, its chats and MnM's jobs go on). So an update keeps the new one aside until nobody can be typing:
// ---- the panel asks for it when the user pauses (autoshow.ts), or T3 Code is closed or has only just opened.

export const aside = () => at("t3-next");
const ready = () => exists(aside(), "index.html");
/** A new panel waits to be put in place. */
export const waiting = ready;
const shownFile = () => at("t3-shown.json");
/** Puts the new panel in T3 Code's frontend folder, if one is waiting. */
export function showPanel() {
  const t3code = readJson(at("t3-panel.json"))?.t3code;
  if (!ready() || !t3code) return false;
  const dist = path.join(t3code, "apps/web/dist"), index = path.join(aside(), "index.html"), dest = path.join(dist, "index.html");
  // index.html last with a fresh mtime: T3 Code watches it to reload, and copyFileSync preserves an older mtime on Windows.
  fs.cpSync(aside(), dist, { recursive: true, filter: (f) => f !== index });
  for (const f of fs.readdirSync(dist, { recursive: true, withFileTypes: true })) {
    const file = path.join(f.parentPath, f.name);
    if (f.isFile() && file !== dest && !exists(aside(), path.relative(dist, file))) fs.rmSync(file, { force: true });
  }
  fs.writeFileSync(dest, fs.readFileSync(index));
  fs.rmSync(aside(), { recursive: true, force: true, maxRetries: 5 });
  fs.writeFileSync(shownFile(), JSON.stringify({ at: Date.now() }));
  return true;
}

/** Now, when nobody can be typing in T3 Code: it is closed, or doesn't use this frontend (`watched` false). Else the panel does it. */
export const showSafely = (watched) => (!watched || openSince() === 0 ? showPanel() : false);

/**
 * Did T3 Code's window load again since the last new panel went in? Its own log has a "dom-ready" for each load.
 * Null: no panel went in, or there is no log to tell.
 */
export function reloadSeen() {
  const shown = readJson(shownFile())?.at;
  if (!Number.isFinite(shown)) return null;
  let text;
  try {
    const file = path.join(t3Home(), "userdata/logs/renderer-history.ndjson"), size = fs.statSync(file).size, fd = fs.openSync(file, "r");
    try { const buf = Buffer.alloc(Math.min(size, 1 << 20)); fs.readSync(fd, buf, 0, buf.length, size - buf.length); text = buf.toString("utf8"); } finally { fs.closeSync(fd); }
  } catch { return null; }
  return jsonLines(text).some((e) => e.event === "dom-ready" && e.surface === "main" && e.timestampUnixMs >= shown);
}

/** T3 Code was closed and opened again since a new panel is waiting, but nobody saw it close. Then this is the moment to show it. */
export const reopened = () => ready() && openSince() > fs.statSync(path.join(aside(), "index.html")).mtimeMs;

/** The one line the panel shows about updates, or null. */
export function news({ old = false } = {}) {
  // A panel from before autoshow.ts only offers its button when it reads "Restart T3 Code".
  if (ready()) return old ? "MnM was updated. Restart T3 Code (close it and open it again) to see the new panel." : "MnM was updated. The new panel comes in by itself as soon as you pause, without a restart.";
  return readJson(failFile())?.tries >= TRIES ? `An update didn't install. Run this in a terminal: ${setupOf(repoOf(installed()))}` : null;
}

// ---- what the panel shows, and its buttons

let seen = null; // what the last look at GitHub said
let installing = false;
const sayNo = (message) => { throw Object.assign(new Error(message), { status: 409 }); };
/** Only the installed copy updates itself. Started from a checkout, the server is somebody's work in progress. */
const isInstalled = () => { try { return fs.realpathSync(fileURLToPath(new URL("../", import.meta.url))) === fs.realpathSync(at("app/swarm")); } catch { return false; } };

/** `check`, and remembers the answer for the panel. Installs nothing. */
export async function ask(options = {}) {
  const have = options.have ?? installed(), found = await check({ ...options, have });
  seen = { ...found, commit: have?.commit, at: Date.now() };
  return found;
}

/** What is installed and what is known about a newer one. Asks nobody, so `current` and `newer` can both be unknown. */
export function state() {
  const have = installed(), commit = SHA.test(have?.commit ?? "") ? have.commit : null;
  // After a day, "up to date" is only a memory.
  const last = commit && seen?.commit === commit && Date.now() - seen.at < DAY ? seen : null;
  return {
    commit, installedAt: have ? fs.statSync(record()).mtime.toISOString() : null, clean: have?.clean !== false, installing,
    current: !!last?.current, newer: last?.sha ?? null, why: last?.why ?? null, failed: !!last?.sha && readJson(failFile())?.sha === last.sha,
    ...(!commit && { fix: setupOf(repoOf(have)) }),
  };
}

/** Installs it in a process of its own, because this server is replaced on the way. `done` gets the exit code, or null when it didn't start. */
function begin(sha, done = () => {}) {
  installing = true;
  const over = (code) => { installing = false; done(code); };
  try {
    const log = fs.openSync(logFile(), "w");
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), sha], { cwd: home(), detached: true, stdio: ["ignore", log, log], windowsHide: true });
    fs.closeSync(log);
    p.unref();
    p.on("error", () => over(null));
    p.on("exit", over);
  } catch { over(null); }
}

/** "Update now". Setup looks once more before it replaces anything. */
export async function updateNow({ look = () => ask({ again: true }), go = begin, mine = isInstalled } = {}) {
  if (!mine()) sayNo("This MnM runs from a folder of its own, so it doesn't update itself.");
  if (installing || locked()) sayNo("MnM is busy with an update or a report. Try again in a few minutes.");
  const { sha, why } = await look();
  if (!sha) sayNo(why);
  go(sha);
}

// ---- when

/**
 * For the server: looks soon after the start, then every hour, and installs what it finds at once, also while a job runs its tests.
 * Every minute it sees whether an owed workflow can go in.
 */
export function watchForUpdates() {
  if (!isInstalled()) return;
  const later = (ms) => setTimeout(look, ms).unref();
  async function look() {
    try {
      if (loadConfig().autoUpdate && !installing && !locked()) {
        const { sha } = await ask();
        if (sha) return begin(sha, (code) => later(code === BUSY ? 5 * MINUTE : HOUR));
      }
    } catch {} // offline, or GitHub is busy: the next look is soon enough
    later(HOUR);
  }
  later(MINUTE / 4);
  let landing = false;
  setInterval(async () => {
    if (landing || installing) return;
    landing = true;
    try { await land(); } catch {} finally { landing = false; }
  }, MINUTE).unref();
}

/** mnm swarm update [--check] */
export async function update(args) {
  const odd = args.find((a) => a !== "--check");
  if (odd) throw new Error(`update only knows --check, so nothing was changed. It doesn't know "${odd}".`);
  const { sha, why } = await check({ again: true });
  console.log(sha ? `${why} (${sha.slice(0, 7)})` : why);
  if (args.includes("--check")) return;
  if (!sha) { if (owed()) console.log((await land()) ? "MnM's job engine part went in." : owedNote()); return; }
  if (locked()) return console.log("Another update is under way already.");
  const code = await install(sha);
  if (code === BUSY) { console.log("MnM is busy with another update or its panel, so nothing was changed. Run this again in a few minutes."); process.exitCode = 1; return; }
  if (code) throw new Error("The update didn't install. The version you had is still there.");
  console.log(`MNM UPDATED TO ${sha.slice(0, 7)}. ${news() ?? ""}`.trim());
  if (owedNote()) console.log(owedNote());
}

const oldCli = (app, ...args) => execFileSync(process.execPath, [path.join(app, "swarm/cli.mjs"), ...args], { cwd: home(), stdio: ["ignore", "inherit", "inherit"], windowsHide: true });

/**
 * Puts a new version in the place of the old one, and the old one back when anything goes wrong.
 * The workflow goes first, or the note that it is owed: cut off halfway, the app folder still names the old commit, so the next look tries again.
 */
export async function swap(app, { fill, workflow, run = oldCli }) {
  const next = `${app}-next`, old = `${app}-old`, gone = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (!exists(app) && exists(old)) await move(old, app); // cut off right between the two moves
  gone(next); gone(old);
  fill(next);
  const had = exists(app, "swarm/cli.mjs");
  let back;
  try {
    back = await workflow();
    if (exists(app)) await move(app, old);
    await move(next, app);
    run(app, "ui", "--background"); // from its new home: the folder this runs from may be gone tomorrow
  } catch (e) {
    if (exists(old)) { gone(app); await move(old, app); }
    const again = typeof back === "function" ? () => back() : () => run(app, "install");
    if (had) for (const f of [again, () => run(app, "ui", "--background")]) try { f(); } catch {}
    throw e;
  } finally { try { gone(next); gone(old); } catch {} }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await install(process.argv[2] ?? "");
