// Finished work of a shared task: it comes back as a branch, is tried on the computer of who posted the task, merged with what is there now, and goes in when they say so.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dodges, excused, touched } from "../checks/gates.mjs";
import { home } from "../basics/config.mjs";
import { parseJson, readJson } from "../basics/files.mjs";
import { scrub } from "../basics/scrub.mjs";
import { exec, fail, linesOf, must, reason, run, within } from "./gitrun.mjs";
import { asPosted, bring, change, heads, me, own, postedHere, read, remoteOf, save, tipOf } from "./refs.mjs";
import { allows, hand, line, merged, TaskError, workBranch, words } from "./task.mjs";

const LONG = 10 * 60000; // a push of code runs the project's own hooks, and those may run tests
const head = (branch) => `refs/heads/${branch}`;
const spots = (t) => ({ onto: `refs/mnm/theirs/onto/${t.id}`, work: `refs/mnm/theirs/work/${t.id}`, merge: `refs/mnm/theirs/merge/${t.id}` });
const names = (r) => r.out.toString("utf8").split("\0").filter(Boolean);
/** Every name that is changed, also the old one of a file that was moved. */
const changed = async (root, from, to) => { const r = await run(root, ["diff", "--name-only", "-z", "--no-renames", from, to]); return r.code === 0 ? names(r) : fail(r, "Git couldn't compare the files"); };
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

/** Hands work in: pushes it to a branch of its own and says so in the task. `n`: the number of the claim it was done under. */
export async function done(root, id, { commit = "HEAD", text = "", n } = {}) {
  const who = me(), { task: t } = await read(root, id);
  const found = await run(root, ["rev-parse", "-q", "--verify", "--end-of-options", `${commit}^{commit}`]), at = linesOf(found)[0];
  if (found.code !== 0 || !at) throw new TaskError("bad", `There is no commit "${line(String(commit), 80)}" here.`);
  hand(t, who, { n, commit: at }); // says no before anything is pushed
  const tip = await ontoNow(root, t);
  if (at === t.base) throw new TaskError("bad", "There is no work in this commit yet: it is the one the task started from. Commit your changes first.");
  if (at === t.start) throw new TaskError("bad", "This is the work that was sent back, without any change.");
  if (!(await within(root, t.base, at, deeper(root, t)))) throw new TaskError("bad", `This commit doesn't go on from ${t.base.slice(0, 10)}, where the task starts. Make the change on top of that one.`);
  const from = linesOf(await run(root, ["merge-base", tip, at]))[0] ?? t.base; // what the others did meanwhile, and was merged in, isn't this work's
  const outside = (await changed(root, from, at)).filter((f) => !allows(t, f));
  if (outside.length) throw new TaskError("files", `This task only allows changes in ${some(t.files)}. The work also changes ${some(outside)}. Take that out, or ask who posted the task.`);
  const branch = workBranch(id, t.claim.n), old = (await heads(root, head(branch)))[head(branch)] ?? "";
  if (old !== at) {
    const remote = await remoteOf(root), r = await run(root, ["push", "-q", "--no-follow-tags", `--force-with-lease=${head(branch)}:${old}`, remote, `${at}:${head(branch)}`], { net: true, timeout: LONG });
    if (r.code !== 0 && (await heads(root, head(branch)))[head(branch)] !== at) fail(r, `The work couldn't be pushed to "${remote}", so nothing was handed in`, "refused");
  }
  text ||= (await run(root, ["log", "-1", "--format=%s", at])).out.toString("utf8");
  return change(root, id, (now) => (now.state === "handed" && now.result.commit === at && now.result.by.id === who.id ? now : hand(now, who, { n: n ?? t.claim.n, commit: at, text: words(scrub(text, root), 1500) })));
}

// ---- whose work may be tried here

const trustFile = () => own("known.json");
/** The MnMs whose work may be tried here without asking. Trying it runs their code on this computer. */
export const known = () => { const list = readJson(trustFile()); return [me().id, ...(Array.isArray(list) ? list.filter((x) => typeof x === "string") : [])]; };
export function trust(id) { if (!known().includes(id)) save(trustFile(), [...known().slice(1), id]); }

// ---- trying it

const SECRET = /TOKEN|SECRET|KEY|PASSW|PASSPHRASE|CREDENTIAL|_PAT$|_PWD$|AUTH|COOKIE|DATABASE_URL|^T3CODE_|^MNM_CHAT/i;
/** The environment without what looks like a key. Theirs is other people's code. */
export const bare = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([k]) => !SECRET.test(k) && k !== "NODE_TEST_CONTEXT"));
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

/** What a person should look at, though it passed. */
async function oddities(root, tip, merge, files) {
  const flags = ["-c", "core.quotepath=off", "diff", "--no-ext-diff", "--no-textconv", "--no-color"], text = async (...a) => { const r = await run(root, [...flags, ...a, tip, merge]); return r.code === 0 ? r.out.toString("utf8") : null; };
  const diff = await text("--src-prefix=a/", "--dst-prefix=b/"), status = await text("--name-status", "-M") ?? "", raw = await text("--raw", "--no-renames") ?? "";
  const pkg = async (at) => (await run(root, ["show", `${at}:package.json`])).out.toString("utf8");
  const special = raw.split("\n").flatMap((l) => { const m = /^:\d+ (120000|160000) \S+ \S+ \S+\t(.+)$/.exec(l); return m ? [`${m[2]} is ${m[1] === "120000" ? "a link to another place" : "another repository inside this one"}`] : []; });
  return [...new Set([
    ...(diff === null ? ["There is too much of it to look through"] : [...dodges(diff, status), ...excused(diff)]), ...touched(status, await pkg(tip), await pkg(merge)), ...special,
    ...files.filter((f) => /^(\.github\/(workflows|actions)\/|\.gitlab-ci\.yml$|\.husky\/|\.githooks\/)/.test(f)).map((f) => `${f} runs by itself, on GitHub or on everybody's computer`),
  ])].slice(0, 30).map((x) => line(x, 300));
}

/**
 * Tries finished work, together with what is in the branch now: { id, commit, merge, tip, ok, files, stat, odd, text }. Changes nothing for anybody.
 * Work that doesn't pass is no error: ok is false, and `text` says why, its first line in one sentence.
 */
export async function check(root, id) {
  const { task: t } = await read(root, id);
  mayTry(t);
  if (!known().includes(t.result.by.id)) throw new TaskError("unknown", `Checking runs the code of ${t.result.by.name} on this computer, and their work was never checked here before. Agree to that once.`);
  const { commit, n } = t.result, at = spots(t), branch = head(workBranch(id, n));
  const there = await heads(root, branch, head(t.onto));
  if (!there[branch]) throw new TaskError("changed", "The branch with the work isn't on the remote any more.");
  if (!there[head(t.onto)]) throw new TaskError("bad", `The branch "${t.onto}" isn't on the remote any more.`);
  await bring(root, [`+${branch}:${at.work}`, `+${head(t.onto)}:${at.onto}`]);
  if (await tipOf(root, at.work) !== commit) throw new TaskError("changed", "The branch with the work is another one now than what was handed in. Ask them to hand it in again.");
  const tip = await tipOf(root, at.onto), base = { id, commit, tip, merge: "", ok: false, files: [], stat: "", odd: [], text: "", spec: asPosted(t), at: new Date().toISOString() };
  const out = (more) => { const r = { ...base, ...more }; save(outcome(id), r); return r; };
  if (!(await within(root, t.base, commit, deeper(root, t)))) return out({ text: "The work doesn't go on from where the task starts, so it isn't work on this task." });
  if (await within(root, commit, tip)) return out({ ok: true, merge: tip, in: true, text: `This work is in ${t.onto} already.` });
  const m = await run(root, ["merge-tree", "--write-tree", "--no-messages", "--name-only", "-z", tip, commit]), [tree, ...clash] = names(m);
  if (m.code === 1) return out({ text: `It conflicts with newer work in ${some(clash)}. Send it back, so that they bring it up to date.` });
  if (m.code !== 0) return out({ text: `Git couldn't merge it (that needs git 2.38 or newer): ${reason(m)}` });
  const files = await changed(root, tip, tree), outside = files.filter((f) => !allows(t, f)), stat = (await must(root, ["diff", "--shortstat", tip, tree]));
  if (outside.length) return out({ files, stat, text: `It changes files that the task doesn't allow: ${some(outside)}.` });
  if (!files.length) return out({ files, stat, text: "It changes nothing." });
  const merge = await commitMerge(root, t, tree, tip, commit);
  await run(root, ["update-ref", at.merge, merge]); // or git would throw it away one day
  const odd = await oddities(root, tip, merge, files), dir = path.join(home(), "trees", `check-${id}-${crypto.randomBytes(3).toString("hex")}`);
  try {
    await worktree(root, dir, merge);
    const g = await tried(dir, t), log = words(scrub(g.log, dir), 3000);
    if (g.ok && !g.names.length) odd.push("This project has no checks of its own and the task names none, so nothing was run");
    return out({ merge, files, stat, odd, ok: g.ok, text: g.ok ? (g.names.length ? `It works together with what is in ${t.onto} now. Ran: ${g.names.join(", ")}.` : `It fits together with what is in ${t.onto} now. Nothing was run.`) : `It doesn't pass together with what is in ${t.onto} now. Failed: ${g.bad.join(", ")}.\n${log}` });
  } catch (e) { return out({ merge, files, stat, odd, text: `It couldn't be tried here: ${line(scrub(e.message, root), 300)}` }); } finally { await unhook(root, dir); }
}

/** In the name of who approves it: it goes into their branch. */
async function commitMerge(root, t, tree, tip, commit) {
  const args = ["commit-tree", tree, "-p", tip, "-p", commit, "-m", `Merge task ${t.id}: ${t.title}`], r = await run(root, args);
  return r.code === 0 ? linesOf(r)[0] : must(root, ["-c", "user.name=MnM", "-c", "user.email=mnm@localhost", ...args]);
}

/** A copy at this commit. No hooks: with a hooks folder inside the project, those would be the ones of the work itself. */
export async function worktree(root, dir, commit) {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const add = () => run(root, ["-c", "core.hooksPath=/dev/null", "worktree", "add", "-q", "--detach", dir, commit], { timeout: LONG });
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
 * Puts the checked work into its branch, exactly the merge that was tried. When others were quicker, the new merge is tried first. Only a person's own click or
 * command leads here. Refused by the remote: the task stays as it is.
 */
export async function approve(root, id, { commit, merge } = {}) {
  const who = me(), mark = (at) => change(root, id, (t) => (t.state === "merged" ? t : merged(t, who, { commit: at, at: "" })));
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
