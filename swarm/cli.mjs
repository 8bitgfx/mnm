// mnm swarm setup | steps | doctor | update | install | uninstall | models | check | start, ask, build, continue | status, wait, result, tell, stop | tasks, chat | notes | bench | improve | ui
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NOTES_MOST, TOLD_MOST } from "./mnm/agents/briefs.mjs";
import { goOn } from "./mnm/contact/carry.mjs";
import { home, LEVELS, loadConfig, MNM, t3Home, withLevel } from "./mnm/basics/config.mjs";
import { filesIn } from "./mnm/basics/files.mjs";
import * as F from "./mnm/contact/follow.mjs";
import * as N from "./mnm/memory/notes.mjs";
import { awake } from "./mnm/models/local.mjs";
import { readModels } from "./mnm/models/providers.mjs";
import { menu, rank, reason, thinking } from "./mnm/models/router.mjs";
import { addRule, findRules, ownWords, removeRule, rules as standing, USER } from "./mnm/memory/rules.mjs";
import { userSaid } from "./mnm/memory/thread.mjs";
import { inT3, launch } from "./mnm/contact/launch.mjs";
import { startable } from "./mnm/run/repo.mjs";
import { FOLDER, setSharing, share, sharing } from "./mnm/memory/share.mjs";
import { benchmarksAt, credits, loadBenchmarks, readRecord } from "./mnm/models/scores.mjs";
import * as shortlist from "./mnm/models/shortlist.mjs";
import { spawnDetached } from "./mnm/computer/service.mjs";
import { t3, t3Async } from "./mnm/basics/t3.mjs";
import { answer, people, tell } from "./mnm/contact/talk.mjs";
import { place } from "./mnm/computer/versions.mjs";
import { fit } from "./mnm/run/fit.mjs";
import { inWords, tuned, untune } from "./mnm/run/tune.mjs";
import { seen } from "./mnm/contact/wake.mjs";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const DIR = process.env.T3CODE_WORKFLOWS || path.join(t3Home(), "workflows");
const HELP = `${MNM} setup [--wait] [--t3code <folder>] [--t3-version <version>] | steps [--wait] | doctor | update [--check] | install | uninstall | models [--refresh] | ${shortlist.USAGE} | tools\
 | check "<claim>" [<file>...] [--diff [<commit>]] [--each <file>] [--notes <file>] [--project <folder>] [--models a,b] [--off free] [--json]\
 | ask "<question>" | build "<goal>" [--straight] [--notes <file>] [--project <folder>] [--models a,b] [--without c] [--off tests,debate,report] [--size small] [--reasoning low] [--user-away] [--wake] [--wait]\
 | continue <run> "<what's new>" [--notes <file>] [--wake] [--wait]\
 | status [<run>] | wait [<run>] [--for <minutes>] | result [<run>] [--full] | tell <run> [--to <name>] [--always] "<message>" | answer <run> "<what the user said>" | stop <run>\
 | keys [list | ask <name> --why "<what for>" [--url <page>] [--for <minutes>] | run <name>[,<name>] -- <command> | set <name> | remove <name>] | mods [list | library [--fresh] | find <words> | get <id> | ask <id or link> --why "<what for>" | wait <id> ["<condition>"] [--for <minutes>] | show <id> | act <id> <action> | new <folder> | check <folder> | add <folder or git link> [<id>] | on|off|remove <id>] (how to make one: mods help) | tasks [show|post|take|renew|release|done|ask|answer|say|stop|check|approve|back|inbox|name|use] (all about them: tasks help) | chat [setup discord|slack [--project <folder>] [--server <id>] [--move] | allow <user id> [name] | deny <user id> | off [discord|slack]] | notes [<folder>] [--open <id>] [--forget <id>] [--restore <id>] [--share on|off] | rules [<folder>] [--add "<rule>"] [--remove <id>] | tune [<folder>] [--reset] | state [<folder>] [<id>] | bench [<folder>] [--last <n>] [--json] | improve [list|note|show|fix|send|drop|off|ask|auto|undo|cases|evolve] | ui [--port <n>] [--background]`;

/** Returns what takes it back. */
async function install() {
  const helpers = Object.fromEntries(filesIn(path.join(SRC, "mnm")).map((f) => [f, path.join(SRC, "mnm", f)]));
  const back = await place(DIR, { flow: path.join(SRC, "mnm-swarm.ts"), helpers }, t3Async);
  console.log(`MNM SWARM INSTALLED (${DIR})`);
  return back;
}

async function uninstall(args) {
  if (args.length) throw new Error(`uninstall takes no options, so nothing was removed. "${args[0]}" is one. To remove MnM: ${MNM} uninstall`);
  await (await import("./app/setup.mjs")).remove(DIR);
  console.log(`MNM SWARM REMOVED. Your settings and runs are still in ${home()}.\nIn T3 Code, switch off View > Use Custom Frontend to get its own window back.`);
}

/** Who does what, with the kind of work and the reasoning level the workflow asks for. "others": prefers another maker than the Lead's. */
const WORK = [
  ["Lead", "council"], ["Wildcard", "wildcard", { need: "wildcard", effort: "medium", others: true }], ["Questioner", "manager", { need: "council", effort: "medium", others: true }], ["Dispatcher", "worker", { need: "quick", effort: "medium" }],
  ["Helper, looking things up", "worker", { need: "search", others: true }],
  ["worker, easy jobs", "worker", { difficulty: "easy" }], ["worker, medium jobs", "worker", { difficulty: "medium" }], ["worker, hard jobs", "worker", { difficulty: "hard" }],
  ["second try after a worker failed, and attempts at a score", "manager", { difficulty: "hard", need: "worker/hard", full: true }],
  ["Checker", "reviewer", { company: true }], ["Explainer, when no local model is on", "worker", { need: "plain" }],
];
async function models(args = []) {
  const fresh = flag(args, "--refresh"), aa = await loadBenchmarks({ fresh });
  if (args.length) return console.log(await shortlist.shortlist({ ...shortlist.parse(args), config: loadConfig() }));
  const config = withLevel(loadConfig(), "high"), all = await awake(readModels()), record = readRecord();
  const lead = rank({ role: "council", config, models: all, aa, record })[0]?.family;
  const busy = []; // as in a run: each pick counts those above it, so the work is spread
  for (const [name, role, { effort, others, company, ...o } = {}] of WORK) {
    const rows = rank({ role, ...o, avoidFamilies: others && lead ? [lead] : [], other: company ? lead : undefined, busy, config: thinking(config, role, effort), models: all, aa, record });
    console.log(`\n${name}${rows[0]?.effort ? ` (thinks: ${rows[0].effort})` : ""}`);
    if (rows[0]) console.log(`  why: ${reason(rows)}`);
    console.log(menu(rows) || "  none available");
    if (rows[0]) busy.push({ model: rows[0].model, family: rows[0].family });
  }
  console.log(Object.keys(aa).length ? `\nBenchmarks: ${credits().join("; ")}\nFetched ${new Date(Math.min(...Object.values(benchmarksAt()))).toISOString().slice(0, 10)}, renewed once a day or with models --refresh` : "\nNo benchmark data. Add a free Artificial Analysis key named AA_API_KEY.");
}

/** What --off can turn off, and the setting behind each. */
const PARTS = {
  questions: { ask: false }, debate: { council: { debate: false } }, pushes: { pushes: [] }, wildcard: { wildcard: false }, pulse: { pulse: false }, tests: { harshTests: false },
  review: { review: false }, score: { improve: false }, packs: { packs: false }, free: { freeModels: false }, report: { showAndTell: false },
};
const ALIAS = { bold: "wildcard", mods: "packs" };
/** Takes `--name value` out of the arguments. Null when it isn't there. */
function take(args, name) {
  const i = args.indexOf(name);
  if (i < 0) return null;
  const [, v] = args.splice(i, 2);
  if (!v) throw new Error(`${name} needs a value`);
  return v;
}
/** Takes a switch out of the arguments. True when it was there. */
function flag(args, name) {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
}
/** Only a person types in a terminal of their own. */
const byUser = () => !!process.stdout.isTTY;
/** What was piped in, if anything: an app can leave us an input that is open but has nothing to read. */
const piped = () => {
  if (process.stdin.isTTY) return "";
  try { return fs.readFileSync(0, "utf8").trim(); } catch (e) { if (e.code === "EAGAIN") return ""; throw e; }
};

const commas = (text) => text.split(",").map((x) => x.trim());

/** `mode`: plan has the council answer a question, build has the team make something. */
async function start(args, mode) {
  const waits = flag(args, "--wait");
  const file = take(args, "--notes"), notes = file && fs.readFileSync(file, "utf8").trim();
  const named = take(args, "--project"), project = path.resolve(named ?? ".");
  const only = take(args, "--models"), without = take(args, "--without"), size = take(args, "--size"), level = take(args, "--reasoning");
  const turnOff = take(args, "--off"), off = turnOff ? commas(turnOff).map((x) => ALIAS[x] ?? x) : [], away = flag(args, "--user-away");
  const straight = flag(args, "--straight");
  if (straight && mode === "plan") throw new Error("Nothing was started. --straight is for build: it goes straight to building what you describe exactly.");
  const wake = flag(args, "--wake") && process.env.T3CODE_THREAD_ID;
  if (wake === undefined) throw new Error("Nothing was started. --wake only works for an agent in a T3 Code thread. Use wait instead.");
  const typo = args.find((a) => /^--?[a-z][\w-]*(=\S*)?$/i.test(a));
  if (typo) throw new Error(`There is no option ${typo}. Nothing was started. See: ${MNM} --help`);
  const odd = off.find((x) => !PARTS[x]);
  if (odd) throw new Error(`--off doesn't know "${odd}". It takes ${Object.keys(PARTS).join(", ")}`);
  if (level && !Object.hasOwn(LEVELS, level)) throw new Error(`--reasoning takes ${Object.keys(LEVELS).join(", ")}`);
  const picked = Object.assign({}, mode && { mode }, ...off.map((x) => PARTS[x]), only && { only: commas(only) }, size && { size }, level && { effort: LEVELS[level] }, away && { away }, straight && { straight },
    without && { off: [...loadConfig().off, ...commas(without)] });
  const options = Object.keys(picked).length ? await (await import("./app/server.mjs")).runOptions(picked) : undefined;
  const goal = args.join(" ").trim() || piped();
  if (!goal) throw new Error(`Say what you want: ${MNM} ask "<question>" | build "<goal>" [--project <folder>]`);
  await startable(project).catch((e) => { throw new Error(`Nothing was started. ${project}: ${e.message}${named ? "" : " Name it with --project <folder>."}`); });
  const { run, added } = await launch({ project, goal, options, from: byUser() ? "user" : "agent", ...(notes && { notes }), ...(wake && { wake }), ...(process.env.T3CODE_THREAD_ID && { thread: process.env.T3CODE_THREAD_ID }) });
  await started(run, { added, wake, waits, notes });
}

/** Is one thing true? Answered here and now, without a run (check.mjs). */
async function check(args) {
  const C = await import("./mnm/checks/check.mjs"), file = take(args, "--notes"), each = take(args, "--each"), root = path.resolve(take(args, "--project") ?? ".");
  const only = take(args, "--models"), without = take(args, "--without"), off = take(args, "--off"), json = flag(args, "--json");
  if (off && off !== "free") throw new Error("Nothing was checked. check only knows --off free");
  const at = args.indexOf("--diff"), next = args[at + 1];
  // A commit or branch may follow, or else a file: one that is there is a file.
  const from = at < 0 ? null : next && !next.startsWith("-") && !fs.existsSync(path.resolve(root, next)) && spawnSync("git", ["rev-parse", "--verify", "--quiet", `${next}^{commit}`], { cwd: root, windowsHide: true }).status === 0 ? next : "HEAD";
  if (at >= 0) args.splice(at, from === next ? 2 : 1);
  const typo = args.find((a) => /^--?[a-z][\w-]*(=\S*)?$/i.test(a));
  if (typo) throw new Error(`There is no option ${typo}. Nothing was checked. See: ${MNM} --help`);
  const config = loadConfig();
  process.exitCode = await C.run({ root, diff: from, json, notes: file ? fs.readFileSync(file, "utf8") : "",
    claims: each ? C.claimsIn(fs.readFileSync(each, "utf8")) : args.length ? [{ claim: args[0], paths: [] }] : [], paths: each ? args : args.slice(1),
    config: { ...config, ...(only && { only: commas(only) }), ...(without && { off: [...config.off, ...commas(without)] }), ...(off && { freeModels: false }) } });
}

/** Says what the team will only read part of. Nothing is cut without a word. */
const tooLong = (what, text, most, rest) => (text?.length > most ? `NOTE: ${what} has ${text.length} characters. Each agent reads ${most} of them, from the start and the end, and is told that the other ${text.length - most} in the middle were left out${rest}.` : "");

/** What is said once a run is on its way. */
async function started(run, { added, wake, waits, notes, from }) {
  // Whoever starts a job wants to see it, so the panel's server wakes up with it. Only the installed copy: it is the one that stays.
  if (SRC === path.join(home(), "app", "swarm")) await ui(["--background"]).catch(() => {});
  if (added) console.log(`Added ${added} to the projects in T3 Code. Agents can only work in those.`);
  console.log(`MNM RUN ${run} STARTED${from ? `, going on from ${from}` : ""}. The user can follow it in the MnM panel in T3 Code. The outcome: ${MNM} wait ${run}\nUntil it ends the question is open, so don't answer it for the user yourself. After that, do.`);
  const had = standing(F.look(run).start?.project ?? ".").map((r) => r.text.toLowerCase()), fresh = byUser() ? [] : (await userSaid(process.env.T3CODE_THREAD_ID)).flatMap(findRules).filter((s) => !had.includes(s.toLowerCase())).slice(-3);
  if (fresh.length) console.log(`The user typed this in your chat. When it is a rule for every run and not only for now, add it: ${MNM} rules --add "<their sentence>"${fresh.map((s) => `\n- ${s}`).join("")}`);
  const long = tooLong("What the team was handed", notes, NOTES_MOST, ", and where the whole text is");
  if (long) console.log(long);
  if (wake) console.log("This thread gets a message when it ends. Its questions for the user are asked in the MnM panel. So you can finish your turn.");
  if (waits) await wait([run]);
}

/** A new run that goes on from a finished one, with what is new. It knows what the earlier one asked, found, left open and wrote down. */
async function goOnWith(args) {
  const waits = flag(args, "--wait"), file = take(args, "--notes"), more = file ? fs.readFileSync(file, "utf8") : "";
  const wake = flag(args, "--wake") && process.env.T3CODE_THREAD_ID;
  if (wake === undefined) throw new Error("Nothing was started. --wake only works for an agent in a T3 Code thread. Use wait instead.");
  const typo = args.find((a) => /^--?[a-z][\w-]*(=\S*)?$/i.test(a));
  if (typo) throw new Error(`There is no option ${typo}. Nothing was started. See: ${MNM} --help`);
  const [id, ...words] = args;
  if (!id) throw new Error(`${MNM} continue <run> "<what's new>" [--notes <file>]`);
  const from = F.findRun(id), what = words.join(" ").trim() || piped();
  const { options, ...input } = goOn(from, { what, notes: more });
  const ok = await (await import("./app/server.mjs")).runOptions(options);
  const thread = process.env.T3CODE_THREAD_ID ?? input.thread;
  const { run, added } = await launch({ ...input, options: ok, from: byUser() ? "user" : "agent", ...(wake && { wake }), ...(thread && { thread }) });
  await started(run, { added, wake, waits, notes: input.notes, from });
}

/** A run by the start of its id. When it has no log, T3 Code says what became of it. */
async function known(id) {
  try { return { run: F.findRun(id) }; } catch (e) {
    const there = await inT3(id);
    if (!there) throw e;
    return { run: there.run, id: there.id, says: `MNM RUN ${there.run} never got going. T3 Code says: ${there.status}${there.detail ? `, ${there.detail}` : ""}` };
  }
}
const show = (how) => async ([id]) => { const r = await known(id); console.log(r.says ?? await how(r.run)); };
/** What a run used, in one line, or with a line for each AI. */
async function used(run, full) {
  const { spend, inWords, line } = await import("./mnm/reports/spend.mjs"), s = await spend(run);
  return s?.agents.length ? `\nUsed: ${inWords(s)}\n${full ? s.models.map((m) => `- ${line(m)}\n`).join("") : ""}` : "";
}

async function wait(args) {
  const most = take(args, "--for"), minutes = most && Number(/^(\d+)m?$/.exec(most)?.[1]), [id] = args;
  if (most && !minutes) throw new Error("--for takes minutes, such as 90");
  // A run that was just started may not have written anything yet. The start of an id names a run, as in status and result.
  const there = () => { try { F.findRun(id); return true; } catch (e) { return e.message.startsWith("More than one"); } };
  for (let i = 0; i < 60 && id && !there(); i++) await new Promise((r) => setTimeout(r, 1000));
  const { run, says } = await known(id);
  if (says) { process.exitCode = 1; return console.log(says); }
  const ok = await F.wait(run, console.log, 2000, minutes ? minutes * 60000 : Infinity);
  process.exitCode = ok === null ? 2 : ok ? 0 : 1;
  if (ok === null) console.log(`STILL GOING after ${minutes} minutes. To go on waiting, run the same command again.`);
  console.log(F.result(run) + (ok === null ? "" : await used(run)));
  seen(run); // this agent has the ending now, so it gets no message about it
}

async function say(args) {
  const to = take(args, "--to") ?? "all", always = flag(args, "--always"), [id, ...words] = args, run = F.findRun(id);
  const text = words.join(" ").trim() || piped();
  if (!text) throw new Error(`${MNM} tell ${run} [--to <name>] "<message>". In this run: ${["all", ...people(run).map((p) => p.who)].join(", ")}`);
  const long = tooLong("Your message", text, TOLD_MOST, ". Put the rest in a file in the project and name it in the message");
  const reply = await tell(run, { from: byUser() ? USER : "The user's agent", to, text, always });
  if (long) console.log(long);
  console.log(reply ?? "PASSED ON. They read it at the start of their next step.");
}

/** What the user told their agent, for the question that is open. */
async function reply([id, ...words]) {
  if (!id || !words.length) throw new Error(`${MNM} answer <run> "<what the user said>"`);
  console.log(`PASSED ON, as the answer to: ${await answer(F.findRun(id), words.join(" "))}`);
}

async function halt([id]) {
  const r = await known(id), { run } = r, t3Id = r.id ?? F.look(run).start?.runId;
  if (!id || !t3Id) throw new Error(`${MNM} stop <run>`);
  if (!r.id && F.look(run).end) return console.log(`${run} is over already. Nothing to stop.`);
  t3(["workflow", "cancel", t3Id, "--reason", "Stopped from the command line"]);
  console.log(`STOPPED ${run}`);
}

const rootOf = (folder = ".") => {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: folder, encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error(`${path.resolve(folder)} is not a folder in a git project. Name the project: rules <folder>, notes <folder>, bench <folder>.`);
  return path.resolve(r.stdout.trim());
};

/** What the user wants kept in every run of a project. Anyone may read them. An agent adds one only in the words the user typed in its chat, and only the user removes one. */
async function rules(args) {
  const add = take(args, "--add"), gone = take(args, "--remove"), root = rootOf(args[0]);
  if (gone && !byUser()) throw new Error("Only the user removes a rule: in the MnM panel under Settings, or in a terminal of their own");
  if (add && !byUser()) {
    const theirs = ownWords(await userSaid(process.env.T3CODE_THREAD_ID), add);
    if (!theirs) throw new Error("Only the user makes rules. You can write one down when they typed it in this T3 Code chat in the last day: give the whole sentence, word for word. Otherwise they add it in the MnM panel under Settings");
    return console.log(`RULE ${addRule(root, theirs).id} ADDED, in the user's own words: "${theirs}"\nEvery run in this project keeps it from now on. Tell the user in one short sentence; they can remove it in the MnM panel under Settings.`);
  }
  if (add) return console.log(`RULE ${addRule(root, add).id} ADDED`);
  if (gone) { removeRule(root, gone); return console.log(`RULE ${gone} REMOVED`); }
  for (const r of standing(root)) console.log(`${r.id}  ${r.text}`);
  if (!standing(root).length) console.log(`No rules yet. Add one with: ${MNM} rules [<folder>] --add "<rule>"`);
}

/** What MnM changed about itself for a project, and back to normal with --reset. */
function tuning(args) {
  const reset = args.includes("--reset"), root = rootOf(args.find((a) => a !== "--reset"));
  if (reset) { untune(root); return console.log("BACK TO NORMAL. MnM learns again from the next runs."); }
  const t = tuned(root);
  console.log(`A worker's turn: ${t.minutes} minutes. Test files side by side: ${t.lanes >= 256 ? "as many as the computer can take" : `at most ${t.lanes}`}.${t.why.map((c) => `\n- ${c.at.slice(0, 10)} ${inWords(c)}`).join("")}`);
  for (const [from, who] of [["user", "When you start a run"], ["agent", "When an agent starts one"]]) {
    const { changes } = fit(loadConfig(), { root, from });
    console.log(`\n${who}:${changes.length ? changes.map((c) => `\n- ${c.plain}`).join("") : " as in your settings."}`);
  }
}

/** What runs in a project, what is odd and what each command should take. The agents act on it with `kit state`. */
async function state(args) {
  const S = await import("./mnm/kit/state.mjs"), id = args.find((a) => /^(?:p\d+|[0-9a-f]{6})$/.test(a) && !fs.existsSync(a)), root = rootOf(args.find((a) => a !== id && fs.existsSync(a)));
  const at = F.latest(root);
  console.log(await S.state(root, id ? [id] : [], { run: at, events: at ? F.look(at).events : [] }));
}

/** What earlier runs noted about a project. */
async function notes(args) {
  const id = take(args, "--forget"), open = take(args, "--open"), back = take(args, "--restore"), turn = take(args, "--share"), root = rootOf(args[0]);
  if (turn) {
    if (!["on", "off"].includes(turn)) throw new Error("--share takes on or off");
    await setSharing(root, turn === "on");
    return console.log(turn === "on"
      ? `SHARING NOTES IN THIS REPO, in ${FOLDER}/. They travel with your commits. Everyone who can open the repo can read them: your goals, what was decided and what failed.`
      : `NOT SHARING NOTES ANY MORE. What is in ${FOLDER}/ stays until you delete it.`);
  }
  const book = N.all(root);
  if (open) {
    const n = book.find((x) => x.id === open);
    if (!n) throw new Error(`No note ${open}`);
    return console.log([`${N.KINDS[n.kind]}${n.end ? `, ${N.ENDS[n.end]}` : ""}. ${[n.by, n.model, n.run, n.at.slice(0, 10)].filter(Boolean).join(", ")}`, N.fullText(root, n) || [n.text, n.why].filter(Boolean).join("\n\n"), n.from?.length && `Came from: ${n.from.join(", ")}`].filter(Boolean).join("\n\n"));
  }
  if (back) {
    if (!book.some((n) => n.id === back && n.replaced)) throw new Error(`No note ${back} that another one replaced`);
    N.restore(root, back);
    return console.log(`BACK AGAIN ${back}`);
  }
  if (id) {
    if (!book.some((n) => n.id === id)) throw new Error(`No note ${id}`);
    if (standing(root).some((r) => r.id === id)) return await rules([root, "--remove", id]);
    N.forget(root, id, "the user removed it");
    share(root);
    return console.log(`FORGOTTEN ${id}`);
  }
  for (const n of book) console.log(`${n.id}  ${N.KINDS[n.kind]}${n.end ? `, ${N.ENDS[n.end]}` : ""}${n.shared ? " (from the repo, unchecked)" : n.proven ? "" : " (unchecked)"}: ${n.text}${n.why ? ` Why: ${n.why}` : ""}${n.replaced ? ` REPLACED by ${n.replaced.by}: ${n.replaced.why}` : ""}`);
  console.log(book.length ? `\n${N.bookFile(root)}` : "No notes yet. Runs write them.");
  if (sharing(root).on) console.log(`Shared in this repo, in ${FOLDER}/`);
}

/** What the user's own runs say: how many worked, where the time went, what was wasted and what to change. */
async function bench(args) {
  const json = flag(args, "--json"), last = take(args, "--last"), limit = last ? Number(last) : 100;
  if (!Number.isInteger(limit) || limit < 1) throw new Error("--last takes how many runs, such as 20");
  const typo = args.find((a) => a.startsWith("-"));
  if (typo) throw new Error(`There is no option ${typo}. See: ${MNM} --help`);
  const B = await import("./mnm/reports/bench.mjs"), { spend } = await import("./mnm/reports/spend.mjs");
  const { ids, ...report } = B.analyze({ limit, ...(args[0] && { project: rootOf(args[0]) }) });
  const tokens = await B.tokensByRole(ids, spend);
  console.log(json ? JSON.stringify({ holds: "counts, times and model names. No goals, code or folders.", ...report, tokens }, null, 2) : B.formatReport(report, tokens));
}

/** The panel's server. Says so and stops when one is already running. */
async function ui(args) {
  const at = args.indexOf("--port");
  const port = Number(at >= 0 ? args[at + 1] : 47821);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("--port needs a number from 1 to 65535");
  const { healthy, retire, startServer } = await import("./app/server.mjs");
  const url = `http://127.0.0.1:${port}`;
  if (!(await retire(port))) throw new Error(`An older panel server is still running on ${url}. Stop it (or restart the computer), then run this again.`);
  if (await healthy(port)) return console.log(`MNM SWARM PANEL SERVER ALREADY RUNNING (${url})`);
  if (args.includes("--background")) {
    fs.mkdirSync(home(), { recursive: true });
    const file = path.join(home(), "server.log"); // says why, if it ever stops
    spawnDetached(process.execPath, [fileURLToPath(new URL("./app/server.mjs", import.meta.url)), "--port", String(port)], { cwd: home(), log: file });
    for (let i = 0; i < 30; i++) {
      if (await healthy(port)) {
        console.log(`MNM SWARM PANEL SERVER STARTED (${url})`);
        // T3 Code has only just opened, so this is the moment for a panel that an update left ready.
        const U = await import("./app/update.mjs");
        if (!U.updating()) U.showPanel();
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`The server did not come up on ${url}. Run "${MNM} ui" to see why.`);
  }
  await startServer(port);
  console.log(`MNM SWARM PANEL SERVER (${url}). Ctrl+C stops it.`);
}

async function tools() {
  const { tools, missing, extras } = await (await import("./mnm/computer/tools.mjs")).getTools();
  console.log(`MNM SWARM TOOLS READY: ${tools.map((t) => t.name).join(", ") || "none"}`);
  if (missing.length) console.log(`Could not run here: ${missing.join(", ")}`);
  if (extras?.workmaxxing) console.log(`Workmaxxing: ${extras.workmaxxing.note}`);
  if (extras?.fastsh && !extras.fastsh.skipped) console.log(`fastsh MCP: ${extras.fastsh.note}`);
}

const COMMANDS = {
  async setup(args) {
    const s = await import("./app/setup.mjs");
    await s.setup(args, { install });
    if (!args.includes("--no-steps") && !process.env.MNM_UPDATE) await s.steps({ wait: !!process.stdout.isTTY });
  },
  async steps(args) { if (!(await (await import("./app/setup.mjs")).steps({ wait: args.includes("--wait") })) && args.includes("--wait")) process.exitCode = 1; },
  finish: async () => { await (await import("./app/setup.mjs")).finish(); },
  doctor: async () => (await import("./app/doctor.mjs")).report(),
  update: async (args) => (await import("./app/update.mjs")).update(args),
  async install() {
    await install();
    console.log("Turn on Settings > Labs > Workflows in T3 Code.");
    console.log(`The panel: "${MNM} setup" puts it inside T3 Code, "${MNM} ui --background" serves it on http://127.0.0.1:47821`);
  },
  async ui(args) {
    await ui(args);
    // T3 Code has just opened, maybe as a newer version.
    if (args.includes("--background")) try { (await import("./app/setup.mjs")).catchUp(); } catch {}
  },
  improve: async (args) => (await import("./app/improve.mjs")).improve(args, { save: (await import("./app/server.mjs")).saveConfig }),
  tasks: async (args) => (await import("./app/tasks.mjs")).tasks(args, { byUser }),
  mods: async (args) => (await import("./app/mods.mjs")).mods(args, { byUser }),
  keys: async (args) => (await import("./app/keys.mjs")).keys(args, { byUser, running: async () => (await import("./app/server.mjs")).healthy(),
    serve: async () => { if (SRC === path.join(home(), "app", "swarm")) await ui(["--background"]).catch(() => {}); } }),
  chat: async (args) => (await import("./app/chat.mjs")).chat(args, { byUser: byUser(), running: async () => (await import("./app/server.mjs")).healthy(),
    serve: async () => { if (SRC === path.join(home(), "app", "swarm")) await ui(["--background"]).catch(() => {}); } }), // only the installed copy: it is the one that stays
  uninstall, tools, models, check, notes, rules, state, tune: tuning, bench, wait, tell: say, answer: reply, stop: halt,
  start: (args) => start(args), ask: (args) => start(args, "plan"), build: (args) => start(args, "build"), continue: goOnWith,
  status: (args) => (args.length ? show(F.status)(args) : console.log(F.overview())), result: (args) => { const full = args.includes("--full"); return show(async (run) => { const text = F.result(run, full) + await used(run, full); seen(run); return text; })(args.filter((a) => a !== "--full")); },
};

/** Options that take a value. `--name=value` means the same as `--name value`, and must not end up in the question. */
const VALUED = /^(--(?:smart|fast|cheap|focus|notes|project|models|without|size|reasoning|off|to|for|diff|each|port|last|open|forget|restore|share|add|remove|t3code|t3-version))=(.*)$/s;
const [cmd = "", ...given] = process.argv.slice(2).filter((a, i) => !(i === 0 && a === "swarm"));
// What `answer` and `improve` are handed is the user's own words, and `keys` a whole command.
const rest = ["answer", "improve", "keys"].includes(cmd) ? given : given.flatMap((a) => VALUED.exec(a)?.slice(1) ?? [a]);
try {
  if (cmd !== "keys" && (rest.includes("--help") || rest.includes("-h"))) console.log(HELP);
  else if (Object.hasOwn(COMMANDS, cmd)) await COMMANDS[cmd](rest);
  else { console.log(HELP); process.exitCode = cmd ? 2 : 0; }
} catch (e) { console.error(`mnm swarm: ${(e.stderr || e.message).toString().trim()}`); process.exit(1); }
