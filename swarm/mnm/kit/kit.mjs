// Small helpers for the agents: less reading, no second version of what exists. `node kit.mjs` lists them.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { capCommand, runnerWorkers } from "../checks/cap.mjs";
import { card } from "../memory/cards.mjs";
import { cite } from "./cite.mjs";
import * as C from "./code.mjs";
import { home, loadConfig, merge } from "../basics/config.mjs";
import { sections } from "../agents/contract.mjs";
import { docs } from "./docs.mjs";
import { elsewhere } from "./elsewhere.mjs";
import { graph } from "./graph.mjs";
import { jsonLines, readText, sweep } from "../basics/files.mjs";
import * as L from "../memory/library.mjs";
import { expect, watch } from "../checks/observe.mjs";
import { reading } from "../memory/reading.mjs";
import { blobs } from "../run/repo.mjs";
import { note, runFile } from "../run/runs.mjs";
import { git, sh } from "../basics/shell.mjs";
import * as S from "../models/shortlist.mjs";
import { inTurn, waitLine } from "../computer/slots.mjs";
import { shrink } from "./shrink.mjs";
import { matches, outline, seek, squeeze } from "./squeeze.mjs";
import { ready, use } from "../computer/tools.mjs";

export const KIT = fileURLToPath(import.meta.url).replace(/\\/g, "/");
const HELP = `kit find <words>           functions and types that fit, with file and line
kit graph <names>          functions, types or files: their source, what calls them and what a change reaches. --callers <name>, --impact <name>: only that
kit elsewhere <words>      the same in the user's other projects, and what was learned there
kit library find <words>   plans, experiments, results and documents of this project that fit
kit library read <id>      one of them in full, with what it came from and led to
kit before <words>         was this tried or built here before, how did it end, with its number. Ask before you try something
kit card <file>            what is where in a long file, in short
kit contract [number]      the contract of this run, or one part of it
kit promises               the hidden test files here that quote no promise of this run, and so won't count
kit map [file or folder]   what is where in a file, or what each file defines
kit same [base]            new functions that look like existing ones
kit tests [base]           test files that reach what changed, nearest first
kit check [base]           lint and only the tests that reach your change, as MnM checks it after you
kit run -- <command>       waits its turn, caps runner workers, and shows only what failed; the full output is kept. --about "<words>" before the --: shows the lines that fit instead. --quick before the --: for what ends within 2 minutes, which hardly waits and is stopped after that
kit long -- <command>       the same for what takes minutes: it goes on by itself, and this answers when it is done. Not done after 9 minutes: kit long <id> waits on. Give the call 10 minutes, or say --for <minutes> first. --wake first: answers at once, and a message comes when it is done
kit each <cases> -- <command with CASE in it>
                           one command for many cases side by side: words, 1..20, '*.json', --list <file>. A line for each as it ends, failures in full last. --cores <n>: what one case needs. --alone: one by one, for timing. --stop-after <n> failures, --for <minutes>
kit race --versions a,b,c --better lower|higher <cases> -- <command with VERSION and CASE in it>
                           which version of a solver is better, on the same cases side by side. Each run ends with a line {"valid":true,"score":1}, or --score 'cost: ([0-9.]+)' finds the number in what it prints. Clear losers stop early; one table and a winner, if there is one. --seconds <n>: the solver's time limit, put where SECONDS stands. --screen <n>: first all with that short limit, then the better half. --base <version>, --cores and --memory <GB> of one run, --jobs, --for <minutes>, --no-probe
kit try --like '<one case as JSON, or a file with it>' [--seed 1] [--cases 500] [--for <seconds>] -- <command>
                           looks for a case that breaks a rule, and makes it small. The command gets a file with one case as its last word: exit 0 holds, 77 doesn't count, else broken. Ends with 0 none found (no proof), 1 found, 2 unknown
kit state [<id> [stop|again|cause|expect "<why>"]]
                           what runs now, what is slower than it should be or fails, what each command normally takes. Act on a line by its id
kit expect <id> yes|<seconds> "<why>"   that is how long it takes here, so nobody is asked again. kit expect: what was set; kit expect <id> drop
kit log <id> [words]       that output again: the lines that fit these words best, or all of it
kit docs <package> <question>  how the installed version of a library works
kit ${S.USAGE}
                           the five best models for a job, by what it needs, with their numbers
kit cite <paper>           does it exist, and was it retracted (title, DOI or arXiv id)
kit tune <minutes|lanes> <number> --why "<what you measured>"   how long workers get here, and how many test files run side by side. kit tune alone: what is set
kit mnm "<what happened>"   notes a problem with MnM itself: [--did "<...>"] [--expected "<...>"] [--wish]`;

const QUICK = Math.max(1, Number(process.env.MNM_QUICK_MS) || 120000); // the most a --quick command may take
const outDir = () => path.join(home(), "out");
const root = () => git(process.cwd(), "rev-parse", "--show-toplevel");
const say = (xs, none) => console.log(xs.length ? xs.join("\n") : none);

/** Keeps a full output for a day and returns its id. */
function keep(text) {
  fs.mkdirSync(outDir(), { recursive: true });
  sweep(outDir(), 86400000);
  const id = Date.now().toString(36) + process.pid.toString(36);
  fs.writeFileSync(path.join(outDir(), `${id}.log`), text);
  return id;
}

/** The run this is for, from `--run <id>`. Only one that exists: a log is never started here. */
let run = "";
/** Who asks, from `--me <key>`: the run's code knows their role. Their thread says what they already read. */
let me = "";
const reader = () => ({ run, me, thread: process.env.T3CODE_THREAD_ID?.trim() || undefined });
/** The folder whose library this is. Agents work in copies, and a copy has no book of its own. */
const project = async () => (run && L.projectOf(run)) || root();
/** Says in a line or two what else may matter for what was asked, or for what this AI wrote last. Never worth failing over. */
async function hint(...texts) {
  if (!run || !me) return;
  try { for (const l of L.asHint(await L.offer(L.projectOf(run), reader(), { texts, cwd: process.cwd() }))) console.log(l); } catch {}
}

/** Tells the run's log how much shorter the output became. Never worth failing over. */
function saved(what, from, to) {
  if (!run || to >= from) return;
  try { note(run, { type: "saved", what: what.slice(0, 80), from, to }); } catch {}
}

/** The words as one command again. What had spaces or signs in it was in quotes, and has to be again. */
const inLine = (place) => { const l = waitLine(place); if (l) console.log(l); };
const quoted = (w) => (process.platform === "win32" ? `"${w.replace(/(\\*)"/g, '$1$1\\"')}"` : `'${w.replaceAll("'", "'\\''")}'`);
const asTyped = (words) => (words.length < 2 ? words.join("") : words.map((w) => (/^(?:[|;<>]|&&|\|\|)$/.test(w) || /^[^\s&|<>()^;*'"$`]+$/.test(w) ? w : quoted(w))).join(" "));

/** One function per command, called with the words after it. */
const COMMANDS = {
  async find(words) {
    const found = C.search(await C.index(await root()), words.join(" "), 10);
    say(found.map((s) => C.line(s) + (s.doc ? `  // ${s.doc.slice(0, 100)}` : "")), "Nothing like that here.");
  },

  graph: async (words) => console.log(await graph(await root(), words)),

  async elsewhere(words) {
    say(await elsewhere(await project(), words.join(" ")), "Nothing like that in the other projects.");
  },

  async library([what, ...words]) {
    if (what === "read") return console.log(L.read(await project(), words[0], reader(), process.cwd()));
    if (what !== "find" || !words.length) throw new Error("kit library find <words>, or kit library read <id>");
    const { as } = reading(await project(), reader());
    say(await L.find(await project(), words.join(" "), as, process.cwd()), "Nothing about that in the library.");
  },

  async before(words) {
    const at = await project(), { as } = reading(at, reader());
    say((await L.doneBefore(at, words.join(" "), { as, cwd: await root(), n: 5 })).map((x) => `${x.id}  ${x.line}`), "Nothing like that was tried here.");
  },

  async card([file = ""]) {
    const f = file.replace(/\\/g, "/").replace(/^\.\//, "");
    console.log(card(await project(), await blobs(await root()), f) || `No card for ${f || "that"}, or the file has changed since. kit map ${f} lists what it defines.`);
  },

  async promises() {
    const { unpromised } = await import("../checks/promised.mjs"), events = jsonLines(readText(runFile(run))), plan = events.findLast((e) => e.type === "plan" && e.contract);
    if (!plan) throw new Error("This run has no contract yet.");
    const odd = unpromised(await root(), [events.find((e) => e.type === "start")?.goal, plan.contract, ...(plan.acceptance ?? []), ...(plan.answers ?? [])]);
    console.log(odd.length ? `These quote no words of the goal, the contract or the promises after "Promise:", so they won't count:\n${odd.join("\n")}` : "Every hidden test file quotes a promise.");
  },

  async contract([n]) {
    const { contract } = jsonLines(readText(runFile(run))).findLast((e) => e.type === "plan" && e.contract) ?? {}, all = contract && sections(contract);
    if (!all) throw new Error("This run has no contract yet.");
    if (n && !all[n - 1]) throw new Error(`The contract has ${all.length} parts.`);
    console.log(n ? all[n - 1].text : contract);
  },

  async map([folder = ""]) {
    // From where it was typed when that exists there, or else from the top of the project.
    const top = await root(), here = path.resolve(folder), from = folder && fs.existsSync(here) ? path.relative(top, here) : folder;
    const by = new Map(), under = from.replace(/\\/g, "/").replace(/^\.\/?|\/$/g, "");
    for (const s of await C.index(top)) {
      if (under && s.file !== under && !s.file.startsWith(`${under}/`)) continue;
      by.set(s.file, [...(by.get(s.file) ?? []), `  ${s.line} ${s.sig.slice(0, 110)}`]);
    }
    const lines = [...by].flatMap(([f, xs]) => [f, ...xs]);
    const short = [...by].map(([f, xs]) => `${f} (${xs.length})`).slice(0, 250);
    say(lines.length > 250 ? [...short, "Big project: give a folder or file to see more."] : lines, "No code found there.");
  },

  async same([base = "HEAD"]) {
    const twins = await C.doubles(await root(), base, 10);
    say(twins.map((t) => `${Math.round(t.score * 100)}% ${C.line(t.a)}\n     ${C.line(t.b)}`), "No doubles found.");
  },

  async tests([base = "HEAD"]) {
    const dir = await root();
    const changed = `${await git(dir, "diff", "--name-only", base)}\n${await git(dir, "ls-files", "-o", "--exclude-standard")}`;
    const reached = await C.reach(dir, [...new Set(changed.split("\n").filter(Boolean))]);
    say(reached, "No test imports what changed (or the language isn't supported). Run them all.");
  },

  async check([base]) {
    const dir = await root(), dirty = await git(dir, "status", "--porcelain");
    const changed = `${await git(dir, "diff", "--name-only", base ?? (dirty ? "HEAD" : "HEAD~1"))}\n${await git(dir, "ls-files", "-o", "--exclude-standard")}`.split("\n").filter(Boolean);
    const { runChecks } = await import("../checks/gates.mjs"), { results, ok } = await runChecks(dir, { changed, near: true, by: { run, me }, odd: (l) => console.log(l) });
    for (const r of results) console.log(`${r.ok ? "ok    " : "FAILED"} ${r.name}${r.cmd ? `: ${r.cmd}` : ""}${r.cached ? " (passed before on exactly these files; to run it again: kit run)" : ""}${r.flaky ? `\n  Failed among the others and passed alone, so not your change: ${r.flaky.join("; ")}` : ""}${r.ok ? "" : `\n${r.log}`}`);
    process.exitCode = ok ? 0 : 1;
  },

  async run(words) {
    let about = "", quick = false;
    for (;;) if (words[0] === "--about") about = words.splice(0, 2)[1] ?? ""; else if (words[0] === "--quick") quick = !!words.shift(); else break;
    const command = asTyped(words[0] === "--" ? words.slice(1) : words);
    if (!command) throw new Error("Say what to run: kit run -- npm test");
    const capped = capCommand(command, process.cwd());
    const light = quick || !/[;&|]/.test(command) && command.match(/\S+\.(?:test|spec)\.\w+|\btest_\w+\.py|\w+_test\.py/g)?.length === 1; // one test file
    const judge = !!me && reading(await project(), reader()).as === "judge"; // whoever builds doesn't get to see what the judges run
    const r = await inTurn(() => watch({ dir: process.cwd(), cmd: command, by: { run, me }, hidden: judge, late: (l) => console.log(l) }, async (began) => {
      const r = await sh(capped.cmd, process.cwd(), { timeout: quick ? QUICK : 1800000, env: capped.env, began }), json = r.out.length > 3500 ? outline(r.out) : null;
      return { ...r, json, log: keep(json ? JSON.stringify(JSON.parse(r.out), null, 1) : r.out) }; // one endless line can't be searched
    }), { light, wait: inLine });
    const { json, log: id } = r;
    const short = (about && r.out.length > 1500 ? seek(r.out, about.split(/\s+/)) : json) ?? squeeze(shrink(r.out, command), r.ok ? 900 : undefined);
    console.log(`${short.trim()}\n[exit ${r.code}${short.length < r.out.length ? `; full output: kit log ${id} <words>` : ""}]`);
    for (const l of r.odd) console.log(l);
    if (quick && r.late) console.log("Too long for --quick, so it was stopped. Run it without --quick.");
    saved(command, r.out.length, short.length);
    await hint(about, r.ok ? "" : short);
    process.exitCode = r.ok ? 0 : 1;
  },

  /**
   * Waits for a long command without anybody looking: each look makes an AI read its whole memory again. In one build of 392 million tokens 97% was
   * that, and up to half of what its workers did was looking whether something was done. The command goes on when the call that waits is cut off.
   */
  async long(words) {
    let minutes = 9, wake = false;
    for (;;) if (words[0] === "--for") minutes = Math.min(60, Math.max(0.01, Number(words.splice(0, 2)[1]) || 9)); else if (words[0] === "--wake") wake = !!words.shift(); else break;
    let [id = ""] = words;
    const at = (what) => path.join(outDir(), `${id}.${what}`);
    if (!/^l[a-z0-9]+$/.test(id) || !fs.existsSync(at("long"))) {
      const own = ["each", "race"].includes(words[0]), command = own ? words[0] : asTyped(words[0] === "--" ? words.slice(1) : words);
      const turn = wake ? (await (await import("../memory/thread.mjs")).turnsNow()).find((t) => t.thread === reader().thread && t.takes) : null; // a message is only for the turn that asked
      if (!command || /^l[a-z0-9]+$/.test(command)) throw new Error("Say what to run: kit long -- python bench.py. Or which one to wait for: kit long <id>");
      fs.mkdirSync(outDir(), { recursive: true });
      sweep(outDir(), 86400000);
      id = `l${Date.now().toString(36)}${process.pid.toString(36)}`;
      const out = fs.openSync(at("long"), "w");
      const p = spawn(process.execPath, [KIT, ...(run ? ["--run", run] : []), ...(me ? ["--me", me] : []), ...(own ? words : ["run", "--", command])], { detached: true, windowsHide: true, stdio: ["ignore", out, out], env: { ...process.env, ...(turn && { MNM_WAKE: JSON.stringify({ thread: turn.thread, turn: turn.turn, id }) }) } });
      fs.closeSync(out);
      fs.writeFileSync(at("pid"), String(p.pid));
      p.unref();
      if (turn) return console.log(`Started. Go on with other work: a message comes when it is done. The result: kit long ${id}`);
      if (wake) return console.log(`Started, but no message can reach you here. Go on with other work, then: kit long ${id}`);
      console.log(`Started. If this call is cut off, it goes on: kit long ${id}`);
    }
    const LATE = /^LATE: .*/m, told = LATE.test(readText(at("long"))); // once: whoever waits on after that knows
    const alive = () => { try { process.kill(Number(readText(at("pid"))), 0); return true; } catch (e) { return e.code === "EPERM"; } };
    for (const end = Date.now() + minutes * 60000; ;) {
      const text = readText(at("long")), code = /^\[exit (-?\d+)/m.exec(text)?.[1];
      if (code !== undefined || !alive()) { console.log(readText(at("long")).trim() || "It ended without a word."); process.exitCode = code === "0" ? 0 : 1; return; }
      const late = !told && LATE.exec(text)?.[0];
      if (late) return console.log(`${late}\nWait on: kit long ${id}`);
      if (Date.now() >= end) return console.log(`Still running after ${Math.round((Date.now() - fs.statSync(at("pid")).mtimeMs) / 60000)} min. Do other work, or wait on: kit long ${id}`);
      await new Promise((r) => setTimeout(r, Math.min(1000, minutes * 30000)));
    }
  },

  async each(words) {
    const E = await import("./each.mjs"), o = E.parse(words);
    const { ok, text } = await inTurn(() => E.each(o, { line: asTyped, say: (l) => console.log(l), keep, squeeze }), { ...(o.alone && { limit: 1 }), wait: inLine });
    console.log(text);
    process.exitCode = ok ? 0 : 1;
  },

  async race(words) {
    const R = await import("./race.mjs"), o = R.parse(words);
    const { ok, text } = await inTurn(() => R.race(o, { line: asTyped, say: (l) => console.log(l), keep }), { wait: inLine });
    console.log(text);
    process.exitCode = ok ? 0 : 1;
  },

  /** Unlike elsewhere, 1 means a case was found, so whatever goes wrong here ends with 2. */
  async try(words) {
    try {
      const T = await import("../checks/try.mjs"), { command, ...o } = T.parse(words), { cmd, env } = capCommand(asTyped(command), process.cwd(), { workers: 1 }); // the cases are what runs side by side
      const { code, text } = await inTurn(() => T.attempt({ ...o, cmd, env, dir: process.cwd(), lanes: runnerWorkers(), quote: quoted, keep: outDir() }), { wait: inLine });
      console.log(text);
      process.exitCode = code;
    } catch (e) { console.log(`UNKNOWN: ${e.message}`); process.exitCode = 2; }
  },

  async state(words) {
    const S = await import("./state.mjs"), where = process.cwd();
    const out = await S.state(where, words, { run, me, project: await project(), events: run ? jsonLines(readText(runFile(run))) : [], again: (c, at) => { process.chdir(at); return COMMANDS.run(["--", c]); } });
    if (out) console.log(out);
  },
  expect: (words) => console.log(expect(process.cwd(), words, { run, me })),

  async log([id = "", ...words]) {
    if (!/^[a-z0-9]+$/.test(id)) throw new Error("kit log <id> [words]");
    const text = fs.readFileSync(path.join(outDir(), `${id}.log`), "utf8"), lines = text.split("\n");
    if (words.length) return console.log(seek(text, words));
    const more = lines.length > 200 ? [`[lines 1 to 200 of ${lines.length}: add words to search the rest]`] : [];
    say([...lines.slice(0, 200), ...more], "(empty)");
  },

  docs: async ([pkg, ...question]) => console.log(await docs(process.cwd(), pkg, question.join(" "))),

  /** With the settings of this run and what its Dispatcher said it needs, so that it shows whom the run would really take. */
  async models(words) {
    const events = run ? jsonLines(readText(runFile(run))) : [], sized = events.findLast((e) => e.type === "said" && e.who === "Dispatcher" && e.ok);
    const config = merge(loadConfig(), events.find((e) => e.type === "start")?.options);
    console.log(await S.shortlist({ ...S.parse(words), config: { ...config, weigh: sized?.text?.weigh } }));
  },
  cite: async (words) => console.log(await cite(words.join(" "))),

  async tune(words) {
    const T = await import("../run/tune.mjs"), dir = await project();
    if (!words.length) { const t = T.tuned(dir); return console.log(`minutes ${t.minutes}, lanes ${t.lanes}${t.why.map((c) => `\n${c.at.slice(0, 10)} ${c.by}: ${T.inWords(c)}`).join("")}`); }
    const at = words.indexOf("--why"), c = T.tune(dir, words[0], words[1], at > 0 ? words.slice(at + 1).join(" ") : "", "an agent");
    if (c && run) note(run, { type: "tuned", knob: c.knob, from: c.from, to: c.to, by: c.by, plain: T.inWords(c) });
    console.log(c ? T.inWords(c) : "It is set to that already.");
  },

  async mnm(words) {
    const I = await import("../improve/improve.mjs"), start = run && jsonLines(readText(runFile(run))).find((e) => e.type === "start");
    console.log(I.noted(await I.note({ ...I.parse(words), by: "agent", project: start?.project ?? (await root().catch(() => null)) })));
  },
};

/** One of the downloaded programs, such as rg. */
async function tool(name, args) {
  const r = await use(name, args, process.cwd());
  const plain = shrink(r.out), short = plain.length <= 12000 ? plain.trimEnd() : matches(r.out);
  saved(name, r.out.length, short.length);
  const nothing = name === "rg" && r.code === 1 ? "No match." : "(nothing)";
  console.log((short || nothing) + (short.startsWith("[TOO LONG") ? `\n[everything: kit log ${keep(r.out)} <words>]` : ""));
  await hint(name === "rg" ? args.filter((a) => !a.startsWith("-")).join(" ") : "");
  process.exitCode = r.ok ? 0 : 1;
}

/** Whose words say what the AI is after. `run` and the downloaded tools do it themselves, and the others are no searches. */
const ASKS = new Set(["find", "elsewhere", "docs", "cite", "log"]);

/** The end of a command that `kit long --wake` started, told to whoever goes on with other work. Only while the turn that asked still runs: later it would start them on work that is over. */
async function woken({ thread, turn, id }) {
  const out = readText(path.join(outDir(), `${id}.long`)).trim(), [{ sendNow }, { runsStill }] = await Promise.all([import("../contact/steer.mjs"), import("../memory/thread.mjs")]);
  await sendNow(thread, `From MnM, not from the user: your command ${id} has ended${process.exitCode ? ", and it FAILED" : ""}.\n${out.length > 1500 ? `(the end of it; all: kit long ${id})\n${out.slice(-1500)}` : out}`, { turn, still: () => runsStill(turn) });
}

async function main(args) {
  const { MNM_WAKE: wake } = process.env;
  delete process.env.MNM_WAKE; // for this command, not for those it starts
  try { await dispatch(args); } catch (e) { if (!wake) throw e; console.log(`${e.message}\n[exit 1]`); process.exitCode = 1; } finally { if (wake) await woken(JSON.parse(wake)).catch(() => {}); }
}

async function dispatch(args) {
  if (args[0] === "--run") {
    const id = args.splice(0, 2)[1] ?? "";
    if (/^[a-z0-9-]{1,64}$/.test(id) && fs.existsSync(runFile(id))) run = id;
  }
  if (args[0] === "--me") { const key = args.splice(0, 2)[1] ?? ""; if (/^[0-9a-f]{6}$/.test(key)) me = key; }
  const [cmd = "", ...rest] = args;
  if (Object.hasOwn(COMMANDS, cmd)) {
    await COMMANDS[cmd](rest);
    if (ASKS.has(cmd)) await hint(rest.slice(cmd === "log" ? 1 : 0).join(" "));
    return;
  }
  if (ready().some((t) => t.name === cmd)) return tool(cmd, rest);
  const asked = !cmd || /^(?:-h|--?help|help)$/.test(cmd);
  if (!asked) { console.log(`There is no "kit ${cmd}".`); process.exitCode = 2; } // whoever calls it from a script must not take the list below for a success
  console.log([HELP, ...ready().map((t) => `kit ${t.use}`)].join("\n"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
}
