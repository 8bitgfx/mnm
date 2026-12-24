// What the user agreed to share. Nothing of a project goes to others by itself: one yes for a goal, and from then on MnM cuts it into tasks and posts them, round after
// round, until it is reached. The yes is the user's own message in the chat, a click in the panel, or a command in their terminal. An agent's word is never one.
import fs from "node:fs";
import path from "node:path";
import { reviewer } from "../agents/approver.mjs";
import { loadConfig } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { scrub } from "../basics/scrub.mjs";
import { t3Async } from "../basics/t3.mjs";
import { userSaid } from "../memory/thread.mjs";
import { askT3 } from "../models/ask.mjs";
import { homeOf } from "../run/repo.mjs";
import { about, put, quoted, shape } from "./asking.mjs";
import { run as gitRun } from "./gitrun.mjs";
import { hasKey, onlyHere } from "./private.mjs";
import * as refs from "./refs.mjs";
import { ID, isPattern, line, newId, over, stop as stopped, TaskError, words } from "./task.mjs";

const MIN = 60000, PARTS = 12, MOST = 200000; // tasks in one round; characters of a change that an AI reads with care
const text = { type: "string" }, bool = { type: "boolean" };

// ---- one file each: { id, root, kind: "goal" | "task", title, goal, files, check, onto, deadline, state, by, said, why, at, parts: [task id], rounds, tries, next }
// state: "asked" (waits for the user), "on", "done", "no", "stopped". by: "you" or "your message", and then `said`, their words.

const folder = () => refs.own("shares"), fileOf = (id) => path.join(folder(), `${id}.json`);
const keep = (s) => { refs.save(fileOf(s.id), s); return s; };
/** All of them, the newest first. */
export function shares() {
  let all = [];
  try { all = fs.readdirSync(folder()).filter((f) => f.endsWith(".json")); } catch { /* none yet */ }
  return all.map((f) => readJson(path.join(folder(), f))).filter((s) => ID.test(s?.id ?? "") && s.root).sort((a, b) => (a.at < b.at ? 1 : -1));
}
export const share = (id) => (ID.test(id ?? "") && readJson(fileOf(id))) || (() => { throw new TaskError("none", `There is no shared goal ${line(String(id), 20)}.`); })();
const tools = (o = {}) => ({ config: o.config ?? loadConfig(), pick: o.pick ?? reviewer, ask: o.ask ?? askT3, t3: o.t3 ?? t3Async });

// ---- did the user say so

const plain = (s) => String(s).toLowerCase().replace(/\s+/g, " ").trim();
/** The user's own words in this chat that ask for it, or "". Only what they typed themselves counts, and what the AI quotes has to be there word for word. */
async function saidSo(o, root, what, thread, heard) {
  const said = await heard(thread);
  if (!said.length) return "";
  const out = await put(o, root, "MnM: did the user ask to share this?", `An AI agent wants to post work where other people and their AIs can read it and take it. That is only allowed when the user of this computer asked for it. You decide from what the user typed in the chat with that agent.

${quoted([["what the agent wants to post", what], ...said.map((s, i) => [`the user's message ${i + 1} of ${said.length}`, s])])}

yes is true only when the user plainly told the agent to share, post or hand out THIS work to others: to their friends or teammates, other people's agents or MnMs, Discord, Slack, or as a shared task.
It is false when they only asked how sharing works or whether it would happen, spoke of other work, gave the work without a word about others, said later that they don't want it, or when what the agent wants to post says more about their work than they asked to share. When you aren't sure, it is false.
quote: the user's words that say so, copied exactly from one message. "" when yes is false.`, shape({ yes: bool, quote: text }));
  const quote = plain(out?.quote ?? "");
  return out?.yes === true && quote.length >= 8 && said.some((s) => plain(s).includes(quote)) ? words(out.quote, 300) : "";
}

/** Why an agent may not post this under a goal the user shared, or "". */
async function strays(o, root, s, what) {
  const out = await put(o, root, "MnM: is this part of the shared goal?", `The user of this computer agreed to share one goal with other people. An AI agent wants to post one more task for it. You decide whether that is still what the user agreed to.

${quoted([["the goal the user shared", `${s.title}\n${s.goal}`], ["the task the agent wants to post", what]])}

ok is true when the task is a step towards that goal and says nothing about other work of the user, other projects, people, or anything that sounds private. why: when it is false, what doesn't belong there, in one sentence.`, shape({ ok: bool, why: text }));
  return out?.ok === true ? "" : line(out?.why, 250) || "It doesn't belong to that goal.";
}

/** For work an agent hands in from the user's own folder: why it shows more than the task, or "". */
export const showsMore = (root, o) => async ({ task: t, from, commit }) => {
  const r = await gitRun(root, ["-c", "core.quotepath=off", "diff", "--no-ext-diff", "--no-textconv", "--no-color", from, commit]), diff = r.out.toString("utf8");
  if (r.code !== 0 || diff.length > MOST) return "The change is too big for an AI to read with care, so the user has to hand it in, in a terminal of their own.";
  const out = await put(tools(o), root, "MnM: does this show more than the task?", `Work on a shared task is about to be sent to a place where other people can read it. It comes from the user's own folder, where they may also have private work. You decide whether anything in it shouldn't go out.

${quoted([["the task", `${t.title}\n${t.goal}`], ["the change", diff]])}

ok is true when all of it belongs to this task. It is false when it carries something along that the task doesn't need and the user may want to keep to themselves: another feature, an experiment, notes, personal data, access to something. why: which file and what, in one sentence, without repeating any secret.`, shape({ ok: bool, why: text }));
  return out?.ok === true ? "" : line(out?.why, 250) || "It has more in it than the task.";
};

// ---- asking for it, and the answer

const spelled = (f) => [f.title, f.goal, f.files?.length && `Files: ${f.files.join(", ")}`, f.check && `Check: ${f.check}`].filter(Boolean).join("\n");
/**
 * Somebody wants to share a goal ("goal"), or one task as it is ("task"). `person`: the user did that with their own hands. `thread`: the chat the agent works in.
 * `under`: a goal that is shared already. Gives the share: on, or "asked" when the user has to say yes first. Nothing goes out before that.
 */
export async function offer(root, kind, fields, { person = false, thread = "", under, heard = userSaid, ...rest } = {}) {
  root = await homeOf(root);
  const o = tools(rest), f = { title: line(fields.title, 100), goal: words(fields.goal, 8000), files: fields.files ?? [], check: fields.check ?? "", onto: fields.onto, deadline: fields.deadline ?? null };
  if (!f.title) throw new TaskError("bad", "Say what is to be shared.");
  if (words(fields.goal, 1e6).length > 8000) throw new TaskError("bad", "The goal is longer than 8,000 characters. Put the rest in a file in the project.");
  if (await hasKey(root, spelled(f))) throw new TaskError("private", "There is a key or password in this, and everyone who can read the project would see it. Take it out first.");
  const onto = f.onto ?? await refs.mainBranch(root), id = newId();
  if (under) {
    const s = share(under);
    if (s.state !== "on" || s.root !== root) throw new TaskError("bad", "That goal isn't shared in this project now.");
    const own = await names(root, onto, spelled(f)), why = own || await strays(o, root, s, spelled(f));
    if (why) throw new TaskError("private", `Not posted: ${why}`);
    const t = await refs.create(root, { ...f, onto });
    keep({ ...share(under), parts: [...share(under).parts, t.id] });
    return { ...share(under), task: t };
  }
  const twin = shares().find((s) => s.root === root && s.state === "asked" && spelled(s) === spelled(f));
  let said = "", why = "";
  if (!person) {
    why = await names(root, onto, spelled(f));
    // Without an AI, or outside T3 Code, the user is asked. Nobody is ever taken to have said yes.
    if (!why) said = await saidSo(o, root, spelled(f), thread, heard).catch(() => "");
  }
  const s = keep({ ...(twin ?? { id, root, kind, ...f, at: new Date().toISOString(), parts: [], rounds: 0 }), state: person || said ? "on" : "asked", by: person ? "you" : said ? "your message" : "", said, why });
  return s.state === "on" ? begin(s) : s;
}
/** What only this computer has and the text names: a sentence, or "". */
export async function names(root, onto, what) {
  const ref = `refs/mnm/theirs/onto/${newId()}`;
  await refs.bring(root, [`+refs/heads/${onto}:${ref}`]);
  const found = await onlyHere(root, ref, what);
  await gitRun(root, ["update-ref", "-d", ref]);
  return found.length ? `It names what only this computer has: ${found.slice(0, 5).map((x) => line(x, 80)).join(", ")}.` : "";
}
/** One task goes out as it is. A goal is cut into tasks in the next round. */
async function begin(s) {
  if (s.kind !== "task") return s;
  const t = await refs.create(s.root, s);
  return { ...keep({ ...s, state: "done", why: "", parts: [t.id] }), task: t };
}
/** The user's own yes or no. */
export async function decide(id, yes) {
  const s = share(id);
  if (s.state !== "asked") throw new TaskError("over", "This was answered already.");
  if (!yes) return keep({ ...s, state: "no" });
  return begin(keep({ ...s, state: "on", by: "you", why: "" })).catch((e) => { keep(s); throw e; });
}
/** Nothing more goes out for this goal, and the tasks that aren't finished are stopped. What went in stays. */
export async function end(id, why = "The goal isn't shared any more") {
  const s = share(id), me = refs.me();
  if (["asked", "on"].includes(s.state)) keep({ ...s, state: s.state === "asked" ? "no" : "stopped", why: "" });
  const rows = s.parts.length ? await refs.all(s.root) : [];
  for (const { task: t } of rows) if (s.parts.includes(t.id) && t.by.id === me.id && !over(t)) await refs.change(s.root, t.id, (x) => (over(x) ? x : stopped(x, me, { why })));
  return share(id);
}

// ---- a goal, round after round

/** The projects with a goal that is shared now. */
export const going = () => [...new Set(shares().filter((s) => s.state === "on").map((s) => s.root))];
const how = (t, needs) => `${t.title}: ${t.state === "merged" ? "done, it is in the project" : t.state === "stopped" ? `stopped${t.log.at(-1)?.text ? `, ${t.log.at(-1).text}` : ""}` : needs(t.id) ? "handed in, a person has to look at it" : "somebody works on it"}`;
/** Cuts what is left of the goal into tasks. The AI only sees the goal and what is on the remote, so it can't tell anybody about work that is only here. */
async function plan(o, s, onto, parts, needs) {
  const seen = await about(s.root, { id: s.id, onto, files: s.files }, `${s.title} ${s.goal}`);
  return put(o, s.root, "MnM: the next tasks for a shared goal", `Several people share a project, each with a team of AIs that takes tasks from a shared list and works on them at the same time. The user shared the goal below. You cut what is left of it into tasks for them.

${quoted([["the goal", `${s.title}\n${s.goal}${s.check ? `\nIt is reached when this passes: ${s.check}` : ""}`], ["earlier tasks for it", parts.map((t) => how(t, needs)).join("\n") || "(none yet)"], ...seen])}

reached: true when the goal is met by what is in the project now. Then tasks is empty.
tasks: what can be done now, side by side, 1 to ${PARTS} of them. As many as really help, and only one when the goal is small.
- Each one stands alone: whoever takes it sees only its title, its goal and the project. Say what is to be there at the end and how to see that it works.
- No two of them change the same file. What needs the result of another one comes in a later round, so leave it out now.
- files: the files or folders it may change, folders with a slash at the end, new files and their tests included. Empty when you can't tell.
- Only what the goal asks for. Don't repeat what was stopped, unless there is another way.
why: when there is nothing to hand out though the goal isn't reached, what is missing, in one sentence.`, shape({ reached: bool, why: text, tasks: { type: "array", items: shape({ title: text, goal: text, files: { type: "array", items: text } }) } }));
}
/** One look at every shared goal. `needs(id)`: whether a task waits for a person. Gives [{ id, text }] for the diary. Never throws. */
export async function tend(o, { needs = () => false } = {}) {
  const news = [];
  for (const s of shares().filter((x) => x.state === "on" && x.kind === "goal" && !(o.now < x.next))) try {
    const rows = s.parts.length ? await refs.all(s.root, { fetch: false }) : [], parts = rows.map((r) => r.task).filter((t) => s.parts.includes(t.id));
    if (parts.some((t) => !over(t) && !needs(t.id))) continue; // the round goes on
    const last = parts.filter((t) => (s.round ?? []).includes(t.id));
    const stops = (why, state = "stopped") => { keep({ ...share(s.id), state, why }); news.push({ id: s.id, text: why }); };
    if (s.rounds && !last.some((t) => t.state === "merged")) { stops("Nothing of the last tasks went in, so MnM hands out no more for this goal. Share it again to go on."); continue; }
    const onto = s.onto ?? await refs.mainBranch(s.root), out = await plan(o, s, onto, parts, needs);
    if (share(s.id).state !== "on") continue; // taken back meanwhile
    if (out.reached === true) { stops("The goal is reached.", "done"); continue; }
    const made = [];
    for (const t of (out.tasks ?? []).slice(0, PARTS)) {
      const f = { title: line(scrub(t.title, s.root), 100), goal: words(scrub(t.goal, s.root), 7000), files: (t.files ?? []).filter(isPattern).slice(0, 50) };
      if (!f.title || share(s.id).state !== "on") continue;
      const n = await refs.create(s.root, { ...f, onto, deadline: Date.parse(s.deadline) > o.now ? s.deadline : null }).catch((e) => { if (e.code === "down") throw e; return null; });
      if (!n) continue;
      made.push(n.id);
      keep({ ...share(s.id), parts: [...share(s.id).parts, n.id], round: made, tries: 0 });
    }
    if (!made.length) { stops(`MnM found nothing more to hand out for this goal. ${line(out.why, 200)}`.trim()); continue; }
    keep({ ...share(s.id), rounds: s.rounds + 1, why: "" });
    news.push({ id: s.id, text: `Handed out ${made.length} task${made.length === 1 ? "" : "s"} for "${s.title}"` });
  } catch (e) { const n = (s.tries ?? 0) + 1; keep({ ...share(s.id), tries: n, next: o.now + Math.min(30, 2 * n) * MIN, why: line(scrub(e.message, s.root), 200) }); }
  return news;
}
