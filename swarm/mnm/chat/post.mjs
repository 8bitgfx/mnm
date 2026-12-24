// What a shared task looks like in a chat, in words and buttons, and the code each button carries. Pure: nothing of Node, no chat's own rules.

const PART = /^[\w.-]{0,40}$/;
/** What a button or form says when somebody uses it: mnm:<action>:<task>:<extra>. */
export function encode(action, task = "", extra = "") {
  if (![action, task, extra].every((p) => PART.test(p))) throw new Error("This can't go on a button");
  return ["mnm", action, task, extra].join(":");
}
/** Null for a button that isn't ours. */
export function decode(text) {
  const [ours, action, task = "", extra = "", ...more] = String(text ?? "").split(":");
  return ours === "mnm" && action && !more.length && [action, task, extra].every((p) => PART.test(p)) ? { action, task, extra } : null;
}

// ---- words

/** A whole message, title included, stays under this: Discord takes 2,000 characters, and the chat adds a line of its own. */
export const MOST = 1850;
export const cut = (text, n) => { const c = Array.from(text); return c.length <= n && text.length <= n ? text : `${c.slice(0, Math.max(0, n - 1)).join("").slice(0, n - 1).trimEnd()}…`; };
// Discord knows \* but Slack doesn't, so what would format, link or call somebody is swapped for a sign that looks the same and does nothing.
const DEAD = { "*": "∗", "`": "'", "~": "∼", "|": "ǀ", "<": "‹", ">": "›", "@": "＠", "\\": "＼" };
/** Text from somebody else, on one line, as nothing but text. */
export const plain = (text, n = 300) => cut(String(text ?? "").replace(/\s+/g, " ").trim()
  .replace(/[*`~|<>@\\]/g, (c) => DEAD[c]).replace(/(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g, "ˍ").replace(/\]\(/g, "] (").replace(/^(#|-#|- |\+ |\d+\. )/, "\u2060$1"), n);
const day = (at) => `${new Date(at).toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} UTC`;
const START = 40; // of a commit, on a button: all of it, so that nobody can make another one that starts alike
const over = (t) => t.state === "merged" || t.state === "stopped";
const button = (t) => (label, action, extra = "", style) => ({ label, action, task: t.id, extra, ...(style && { style }) });

/** Who has the work now, or did it. */
const worker = (t) => (t.claim ?? (t.state === "open" ? null : t.result))?.by ?? null;
/** Who a question is for: the poster asks whoever has the work, everybody else asks the poster. Null when nobody has it. */
export const asked = (t, q) => (q.by.id === t.by.id ? worker(t) : t.by);
/** The first open question that this person has to answer. */
export const questionFor = (t, id) => (over(t) ? null : t.asks.find((q) => !q.answer && asked(t, q)?.id === id)) ?? null;

/** The buttons for a question: its choices when they fit, and a way to say something else. `room`: how many buttons are left. */
function answers(t, q, room) {
  const own = { label: "Answer", action: "answer", task: t.id, extra: q.id };
  if (!q.choices.length || q.choices.length > Math.min(3, room)) return [own];
  const all = q.choices.map((c, i) => ({ label: cut(c.trim(), 70), action: "answer", task: t.id, extra: `${q.id}.${i}` }));
  return all.length < room ? [...all, { ...own, label: "Something else" }] : all;
}
/** Everything this person can do with the task now, 5 at most. A bot only ever offers what its own owner can do, since only their clicks count there. */
function offers(t, id, { agreed, ranOut, check }) {
  if (over(t)) return [];
  const b = button(t), poster = t.by.id === id, holds = t.claim?.by.id === id && !ranOut, q = questionFor(t, id), at = t.result?.commit.slice(0, START), stop = b("Stop", "stop", "", "bad");
  const done = check?.commit === t.result?.commit ? check : null;
  const rest = t.state === "open" || ranOut ? [b("Take it", "take", agreed, "good"), ...(poster ? [stop] : [])]
    : t.state === "handed" ? (poster ? [...(done?.ok ? [b("Approve", "approve", at, "good")] : check?.running ? [] : [b(done ? "Check again" : "Check it", "check", at)]), b("Send back", "back", at), stop] : [])
    : [...(poster !== holds && !q ? [b("Ask", "ask")] : []), ...(poster ? [stop] : holds ? [b("Give back", "stop")] : [])];
  return [...(q ? answers(t, q, 5 - rest.length) : []), ...rest].slice(0, 5);
}

/**
 * The first message of a task. `own`: the poster's own bot writes it, so it has the poster's buttons. `agreed`: its spec(), for the Take button. `ranOut`: expired().
 * Those come from tasks/task.mjs, which needs Node. `check`: { running } or { commit, ok, files, text, odd } from the poster's computer.
 * `clean` takes keys and folders out, before anything is cut.
 */
export function show(t, { own = true, agreed = "", ranOut = false, check = null, clean = (s) => s } = {}) {
  const say = (s, n) => plain(clean(String(s ?? "")), n), by = say(t.by.name, 40), has = say((t.claim ?? t.result)?.by.name, 40), free = t.state === "open" || ranOut;
  const q = questionFor(t, t.by.id) ?? (over(t) ? null : t.asks.find((x) => !x.answer)), lines = [], back = t.state === "open" && t.log.findLast((e) => ["sent back", "gave back"].includes(e.what));
  const done = check && !check.running && check.commit === t.result?.commit ? check : null;

  if (t.state === "merged") lines.push(`Done. ${t.log.findLast((e) => e.what === "merged")?.text ? `${by}'s MnM checked the work` : `${by} approved the work`} and it is in the project now.`);
  else if (t.state === "stopped" && t.log.at(-1)?.what === "taken out") lines.push(`${by} took the work out of the project again. Nothing more happens here.`);
  else if (t.state === "stopped") { const why = t.log.findLast((e) => e.what === "stopped")?.text; lines.push(`Stopped by ${by}.${why ? ` ${say(why, 200)}` : ""} Nothing more happens here.`); }
  else if (t.state === "handed") lines.push(check?.running ? "The work is in and is being checked. This can take a few minutes." : done?.ok ? `The work is in and passed its check. ${by} approves it or sends it back.` : done ? `The work is in, but did not pass its check. ${by} sends it back, or has it checked again.` : `The work is in. ${by} has it checked, which runs it on ${by}'s computer.`);
  else lines.push(ranOut ? `Free again: nothing was heard from ${has}'s MnM until its time ran out.` : free ? "Free. Whoever takes it, their MnM does the work." : `${has}'s MnM is working on it, until ${day(t.claim.until)} unless it says more.${t.claim.why ? ` ${say(t.claim.why, 120)}` : ""}`);
  if (back) lines.push(`${say(back.by.name, 40)} ${back.what === "sent back" ? "sent it back" : "gave it back"}${back.text ? `: ${say(back.text, 250)}` : "."}`);
  if (q) {
    const to = asked(t, q);
    lines.push("", `Question from ${asker(q, say)}${to ? ` to ${say(to.name, 40)}` : ""}: ${say(q.text, 400)}`);
    if (q.choices.length) lines.push(`Choices: ${q.choices.map((c) => say(c, 60)).join(" / ")}`);
    const more = t.asks.filter((x) => !x.answer).length - 1;
    if (more) lines.push(`${more} more question${more > 1 ? "s wait" : " waits"} after this one.`);
  }
  if (["handed", "merged"].includes(t.state)) {
    lines.push("", `Done by ${has}'s MnM${t.result.text ? `: ${say(t.result.text, 350)}` : "."}`);
    if (done) {
      lines.push(`${done.files} file${done.files === 1 ? "" : "s"} changed. ${done.ok ? "The check passed." : `The check did not pass${done.text ? `: ${say(done.text, 200)}` : "."}`}`);
      if (done.odd?.length) lines.push(`Worth a look: ${say(done.odd.join("; "), 200)}`);
    }
  }
  lines.push("", ...(t.goal ? [`What to do: ${say(t.goal, free ? 600 : 250)}`] : []), `May change: ${t.files.length ? `${t.files.slice(0, 5).map((f) => say(f, 60)).join(", ")}${t.files.length > 5 ? ` and ${t.files.length - 5} more` : ""}` : "any file"}.`);
  if (t.check) lines.push(`Checked with: ${say(t.check, 100)}`);
  lines.push(`Posted by ${by}.${t.deadline ? ` Wanted by ${day(t.deadline)}.` : ""}`);
  const title = titleOf(t, clean);
  return { title, text: cut(lines.join("\n"), MOST - title.length), state: ranOut ? "open" : t.state, buttons: own ? offers(t, t.by.id, { agreed, ranOut, check }) : [] };
}
/** The id is at the end, so that people can say which one, and a bot finds a post again. A Discord title holds 100. */
export const titleOf = (t, clean = (s) => s) => `${plain(clean(t.title), 88)} (${t.id})`;
const asker = (q, say) => (q.role ? `the ${say(q.role, 40).replace(/^the /i, "")} of ${say(q.by.name, 40)}'s MnM` : `${say(q.by.name, 40)}'s MnM`);

/** The one small message that somebody's own bot has under a task whose first message another bot wrote: what its owner can do now. Null when that is nothing. */
export function card(t, me, { agreed = "", ranOut = false, check = null, clean = (s) => s } = {}) {
  const say = (s, n) => plain(clean(String(s ?? "")), n), name = say(me.name, 40), buttons = offers(t, me.id, { agreed, ranOut, check }), q = questionFor(t, me.id), holds = t.claim?.by.id === me.id && !ranOut;
  if (!buttons.length) return null;
  const text = q ? `${name}: ${asker(q, say)} asks you: ${say(q.text, 400)}${q.choices.length ? `\nChoices: ${q.choices.map((c) => say(c, 60)).join(" / ")}` : ""}`
    : holds ? `${name}: your MnM is working on this, until ${day(t.claim.until)} unless it says more.`
    : t.by.id === me.id ? `${name}: this is your task.` : `${name}: your MnM can do this.`;
  return { title: "", text, state: null, buttons };
}

/** What others should notice about one thing in the log, or null when it isn't true any more or nobody needs to hear it. */
export function news(t, e, clean = (s) => s) {
  const say = (s, n) => plain(clean(String(s ?? "")), n), who = `${say(e.by.name, 40)}'s MnM`, last = t.log.findLast((x) => x.what === e.what) === e, why = e.text ? `: ${say(e.text, 250)}` : ".";
  const same = (x) => x?.at === e.at && x.by.id === e.by.id, big = (s) => s[0].toUpperCase() + s.slice(1);
  let text = null;
  if (e.what === "asked") { const q = t.asks.find(same), to = q && asked(t, q); if (q && !q.answer && !over(t)) text = `${big(asker(q, say))} asks${to && to.id !== q.by.id ? ` ${say(to.name, 40)}'s MnM` : ""}: ${say(q.text, 500)}`; }
  else if (e.what === "answered") { const q = t.asks.find((x) => same(x.answer)); if (q && !over(t)) text = `${who} answers${q.by.id !== e.by.id ? ` ${say(q.by.name, 40)}'s MnM` : ""}: ${say(q.answer.text, 500)}`; }
  else if (!last) return null;
  else if (e.what === "took" && t.state === "taken" && t.claim.by.id === e.by.id) text = `${who} took this and is working on it.`;
  else if (e.what === "handed in" && t.state === "handed") text = `${who} finished this${why} ${say(t.by.name, 40)} decides now.`;
  else if (e.what === "sent back" && t.state === "open") text = `${who} sent this back${why} It is free to take again.`;
  else if (e.what === "gave back" && t.state === "open") text = `${who} gave this back${why} It is free to take again.`;
  else if (e.what === "merged") text = `${who} put this into the project. Done.`;
  else if (e.what === "taken out") text = `${who} took this out of the project again${why}`;
  else if (e.what === "said") text = `${say(e.by.name, 40)}${why}`;
  else if (e.what === "stopped") text = `${who} stopped this${why}`;
  return text && said(text);
}
export const said = (text) => ({ title: "", text: cut(text, MOST), state: null, buttons: [] });
export const lateNews = (t, clean = (s) => s) => said(`Nothing was heard from ${plain(clean(t.claim.by.name), 40)}'s MnM until its time ran out. This is free to take again.`);
export const checkNews = (t, c, clean = (s) => s) => said(`${plain(clean(t.by.name), 40)}'s MnM checked the work of ${plain(clean(t.result.by.name), 40)}'s MnM. ${c.ok ? "It passed." : "It did not pass."}`);

/** All tasks that aren't over, one line each. `rows`: [{ task, waits }]. */
export function board(rows, clean = (s) => s, command = "/mnm") {
  if (!rows.length) return `No task is open. Make one with ${command} task.`;
  const lines = [], state = { open: "free", taken: "being worked on", handed: "finished, waits for approval" };
  let size = 80;
  for (const { task: t, waits, ranOut: late } of rows) {
    const l = `${t.id}  ${plain(clean(t.title), 70)}: ${late ? "free again" : state[t.state]}, next is ${plain(clean(waits), 40)}`;
    if (size + l.length + 1 > MOST) break;
    size += l.length + 1; lines.push(l);
  }
  return `${lines.join("\n")}${rows.length > lines.length ? `\nand ${rows.length - lines.length} more` : ""}\nMore about one: ${command} status <its code>`;
}

/** `command`: what this chat calls it. */
export const HELP = (command) => `What you can do with ${command}:
tasks: every open task
task <title>: post a new one
status <code>: more about one task
take, stop, ask, answer, approve <code>: do that with a task
The code is at the end of each task's title. In a task's own thread you can leave it out.
In a task's thread a message that names this bot does the same, also while its computer is off: it is done when that is back, within a day. An edited message doesn't count: write a new one.
MnM reads no other messages.`;

// ---- forms

const LONG = 2900; // what every chat takes as filled-in text
const field = (id, label, more) => ({ id, label, ...more });
export const forms = {
  ask: (task) => ({ action: "ask", task, extra: "", title: "Ask about this task", fields: [field("text", "Your question", { long: true })] }),
  answer: (task, id = "") => ({ action: "answer", task, extra: id, title: "Answer the question", fields: [field("text", "Your answer", { long: true })] }),
  back: (task, commit) => ({ action: "back", task, extra: commit, title: "Send the work back", fields: [field("text", "What has to be better?", { long: true })] }),
  /** `check`: only for who owns the computer the command will run on. */
  task: ({ title = "", text = "", check = false } = {}) => ({ action: "task", task: "", extra: "", title: "New task", fields: [
    field("title", "What is it, in a few words?", { value: title.trim().slice(0, 100) }),
    field("text", "What has to be done?", { long: true, optional: true, value: text.length > LONG ? `${text.slice(0, LONG - 20)}\n[cut off here]` : text }),
    field("files", "Files it may change, with commas", { optional: true }),
    ...(check ? [field("check", "Command that checks it", { optional: true })] : []),
  ] }),
};
