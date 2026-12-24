// Finished work of a shared task: it comes back as a branch, is tried on the computer of who posted the task, merged with what is there now, and goes in when they say so.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dodges, excused, touched } from "../checks/gates.mjs";
import { home } from "../basics/config.mjs";
import { parseJson, readJson, readText } from "../basics/files.mjs";
import { scrub } from "../basics/scrub.mjs";
import { exec, fail, linesOf, must, reason, run, within } from "./gitrun.mjs";
import { asPosted, bring, change, heads, me, own, postedHere, read, remoteOf, save, tipOf } from "./refs.mjs";
import { inWork } from "./private.mjs";
import { codeOf, myKey, sign, signedBy } from "./sign.mjs";
import { allows, hand, line, merged, TaskError, undone, workBranch, words } from "./task.mjs";

const LONG = 10 * 60000; // letting work in runs the project's own hooks, and those may run tests
const head = (branch) => `refs/heads/${branch}`;
const spots = (t) => ({ onto: `refs/mnm/theirs/onto/${t.id}`, work: `refs/mnm/theirs/work/${t.id}`, merge: `refs/mnm/theirs/merge/${t.id}` });
const names = (r) => r.out.toString("utf8").split("\0").filter(Boolean);
/** The project may tell git not to show a submodule that points to something else. Here it always shows. */
const ALL = "--ignore-submodules=none";
/** Every name that is changed, also the old one of a file that was moved. */
const changed = async (root, from, to) => { const r = await run(root, ["diff", "--name-only", "-z", "--no-renames", ALL, from, to]); return r.code === 0 ? names(r) : fail(r, "Git couldn't compare the files"); };
const some = (list) => `${list.slice(0, 5).map((f) => line(f, 100)).join(", ")}${list.length > 5 ? ` and ${list.length - 5} more` : ""}`;

/** Gets the branch the work goes into, as it is on the remote now. Its commit. */
async function ontoNow(root, t) {
  const at = spots(t).onto;
  if (!(await heads(root, head(t.onto)))[head(t.onto)]) throw new TaskError("bad", `The branch "${t.onto}" isn't on the remote any more.`);
  await bring(root, [`+${head(t.onto)}:${at}`]);
  return tipOf(root, at);
}
/** For a clone that holds only the newest commits. */
const deeper = (root, t) => () => bring(root, [`+${head(t.onto)}:${spots(t).onto}`], { more: ["--unshallow"], timeout: LONG });

/** The work as one commit on what the branch had when it began, so that nothing it took back on the way (a key, a big file) gets into the project's history. The same work gives the same commit. */
async function squashed(root, t, from, at) {
  const [name, mail, when] = names(await run(root, ["log", "-1", "--format=%an%x00%ae%x00%aI", at])).map((x) => x.trim());
  const as = (n, m) => ({ GIT_AUTHOR_NAME: n, GIT_AUTHOR_EMAIL: m, GIT_AUTHOR_DATE: when, GIT_COMMITTER_NAME: n, GIT_COMMITTER_EMAIL: m, GIT_COMMITTER_DATE: when });
  const args = ["commit-tree", `${at}^{tree}`, "-p", from, "-m", `${t.title}\n\nTask ${t.id}`], r = await run(root, args, { env: as(name || "MnM", mail || "mnm@localhost") });
  return r.code === 0 ? linesOf(r)[0] : must(root, args, { env: as("MnM", "mnm@localhost") });
}

/** The files that Git LFS keeps apart go up first: its own hook would do that, and hooks don't run for a work branch. */
async function bigFiles(root, remote, work) {
  const uses = await run(root, ["grep", "-q", "-E", "filter=lfs", work, "--", ":(glob)**/.gitattributes"]);
  if (uses.code !== 0 || (await run(root, ["lfs", "version"])).code !== 0) return;
  const r = await run(root, ["lfs", "push", "--all", remote, work], { net: true, timeout: LONG }); // without --all it sends nothing for a commit that has no branch
  if (r.code !== 0) fail(r, `The big files (Git LFS) couldn't be sent to "${remote}", so nothing was handed in`, "refused");
}

/**
 * Hands work in: pushes it to a branch of its own and says so in the task. `n`: the number of the claim it was done under. Nothing with a key in it is pushed.
 * `look({ task, from, commit })`: has the last word before it goes out, and gives why not, or "".
 */
export async function done(root, id, { commit = "HEAD", text = "", n, look } = {}) {
  const who = me(), { task: t } = await read(root, id);
  const found = await run(root, ["rev-parse", "-q", "--verify", "--end-of-options", `${commit}^{commit}`]), at = linesOf(found)[0];
  if (found.code !== 0 || !at) throw new TaskError("bad", `There is no commit "${line(String(commit), 80)}" here.`);
  hand(t, who, { n, commit: at }); // says no before anything is pushed
  const tip = await ontoNow(root, t);
  if (!(await within(root, t.base, at, deeper(root, t)))) throw new TaskError("bad", `This commit doesn't go on from ${t.base.slice(0, 10)}, where the task starts. Make the change on top of that one.`);
  // What the others did meanwhile, and was merged in, isn't this work's.
  const both = linesOf(await run(root, ["merge-base", tip, at]))[0], from = both && await within(root, t.base, both) ? both : t.base, files = await changed(root, from, at);
  if (!files.length) throw new TaskError("bad", "There is no work in this commit yet: nothing is changed. Commit your changes first.");
  if (t.start !== t.base && !(await changed(root, t.start, at)).length) throw new TaskError("bad", "This is the work that was sent back, without any change.");
  const outside = files.filter((f) => !allows(t, f));
  if (outside.length) throw new TaskError("files", `This task only allows changes in ${some(t.files)}. The work also changes ${some(outside)}. Take that out, or ask who posted the task.`);
  const secret = await inWork(root, from, at), other = secret.length ? "" : await look?.({ task: t, from, commit: at });
  if (secret.length || other) throw new TaskError("private", `Nothing was sent. ${secret.length ? `${some(secret)}. Take that out, and hand it in again.` : other}`);
  const work = await squashed(root, t, from, at), num = t.claim.n, proof = sign({ id, n: num, commit: work });
  save(madeFile(id), [...made(id), work].slice(-50));
  const branch = workBranch(id, num), old = (await heads(root, head(branch)))[head(branch)] ?? "";
  if (old !== work) {
    const remote = await remoteOf(root);
    await bigFiles(root, remote, work);
    const r = await run(root, ["push", "-q", "--no-verify", "--no-follow-tags", `--force-with-lease=${head(branch)}:${old}`, remote, `${work}:${head(branch)}`], { net: true, timeout: LONG });
    if (r.code !== 0 && (await heads(root, head(branch)))[head(branch)] !== work) fail(r, `The work couldn't be pushed to "${remote}", so nothing was handed in`, "refused");
  }
  text ||= (await run(root, ["log", "-1", "--format=%s", at])).out.toString("utf8");
  return change(root, id, (now) => (now.state === "handed" && now.result.commit === work && now.result.by.id === who.id ? now : hand(now, who, { n: num, commit: work, ...proof, text: words(scrub(text, root), 1500) })));
}

// ---- whose work may be tried here. Trying it runs their code on this computer

const madeFile = (id) => own("made", `${id}.json`), list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
/** The commits this computer handed in itself. That the entry has our name says nothing: anybody can write it. */
const made = (id) => list(readJson(madeFile(id)));
const trustFile = () => own("trusted.json"), once = (t) => `${t.id} ${t.result.n} ${t.result.commit}`;
/** { keys: [{ key, who, seen }], whose work is always fine, or with `seen` only known: nobody said yes to it for good; once: single pieces of work that were agreed to }. */
const yeses = () => { const y = readJson(trustFile()); return { keys: Array.isArray(y?.keys) ? y.keys.filter((k) => typeof k?.key === "string" && typeof k.who === "string") : [], once: list(y?.once) }; };
/** The keys that go with this MnM's id, as far as somebody said so here. Our own is always known. */
const keysOf = (id) => [...yeses().keys.filter((k) => k.who === id).map((k) => k.key), ...(id === me().id ? [myKey()] : [])];
/** Is this work under the name of somebody whose key is known here, without being signed with it? */
export const forged = (t) => { const keys = keysOf(t.result.by.id); return !made(t.id).includes(t.result.commit) && keys.length > 0 && !keys.includes(signedBy(t)); };
const genuine = (t) => { if (forged(t)) throw new TaskError("forged", `CAREFUL: this work carries the name of ${t.result.by.name}, but not their signature${signedBy(t) ? `: it is signed with another key, ${codeOf(signedBy(t))}` : ""}. Somebody else may have made it, so it isn't run. Ask ${t.result.by.name} before you do anything with it.`); };
/** May the work of this task be tried without asking? Ours, this very commit agreed to, or signed with a key that the user trusts for good. */
export const trusts = (t) => !!t.result && !forged(t) && (made(t.id).includes(t.result.commit) || yeses().once.includes(once(t)) || yeses().keys.some((k) => !k.seen && k.who === t.result.by.id && k.key === signedBy(t)));
/** The user agreed to the work of this very task, as they saw it. The next work needs a new yes: a name proves nothing. */
export function trust(t) {
  genuine(t);
  if (trusts(t)) return;
  const y = yeses();
  save(trustFile(), { ...y, once: [...y.once, once(t)].slice(-200) });
}
/**
 * The yes of an MnM that works by itself (auto.mjs), to this one piece of work. The first key that comes with somebody's name is theirs from then on, so nobody else can
 * hand in under that name later. Whoever writes a task's entry can push to the project anyway. False for work that isn't signed.
 */
export function vouch(t) {
  genuine(t);
  const key = signedBy(t), who = t.result.by.id;
  if (!key && !made(t.id).includes(t.result.commit)) return false;
  if (key && !keysOf(who).length) { const y = yeses(); save(trustFile(), { ...y, keys: [...y.keys, { key, who, seen: true }] }); }
  trust(t);
  return true;
}
/** From now on everything signed with this key. Only a person decides that, who compared the key's code. `instead`: in place of the key known so far, for who set up MnM anew. */
export function trustAlways(t, { instead = false } = {}) {
  const key = signedBy(t), who = t.result.by.id;
  if (!key) throw new TaskError("bad", "This work isn't signed, so there is no key to trust.");
  if (!instead) genuine(t);
  const y = yeses();
  save(trustFile(), { ...y, keys: [...y.keys.filter((k) => k.who !== who), { key, who }] });
}

// ---- trying it

const SECRET = /TOKEN|SECRET|KEY|PASS|CREDENTIAL|_PAT$|_PWD$|_?DSN$|AUTH|COOKIE|DATABASE_URL|^T3CODE_|^MNM_CHAT/i, LOGIN = /:\/\/[^\s/@]+@/;
/** The environment without what looks like a key. Theirs is other people's code. */
export const bare = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([k, v]) => !SECRET.test(k) && !LOGIN.test(v) && k !== "NODE_TEST_CONTEXT"));
const SAY = "MNM CHECKED ";
const TRY = `import { failures, runChecks } from ${JSON.stringify(new URL("../checks/gates.mjs", import.meta.url).href)};
const { dir, how } = JSON.parse(process.argv[1]), g = await runChecks(dir, how);
process.stdout.write("\\n${SAY}" + JSON.stringify({ ok: g.ok, names: g.results.map((r) => r.name), bad: g.results.filter((r) => !r.ok).map((r) => r.name), log: failures(g).slice(0, 6000) }) + "\\n", () => process.exit(0));`;
/** The task's own check, or all that the project has. In a program of its own, because only there the keys can be taken out of the environment. */
async function tried(dir, t) {
  const how = t.check ? { only: true, real: true, extra: [{ name: "check", cmd: t.check }] } : { real: true };
  const r = await exec(process.execPath, ["--input-type=module", "-e", TRY, JSON.stringify({ dir, how })], { cwd: home(), env: bare(), timeout: 90 * 60000 });
  const said = parseJson(r.out.toString("utf8").split("\n").findLast((l) => l.startsWith(SAY))?.slice(SAY.length) ?? "");
  return said ?? { ok: false, names: [], bad: ["check"], log: `The check broke off. ${r.late ? "It took longer than 90 minutes." : r.err.slice(-1500)}` };
}

const outcome = (id) => own("checks", `${id}.json`);
/** What came out the last time, on this computer. */
export const lastCheck = (id) => readJson(outcome(id));

/** Only for a task that waits for approval, by who posted it, on the computer where they did, and as it was then: somebody could have put another command in it. */
function mayTry(t) {
  if (t.state !== "handed") throw new TaskError("bad", "No finished work is waiting for this task.");
  if (t.by.id !== me().id) throw new TaskError("not yours", `Only ${t.by.name}, who posted this task, can check and approve it.`);
  const posted = postedHere(t.id);
  if (!posted) throw new TaskError("changed", "This task wasn't posted from this computer, so nobody can tell whether it is still what you wrote. Its command isn't run.");
  if (posted.spec !== asPosted(t)) throw new TaskError("changed", "Somebody changed this task after you posted it, so its command isn't run. Stop it and post it again.");
}

/** What to look at, though it passed. `byPerson`: the part that no AI may wave through. */
async function oddities(root, tip, merge, files) {
  const flags = ["-c", "core.quotepath=off", "diff", "--no-ext-diff", "--no-textconv", "--no-color", ALL], text = async (...a) => { const r = await run(root, [...flags, ...a, tip, merge]); return r.code === 0 ? r.out.toString("utf8") : null; };
  const diff = await text("--src-prefix=a/", "--dst-prefix=b/"), status = await text("--name-status", "-M") ?? "", raw = await text("--raw", "--no-renames") ?? "";
  const pkg = async (at) => (await run(root, ["show", `${at}:package.json`])).out.toString("utf8");
  const byPerson = [], special = raw.split("\n").flatMap((l) => { const m = /^:\d+ (120000|160000) \S+ \S+ \S+\t(.+)$/.exec(l); return m ? [`${m[2]} is ${m[1] === "120000" ? "a link to another place" : "another repository inside this one"}`] : []; });
  byPerson.push(...(diff === null ? ["There is too much of it to look through"] : []), ...special,
    ...files.filter((f) => /^(\.github\/(workflows|actions)\/|\.gitlab-ci\.yml$|\.husky\/|\.githooks\/)/.test(f)).map((f) => `${f} runs by itself, on GitHub or on everybody's computer`));
  const tidy = (list) => [...new Set(list)].slice(0, 30).map((x) => line(x, 300));
  return { odd: tidy([...byPerson, ...(diff === null ? [] : [...dodges(diff, status), ...excused(diff)]), ...touched(status, await pkg(tip), await pkg(merge))]), byPerson: tidy(byPerson) };
}

/**
 * Tries finished work, together with what is in the branch now: { id, commit, merge, tip, ok, files, stat, odd, byPerson, text }. Changes nothing for anybody.
 * Work that doesn't pass is no error: ok is false, and `text` says why, its first line in one sentence. `here`: that is this computer's fault, not the work's.
 * Who asks while the same check is going on gets that one.
 */
export function check(root, id) {
  const key = `${path.resolve(root)} ${id}`;
  if (!underway.has(key)) underway.set(key, checkNow(root, id).finally(() => underway.delete(key)));
  return underway.get(key);
}
const underway = new Map();
async function checkNow(root, id) {
  const { task: t } = await read(root, id);
  mayTry(t);
  genuine(t);
  if (!trusts(t)) throw new TaskError("unknown", `Checking runs the code of ${t.result.by.name} on this computer. ${signedBy(t) ? "Nobody agreed to this work here yet." : "It isn't signed, so nobody can tell whether it is really theirs. Agree to it only when you know."}`);
  const { commit, n } = t.result, at = spots(t), branch = head(workBranch(id, n));
  const there = await heads(root, branch, head(t.onto));
  if (!there[branch]) throw new TaskError("changed", "The branch with the work isn't on the remote any more.");
  if (!there[head(t.onto)]) throw new TaskError("bad", `The branch "${t.onto}" isn't on the remote any more.`);
  await bring(root, [`+${branch}:${at.work}`, `+${head(t.onto)}:${at.onto}`]);
  if (await tipOf(root, at.work) !== commit) throw new TaskError("changed", "The branch with the work is another one now than what was handed in. Ask them to hand it in again.");
  const tip = await tipOf(root, at.onto), base = { id, commit, tip, merge: "", ok: false, files: [], stat: "", odd: [], byPerson: [], text: "", spec: asPosted(t), at: new Date().toISOString() };
  const out = (more) => { const r = { ...base, ...more }; save(outcome(id), r); return r; };
  if (!(await within(root, t.base, commit, deeper(root, t)))) return out({ text: "The work doesn't go on from where the task starts, so it isn't work on this task." });
  if (await within(root, commit, tip)) return out({ ok: true, merge: tip, in: true, text: `This work is in ${t.onto} already.` });
  const m = await run(root, ["merge-tree", "--write-tree", "--no-messages", "--name-only", "-z", tip, commit]), [tree, ...clash] = names(m);
  if (m.code === 1) return out({ text: `It conflicts with newer work in ${some(clash)}. Send it back, so that they bring it up to date.` });
  if (m.code !== 0) return out({ here: true, text: `Git couldn't merge it (that needs git 2.38 or newer): ${reason(m)}` });
  // Somebody put the same change in already, as one commit of their own.
  if (tree === await must(root, ["rev-parse", `${tip}^{tree}`])) return out({ ok: true, merge: tip, in: true, text: `All of this work is in ${t.onto} already.` });
  const files = await changed(root, tip, tree), outside = files.filter((f) => !allows(t, f)), stat = await must(root, ["diff", "--shortstat", ALL, tip, tree]);
  if (outside.length) return out({ files, stat, text: `It changes files that the task doesn't allow: ${some(outside)}.` });
  const history = await touchedOnTheWay(root, t, tip, commit);
  if (history.outside.length) return out({ files, stat, text: `On the way it changed files that the task doesn't allow, and they would stay in the project's history: ${some(history.outside)}. It has to be handed in again as one commit.` });
  if (history.undone.length) return out({ files, stat, text: `On the way it changed files and took that back, and what was in them would stay in the project's history: ${some(history.undone)}. It has to be handed in again as one commit.` });
  const merge = await commitMerge(root, t, tree, tip, commit);
  await run(root, ["update-ref", at.merge, merge]); // or git would throw it away one day
  const { odd, byPerson } = await oddities(root, tip, merge, files), dir = path.join(home(), "trees", `check-${id}-${process.pid}-${crypto.randomBytes(3).toString("hex")}`);
  if (history.commits > 1) odd.push(`It is ${history.commits} commits, and every one of them goes into the history`);
  await leftovers();
  try {
    await worktree(root, dir, merge);
    const lacks = await submodules(root, dir, tip, merge);
    if (lacks) { odd.push(lacks); byPerson.push(lacks); }
    const g = await tried(dir, t), log = words(scrub(g.log, dir), 3000);
    if (g.ok && !g.names.length) odd.push("This project has no checks of its own and the task names none, so nothing was run");
    return out({ merge, files, stat, odd, byPerson, ok: g.ok, text: g.ok ? (g.names.length ? `It works together with what is in ${t.onto} now. Ran: ${g.names.join(", ")}.` : `It fits together with what is in ${t.onto} now. Nothing was run.`) : `It doesn't pass together with what is in ${t.onto} now. Failed: ${g.bad.join(", ")}.\n${log}` });
  } catch (e) { return out({ merge, files, stat, odd, byPerson, here: true, text: `It couldn't be tried here: ${line(scrub(e.message, root), 300)}` }); } finally { await unhook(root, dir); }
}

/** In the name of who approves it: it goes into their branch. */
async function commitMerge(root, t, tree, tip, commit) {
  const args = ["commit-tree", tree, "-p", tip, "-p", commit, "-m", `Merge task ${t.id}: ${t.title}`], r = await run(root, args);
  return r.code === 0 ? linesOf(r)[0] : must(root, ["-c", "user.name=MnM", "-c", "user.email=mnm@localhost", ...args]);
}

/** Every file that some commit of this work changed, though it isn't in the end result any more (`undone`) or may not be (`outside`). A merge counts with what is in none of its parents. */
async function touchedOnTheWay(root, t, tip, commit) {
  const commits = linesOf(await run(root, ["rev-list", commit, "--not", tip, t.base]));
  const r = await run(root, ["diff-tree", "--stdin", "-r", "-c", "--root", "--no-commit-id", "--name-only", "--no-renames", ALL, "-z"], { input: commits.map((c) => `${c}\n`).join("") });
  if (r.code !== 0) fail(r, "Git couldn't look through the commits");
  const all = [...new Set(names(r))], both = linesOf(await run(root, ["merge-base", tip, commit]))[0] ?? t.base, left = new Set(await changed(root, both, commit));
  return { commits: commits.length, outside: all.filter((f) => !allows(t, f)), undone: commits.length > 1 ? all.filter((f) => !left.has(f)) : [] };
}

/** Fills the submodules of the copy, when this work leaves them as they are: another address or commit would be other code than anybody looked at. "" or what is missing. */
async function submodules(root, dir, tip, merge) {
  const links = async (at) => { const r = await run(root, ["ls-tree", "-r", "-z", at]); return names(r).filter((l) => l.startsWith("160000 ") || l.endsWith("\t.gitmodules")).join("\n"); }, now = await links(merge);
  if (!now.includes("160000 ")) return "";
  if (now !== await links(tip)) return "It changes a submodule. The check ran with empty submodules, so look at that by hand";
  const urls = async () => linesOf(await run(root, ["config", "--local", "--name-only", "--get-regexp", "^submodule\\..*\\.url$"])), before = await urls();
  const r = await run(dir, ["-c", "core.hooksPath=/dev/null", "submodule", "update", "--init", "--recursive"], { net: true, timeout: LONG });
  for (const u of await urls()) if (!before.includes(u)) await run(root, ["config", "--local", "--remove-section", u.slice(0, -4)]); // the user's own folder didn't have them switched on
  return r.code === 0 ? "" : "The submodules couldn't be fetched, so the check ran with empty ones";
}

export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
/** Takes away the copies of checks that broke off with their program. */
async function leftovers() {
  const trees = path.join(home(), "trees");
  for (const name of fs.existsSync(trees) ? fs.readdirSync(trees) : []) {
    const pid = Number(/^check-[a-z0-9]{6}-(\d+)-[0-9a-f]{6}$/.exec(name)?.[1]);
    if (!pid || alive(pid)) continue;
    const dir = path.join(trees, name), at = /^gitdir: (.+)$/m.exec(readText(path.join(dir, ".git")))?.[1].trim(), of = at && path.resolve(at, "../..");
    if (of && fs.existsSync(of)) await unhook(of, dir); else fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** A copy at this commit, with all files also where the user's folder shows only some of them (sparse). No hooks: with a hooks folder inside the project, those would be the ones of the work itself. */
export async function worktree(root, dir, commit) {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const add = () => run(root, ["-c", "core.hooksPath=/dev/null", "-c", "core.sparseCheckout=false", "worktree", "add", "-q", "--detach", dir, commit], { net: true, timeout: LONG });
  let r = await add();
  if (r.code !== 0) { await new Promise((ok) => setTimeout(ok, 500)); r = await add(); } // another one was being made
  if (r.code !== 0) fail(r, "Git couldn't make a copy of the project");
}
export async function unhook(root, dir) {
  await run(root, ["worktree", "remove", "--force", "--force", dir]);
  await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); // a program that still runs may hold it
}

// ---- letting it in

/**
 * Puts the checked work into its branch, exactly the merge that was tried. When others were quicker, the new merge is tried first. A person's own
 * click or command leads here, or auto.mjs, which then says why in `note`. Refused by the remote: the task stays as it is.
 */
export async function approve(root, id, { commit, merge, note = "" } = {}) {
  const who = me(), mark = (at) => change(root, id, (t) => (t.state === "merged" ? t : merged(t, who, { commit: at, at: note })));
  const { task: t } = await read(root, id);
  if (t.state === "merged") return t;
  mayTry(t);
  if (commit && commit !== t.result.commit) throw new TaskError("changed", "Other work came in since you looked. Check it again.");
  let c = lastCheck(id);
  if (!c || c.commit !== t.result.commit || c.spec !== asPosted(t)) throw new TaskError("bad", "This work wasn't checked here yet. Check it first.");
  if (merge && merge !== c.merge) throw new TaskError("changed", "It was checked again since you looked. Look at the new result.");
  if (!c.ok) throw new TaskError("bad", `The check didn't pass, so it can't go in. ${c.text.split("\n")[0]}`);
  const ref = head(t.onto), at = t.result.commit;
  for (let i = 0, again = 0; ; i++) {
    const tip = await ontoNow(root, t);
    if (await within(root, at, tip)) break; // also when the last push did land and only its answer was lost
    if (c.in && tip === c.tip) break; // the same change came in another way
    if (tip !== c.tip || c.in || (await run(root, ["cat-file", "-e", `${c.merge}^{commit}`])).code !== 0) {
      if (i > 5) throw new TaskError("busy", `Others keep changing ${t.onto}. Try again in a moment.`);
      c = await check(root, id);
      if (!c.ok) throw new TaskError("changed", `${t.onto} changed since the check, and the work doesn't pass any more, so nothing went in. ${c.text.split("\n")[0]}`);
      if (c.commit !== at) throw new TaskError("changed", "Other work came in since you looked. Check it again.");
      continue;
    }
    // The task may have been stopped while the check ran.
    const { task: now } = await read(root, id);
    if (now.state !== "handed" || now.result.commit !== at) throw new TaskError("changed", "The task was changed meanwhile, so nothing went in. Look at it again.");
    const remote = await remoteOf(root), r = await run(root, ["push", "-q", "--no-follow-tags", `--force-with-lease=${ref}:${tip}`, remote, `${c.merge}:${ref}`], { net: true, timeout: LONG });
    if (r.code === 0) break;
    const after = (await heads(root, ref))[ref];
    if (after === tip && ++again > 1) fail(r, `"${remote}" didn't let the work into ${t.onto}, so the task stays as it is. The branch may be protected`, "refused");
  }
  try { return await mark(at); } catch (e) { throw Object.assign(new Error(`The work is in ${t.onto}, but the task couldn't be marked as finished. Approve it once more later. ${e.message}`), { code: e.code }); }
}

/** Takes work that went in out of the branch again, with a new commit that turns it around: what came after it stays. */
export async function undo(root, id, { why = "" } = {}) {
  const who = me(), { task: t } = await read(root, id), c = lastCheck(id);
  undone(t, who, { why }); // says no before anything is changed
  if (!c?.ok || !c.merge || c.in || c.commit !== t.result.commit) throw new TaskError("bad", "This work didn't go in from this computer, so MnM doesn't know what to take out. Use git revert.");
  for (let i = 0; ; i++) {
    const tip = await ontoNow(root, t), ref = head(t.onto);
    if (!(await within(root, c.merge, tip))) throw new TaskError("bad", `The merge of this work isn't in ${t.onto}.`);
    const m = await run(root, ["merge-tree", "--write-tree", "--no-messages", "--name-only", "-z", `--merge-base=${c.merge}`, tip, `${c.merge}^1`]), [tree, ...clash] = names(m);
    if (m.code === 1) throw new TaskError("bad", `Newer work builds on it in ${some(clash)}, so it can't be taken out by itself. Use git revert.`);
    if (m.code !== 0) throw new TaskError("git", `Git couldn't turn it around (that needs git 2.40 or newer): ${reason(m)}`);
    if (tree === await must(root, ["rev-parse", `${tip}^{tree}`])) break; // out already
    const args = ["commit-tree", tree, "-p", tip, "-m", `Take out task ${t.id}: ${t.title}\n\nThis reverts commit ${c.merge}.`], r = await run(root, args);
    const at = r.code === 0 ? linesOf(r)[0] : await must(root, ["-c", "user.name=MnM", "-c", "user.email=mnm@localhost", ...args]), remote = await remoteOf(root);
    const push = await run(root, ["push", "-q", "--no-follow-tags", `--force-with-lease=${ref}:${tip}`, remote, `${at}:${ref}`], { net: true, timeout: LONG });
    if (push.code === 0) break;
    if (i > 5 || (await heads(root, ref))[ref] === tip) fail(push, `"${remote}" didn't take the change to ${t.onto}, so the work is still in`, "refused");
  }
  return change(root, id, (now) => undone(now, who, { why }));
}
