// Shared tasks in git refs on the project's remote, one ref for each. Of two changes at the same moment the remote takes one, and the other is told.
// Never a branch, so nobody sees them in their list of branches and nothing of them gets into the project's files.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { parseJson, readJson } from "../basics/files.mjs";
import { scrub } from "../basics/scrub.mjs";
import { git } from "../basics/shell.mjs";
import { away, fail, linesOf, must, run } from "./gitrun.mjs";
import { hasKey, withoutKeys } from "./private.mjs";
import { ID, isBranch, line, newId, parse, post, spec, TaskError } from "./task.mjs";

const THERE = "refs/mnm/", HERE = "refs/mnm/theirs/"; // on the remote, and what this computer last saw of it
const ME = ["-c", "user.name=MnM", "-c", "user.email=mnm@localhost"];
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const hash = (s, n = 12) => crypto.createHash("sha256").update(s).digest("hex").slice(0, n);

// ---- what this computer keeps for itself

export const own = (...at) => path.join(home(), "tasks", ...at);
/** All or nothing: whoever reads it at the same moment gets the old one or the new one. */
export function save(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  for (let i = 0; ; i++) try { return fs.renameSync(tmp, file); } catch (e) { // Windows says no while somebody reads it
    if (i > 40) { fs.rmSync(tmp, { force: true }); throw e; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  }
}

const whoFile = () => path.join(home(), "who.json");
/** For who has no name in git: at least not the same for everybody. */
const unnamed = (id) => `Person ${id.slice(0, 4)}`;
export const hasName = ({ id, name }) => name !== unnamed(id);
const valid = (w) => (typeof w?.id === "string" && /^[a-f0-9]{12}$/.test(w.id) ? { id: w.id, name: line(w.name, 40) || "somebody" } : null);
/** Who this MnM is to the others: a random number, and a name to show. */
export function me() {
  const there = valid(readJson(whoFile()));
  if (there) return there;
  let name = "";
  try { name = execFileSync("git", ["config", "user.name"], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }); } catch {}
  const id = crypto.randomBytes(6).toString("hex"), mine = { id, name: line(name, 40) || unnamed(id) }, tmp = `${whoFile()}.${process.pid}.${mine.id}`;
  fs.mkdirSync(home(), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(mine));
  try { fs.linkSync(tmp, whoFile()); } catch { if (!valid(readJson(whoFile()))) save(whoFile(), mine); } // a link is never put over what another program just wrote
  fs.rmSync(tmp, { force: true });
  return valid(readJson(whoFile())) ?? mine;
}
export function setMe(name) {
  if (!line(name, 40)) throw new TaskError("bad", "A name needs some letters.");
  const w = { ...me(), name: line(name, 40) };
  save(whoFile(), w);
  return w;
}

// ---- the remote

const named = async (root) => (await git(root, "remote")).split(/\r?\n/).filter((r) => r && !r.startsWith("-"));
/** [{ name, url }], without keys. */
export const remotes = async (root) => Promise.all((await named(root)).map(async (name) => ({ name, url: line(scrub(await git(root, "config", "--get", `remote.${name}.url`).catch(() => "")), 120) })));
/** Never guessed: of several, one may be public. */
export async function remoteOf(root) {
  const all = await named(root), set = await git(root, "config", "mnm.remote").catch(() => "");
  if (set && all.includes(set)) return set;
  if (all.length === 1 && !set) return all[0];
  if (!all.length) throw new TaskError("remote", "This project has no remote, so there is nobody to share tasks with. Add one first: git remote add origin <address>.");
  const list = (await remotes(root)).map((r) => `${r.name} (${r.url})`);
  throw new TaskError("remote", `${set ? `The remote "${line(set, 60)}" isn't there any more.` : "This project has several remotes."} Say which one shares the tasks, since everyone who can read it can read them: swarm tasks use <remote>. There is: ${list.join(", ")}.`);
}
export async function useRemote(root, name) {
  const all = await named(root);
  if (!all.includes(name)) throw new TaskError("remote", `There is no remote "${line(name, 60)}". There is: ${all.join(", ") || "none"}.`);
  await git(root, "config", "mnm.remote", name);
  for (const ref of linesOf(await run(root, ["for-each-ref", "--format=%(refname)", HERE]))) await run(root, ["update-ref", "-d", ref]); // what the other one said
  return name;
}

const down = (remote, r) => fail(r, `The remote "${remote}" can't be reached, so nothing was changed. Try again later`, "down");
/** Gets these refs. Two programs of one computer may want the same at once: then one of them has to try again. `some` is content with what came through. */
export async function bring(root, specs, { prune = false, some = false, more = [], timeout } = {}) {
  const remote = await remoteOf(root);
  for (let i = 0; ; i++) {
    const r = await run(root, ["fetch", "-q", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--no-filter", "--refmap=", ...(prune ? ["--prune"] : []), ...more, remote, ...specs], { net: true, timeout });
    if (r.code === 0) return remote;
    if (r.late) down(remote, r);
    const there = await run(root, ["ls-remote", "-q", remote, `${THERE}none`], { net: true, timeout: 60000 });
    if (there.code !== 0) down(remote, there);
    if (i >= 4) { if (some) return remote; fail(r, `Git couldn't fetch from "${remote}"`); }
    await nap(40 + Math.random() * 160 * (i + 1));
  }
}
/** The commits these refs are at on the remote, now: { ref: commit }. One that isn't there is left out. */
export async function heads(root, ...refs) {
  const remote = await remoteOf(root), r = await run(root, ["ls-remote", "-q", remote, ...refs], { net: true, timeout: 60000 });
  if (r.code !== 0) down(remote, r);
  return Object.fromEntries(linesOf(r).map((l) => l.split("\t").reverse()).filter(([ref]) => refs.includes(ref)));
}
export const tipOf = async (root, ref) => linesOf(await run(root, ["rev-parse", "-q", "--verify", ref]))[0] ?? "";

/** The branch that work goes into when nobody says so: the remote's main one, or else the one checked out here. */
export async function mainBranch(root) {
  const remote = await remoteOf(root), r = await run(root, ["ls-remote", "-q", "--symref", remote, "HEAD"], { net: true, timeout: 60000 });
  if (r.code !== 0) down(remote, r);
  return /^ref: refs\/heads\/(\S+)\tHEAD$/m.exec(r.out.toString("utf8"))?.[1] ?? linesOf(await run(root, ["symbolic-ref", "-q", "--short", "HEAD"]))[0] ?? "main";
}

// ---- reading

const BIG = 600000, ALL = 50e6, COUNT = 2000;
/** The texts of these files, by the name in `wanted`: [[key, "<commit>:<file>"]]. What is missing, no file or too big is left out. */
async function texts(root, wanted) {
  if (!wanted.length) return new Map();
  const about = linesOf(await run(root, ["cat-file", "--batch-check=%(objecttype) %(objectsize)"], { input: wanted.map(([, at]) => `${at}\n`).join("") }));
  let sum = 0;
  const good = wanted.filter((_, i) => { const [type, size] = (about[i] ?? "").split(" "); return type === "blob" && Number(size) <= BIG && (sum += Number(size)) <= ALL; });
  const { out } = await run(root, ["cat-file", "--batch=%(objectsize)"], { input: good.map(([, at]) => `${at}\n`).join("") }), found = new Map();
  let at = 0;
  for (const [key] of good) {
    const end = out.indexOf(10, at), size = Number(out.subarray(at, end).toString());
    if (end < 0 || !Number.isInteger(size)) break;
    found.set(key, out.subarray(end + 1, end + 1 + size).toString("utf8"));
    at = end + size + 2;
  }
  return found;
}

/** When this computer first saw each claim as it is now. `whole`: these are all tasks, so the others can be forgotten. */
async function firstSeen(root, tasks, whole) {
  const file = own(`seen-${hash(path.resolve(root, await git(root, "rev-parse", "--git-common-dir")))}.json`), old = readJson(file) ?? {}, now = Date.now(), is = {};
  for (const t of tasks) if (t.claim) {
    const claim = hash(JSON.stringify(t.claim)), was = Object.hasOwn(old, t.id) ? old[t.id] : null;
    is[t.id] = was?.claim === claim && was.at <= now ? was : { claim, at: now };
  }
  const next = whole ? is : { ...old, ...is };
  if (JSON.stringify(next) !== JSON.stringify(old)) save(file, next);
  return (t) => is[t.id]?.at ?? null;
}

/** Gets all tasks and the room at once. After it `all`, `read` and `room` can do without the network: { fetch: false }. */
export const sync = (root) => bring(root, [`+${THERE}tasks/*:${HERE}tasks/*`, `+${THERE}room*:${HERE}room*`], { prune: true, some: true });

/** Every task, newest first: [{ task, since }]. What isn't one as we write them is skipped. */
export async function all(root, { fetch = true } = {}) {
  if (fetch) await sync(root);
  const refs = linesOf(await run(root, ["for-each-ref", "--sort=-committerdate", `--count=${COUNT}`, "--format=%(objectname) %(refname)", `${HERE}tasks/`])).map((l) => l.split(" "));
  const wanted = refs.map(([at, ref]) => [ref.slice(HERE.length + 6), `${at}:task.json`]).filter(([id]) => ID.test(id));
  const tasks = [...await texts(root, wanted)].map(([id, text]) => parse(text, id)).filter(Boolean).sort((a, b) => (a.at < b.at ? 1 : -1));
  const since = await firstSeen(root, tasks, true);
  return tasks.map((task) => ({ task, since: since(task) }));
}

const spotOf = (id) => (typeof id === "string" && ID.test(id) ? { there: `${THERE}tasks/${id}`, here: `${HERE}tasks/${id}`, file: "task.json" } : gone(id));
const gone = (id) => { throw new TaskError("none", `There is no task ${line(String(id ?? ""), 20)}.`); };
const ROOM = { there: `${THERE}room`, here: `${HERE}room`, file: "room.json" };
/** With a star, a ref that isn't there is no error, so an error always means the network. */
const fetchSpot = (root, s) => bring(root, [`+${s.there}*:${s.here}*`], { prune: true });
const textAt = async (root, s, commit) => (commit ? (await texts(root, [["", `${commit}:${s.file}`]])).get("") ?? "" : "");

async function taskAt(root, id, commit) {
  if (!commit) gone(id);
  const task = parse(await textAt(root, spotOf(id), commit), id);
  if (!task) throw new TaskError("none", `Task ${id} can't be read. Somebody wrote it in another way than MnM does.`);
  return { task, since: (await firstSeen(root, [task]))(task) };
}
export async function read(root, id, { fetch = true } = {}) {
  const s = spotOf(id);
  if (fetch) await fetchSpot(root, s);
  return taskAt(root, id, await tipOf(root, s.here));
}

// ---- writing

const contains = async (root, commit, tip) => commit === tip || (await run(root, ["merge-base", "--is-ancestor", commit, tip])).code === 0;
/** Read from one address and written to another? Then writing says nothing about what the others see. */
const twoPlaces = async (root, remote) => (await git(root, "remote", "get-url", remote)) !== (await git(root, "remote", "get-url", "--push", remote));

/**
 * Compare and swap. `make(old)` says what to write when the ref is at commit `old`: { text, value }, or { value } for nothing to write. It is asked
 * again each time somebody else was quicker. Whether it worked is read from the remote, never from git's words: an answer that got lost doesn't mean no.
 */
async function swap(root, s, says, make) {
  const tried = [];
  let still = 0, last;
  for (;;) {
    const remote = await fetchSpot(root, s).catch((e) => {
      if (tried.length && e.code === "down") throw away("The connection broke while this was being written, so it may have worked or not. Look at the task again before you go on.");
      throw e;
    });
    const old = await tipOf(root, s.here);
    if (old) for (const t of tried) if (await contains(root, t.commit, old)) return t.value;
    // Another push holds the ref for a moment, or this one is really refused.
    if (last && last.old === old) { if (++still >= 4) fail(last.push, `"${remote}" didn't take this, so nothing was changed`, "refused"); await nap(60 + Math.random() * 300 * still); } else still = 0;
    const { text, value } = await make(old);
    if (text === undefined) return value;
    const blob = await git({ cwd: root, input: text }, "hash-object", "-w", "--stdin"), tree = await git({ cwd: root, input: `100644 blob ${blob}\t${s.file}\n` }, "mktree");
    // Two people who write the same at the same second must not make the same commit: both would believe that they won.
    const commit = await git(root, ...ME, "commit-tree", tree, ...(old ? ["-p", old] : []), "-m", `${says}\n\n${crypto.randomBytes(12).toString("hex")}`);
    tried.push({ commit, value });
    // No hooks: the project's own are about code, and could stop or slow down a claim.
    const push = await run(root, ["push", "-q", "--no-verify", "--no-signed", "--no-follow-tags", "--recurse-submodules=no", `--force-with-lease=${s.there}:${old}`, remote, `${commit}:${s.there}`], { net: true, timeout: 60000 });
    if (push.code === 0 && !(await twoPlaces(root, remote))) {
      await run(root, ["update-ref", s.here, commit, old || "0".repeat(commit.length)]); // when somebody fetched meanwhile, theirs is newer
      return value;
    }
    last = { old, push };
  }
}

/** A long life of questions must not make a task too big to be read again: the oldest answered ones go first. */
function pack(task, id) {
  let t = task;
  const long = () => JSON.stringify(t).length > 190000;
  while (long() && t.asks.some((q) => q.answer)) { const q = t.asks.find((x) => x.answer); t = { ...t, asks: t.asks.filter((x) => x !== q) }; }
  while (long() && t.log.length > 10) t = { ...t, log: t.log.slice(5) };
  const text = JSON.stringify(t), value = parse(text, id);
  if (!value) throw new TaskError("bad", "This can't be written down in the task.");
  return { text, value };
}

/** `f(task, since)` gives the new task, or throws why not ("taken", "lost"...). The same task again: nothing is written. */
export function change(root, id, f) {
  return swap(root, spotOf(id), `MnM task ${id}`, async (old) => {
    const { task, since } = await taskAt(root, id, old), next = await f(task, since);
    return next === task ? { value: task } : pack(await withoutKeys(root, next, task), id);
  });
}

/** What was agreed to here when it was posted. Where the work starts may change later (sent back), the rest may not. */
export const asPosted = (t) => spec({ ...t, start: t.base });
export const postedHere = (id) => readJson(own("posted", `${id}.json`));

/** `base` is where `onto` is now on the remote, unless said otherwise. `onto`: the remote's main branch. */
export async function create(root, { base, onto, ...fields }) {
  if (await hasKey(root, JSON.stringify([fields.title, fields.goal, fields.check, fields.files]))) throw new TaskError("private", "There is a key or password in this task, and everyone who can read the project would see it. Take it out first.");
  onto ??= await mainBranch(root);
  if (!isBranch(onto)) throw new TaskError("bad", `"${line(String(onto), 80)}" is no branch name that can be used here.`);
  if (base) base = await must(root, ["rev-parse", "-q", "--verify", "--end-of-options", `${base}^{commit}`]);
  else base = (await heads(root, `refs/heads/${onto}`))[`refs/heads/${onto}`];
  if (!base) throw new TaskError("bad", `There is no branch "${onto}" on the remote. Push it first, or name another one with --onto.`);
  for (;;) {
    const id = newId(), task = post(me(), { ...fields, base, onto, id }), file = own("posted", `${id}.json`);
    save(file, { id, spec: asPosted(task), at: task.at }); // before it is out: if the answer gets lost, it is still ours
    try {
      const made = await swap(root, spotOf(id), `MnM task ${id}`, (old) => { if (old) throw new TaskError("again", ""); return pack(task, id); });
      return made;
    } catch (e) {
      if (e.code !== "down") fs.rmSync(file, { force: true });
      if (e.code !== "again") throw e;
    }
  }
}

// ---- the chat room of the project

const NAME = /^[A-Za-z0-9][\w.-]{0,63}$/, WHO = /^[a-f0-9]{12}$/, TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const text = (v, re) => typeof v === "string" && re.test(v);
const address = (v) => (text(v, /^https:\/\/([\w-]+\.)*(discord\.com|slack\.com)\/[\w./?=&%-]{1,300}$/) ? v : "");
/** Which tag of the room stands for which state, by id, so that people may name them as they like. */
const tagsIn = (v) => { const t = ["open", "taken", "handed", "merged", "stopped"].filter((s) => text(v?.[s], /^\d{1,20}$/)).map((s) => [s, v[s]]); return t.length ? { tags: Object.fromEntries(t) } : {}; };
/** `bots`: whose MnM has a bot here, by id. `room` is null while somebody makes it (`making`). Null for what isn't one as we write them. */
function asRoom(r) {
  if (r?.v !== 1 || !["discord", "slack"].includes(r.chat) || !text(r.server, NAME)) return null;
  const m = r.making, until = text(m?.until, TIME) ? Date.parse(m.until) : NaN, by = text(m?.by?.id, WHO) ? { id: m.by.id, name: line(m.by.name, 40) || "somebody" } : null;
  // Nobody needs more than some minutes. A time far away comes from a clock that is wrong, and must not keep the others waiting.
  const making = by && until < Date.now() + 10 * 60000 ? { by, until: m.until } : null, id = text(r.room, NAME) ? r.room : null;
  return id || making ? { v: 1, chat: r.chat, server: r.server, serverName: line(r.serverName, 100), room: id, url: address(r.url), ...tagsIn(r.tags), making, bots: Array.isArray(r.bots) ? [...new Set(r.bots.filter((x) => text(x, WHO)))].slice(-50) : [], at: text(r.at, TIME) ? r.at : null } : null;
}
const roomAt = async (root, commit) => asRoom(parseJson(await textAt(root, ROOM, commit)));
/** { v, chat, server, serverName, room, url, making: { by, until } | null, bots, at }, or null when the project has none. */
export async function room(root, { fetch = true } = {}) {
  if (fetch) await fetchSpot(root, ROOM);
  return roomAt(root, await tipOf(root, ROOM.here));
}
/** `f(room)` gives the new room, null to take it away, or the same one to leave it. It is asked again when somebody else was quicker, and may throw. */
export const changeRoom = (root, f) => swap(root, ROOM, "MnM room", async (old) => {
  const now = await roomAt(root, old), next = await f(now);
  if (next === now) return { value: now };
  const value = next && asRoom({ at: new Date().toISOString(), ...next, v: 1 });
  if (next && !value) throw new TaskError("bad", "This is no chat room that can be written down.");
  return { text: JSON.stringify(value ?? { v: 1 }), value };
});

/** Which project this is, the same for everybody whether they use https or ssh: a short code of the remote's address, without names and keys. */
export async function marker(root) {
  const url = await git(root, "remote", "get-url", await remoteOf(root));
  const m = /^(?:[a-z+]+:\/\/)?(?:[^@/]*@)?([\w.-]+\.[a-z]+)(?::\d+(?=\/))?[:/]+(.+)$/i.exec(url);
  return hash((m ? `${m[1]}/${m[2]}` : url.replace(/\\/g, "/")).replace(/\/+$/, "").replace(/\.git$/i, "").toLowerCase());
}
