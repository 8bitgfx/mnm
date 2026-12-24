// The pulse: notices within minutes that a running agent gets nowhere, and tells it so once. It never stops a turn, because two thirds of the
// slow ones end well. watch.mjs calls it every minute. Plain code reads T3 Code's record, so a look costs no AI anything. Only when time alone
// speaks against an agent does a cheap model read its last steps first (critic.mjs), because that is as often right as wrong.
import { loadConfig, merge } from "../basics/config.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { git } from "../basics/shell.mjs";
import { sendNow } from "../contact/steer.mjs";
import { runsStill, turnsNow, wordsOf, writes } from "../memory/thread.mjs";
import { judge } from "./critic.mjs";
import { clip, runName } from "./plan.mjs";
import { homeOf } from "./repo.mjs";
import { note, runFile } from "./runs.mjs";
import { tuned } from "./tune.mjs";

const MIN = 60000;
export const LOOP = { times: 3, within: 15 * MIN }; // twice is a second try, the third without a new idea is a circle
const TELLING = 40; // characters of output under which "the same output" says nothing, such as "exit 1"
const SILENT = /No output from the command\.?$/; // Antigravity's words for a command that said nothing: three of those have nothing in common
export const WAIT = { most: 8 * MIN, of: 10 * MIN, edits: 1, from: 13 * MIN }; // 82% of a long turn goes into its own commands. Before minute 13 many are nearly done
export const POLL = { times: 10, within: 10 * MIN, same: 3 }; // each look makes the AI read its whole memory again
export const SERIAL = { times: 3, each: 30000, total: 4 * MIN, within: 20 * MIN, alone: 3 * MIN }; // shorter ones are over before anybody could rearrange them
export const IDLE = 1 / 3; // of its time box: by then its brief wants a first version of every file
export const QUIET = 10 * MIN; // between two messages to one turn: time to act on the first, and as long as the windows above
const NAP = 5 * MIN; // no look for so long: the computer slept, and nobody waited or idled meanwhile
const READS = 3; // by the critic in one run and one look. The rest have their turn a minute later
const TRIES = 3; // to send one message. After that something is wrong with T3 Code, not with the agent

const flat = (s) => String(s ?? "").replace(/\u001b\[[0-9;]*m/g, "").replace(/\s+/g, " ").trim();
const bare = (s) => flat(s).replace(/\d+/g, "0");
const count = (xs, key) => xs.reduce((m, x) => { const k = key(x); return k ? m.set(k, [...(m.get(k) ?? []), x]) : m; }, new Map());

/** A tool that only tells how something is doing, and a command that begins as such a look. `npm test | tail` is no look, and `kit long` waits without looking. */
const asks = (i) => (/manage_task/.test(i.tool ?? "") && /"Action"\s*:\s*"status"/i.test(i.input)) || /^(?:BashOutput|TaskOutput)$/.test(i.tool ?? "") || (/fastsh__session/.test(i.tool ?? "") && /"action"\s*:\s*"read"/.test(i.input));
const peeks = (i) => i.type === "command_execution" && !/\bkit\b.*\blong\b/.test(i.input)
  && /^(?:cd [^;&|]+(?:&&|;)\s*)?(?:sleep\s+\d|Start-Sleep\b|tail\b|Get-Content\b.*-Tail\b|tasklist\b|Get-Process\b|pgrep\b|ps\b|(?!git\b)(?:\S+\s+){1,3}status\b)/i.test(flat(i.input));

/** Milliseconds between `a` and `b` in which at least one of these was going on. */
function covered(items, a, b) {
  let sum = 0, till = a;
  for (const i of [...items].sort((x, y) => x.from - y.from)) {
    const from = Math.max(till, i.from), to = Math.min(b, i.to ?? b);
    if (to > from) { sum += to - from; till = to; }
  }
  return sum;
}

/** A benchmark told to take one case at a time. */
const ONE = /\s--?(?:jobs|workers|parallel|n[-_]jobs|num[-_]workers)[= ]1(?![\d.])/i;
/**
 * Long runs that differ only in a number (a seed, a case, a version), one after the other with nothing changed in between: they could have run at once. The same command again after an
 * edit is a new try and has to wait. `kit each` and `kit race` are left alone: `--alone` there is a choice. In words for the agent, or "".
 */
function serial(items, now) {
  const runs = items.filter((i) => i.type === "command_execution" && !/\bkit\b.*\b(?:each|race)\b/.test(i.input) && !peeks(i) && (i.to ?? now) > now - SERIAL.within).sort((a, b) => a.from - b.from);
  const slow = runs.findLast((i) => !i.to && now - i.from >= SERIAL.alone && ONE.test(i.input));
  if (slow) return `This runs one case at a time: ${clip(flat(slow.input), 200)}`;
  const long = runs.filter((i) => (i.to ?? now) - i.from >= SERIAL.each), edits = items.filter((i) => i.type === "file_change" || writes(i.input)).map((i) => i.from);
  for (const alike of count(long, (i) => bare(i.input)).values()) {
    const chain = [];
    for (const i of alike) {
      const before = chain.at(-1);
      if (before && ((before.to ?? now) > i.from || edits.some((e) => e > before.from && e < i.from))) chain.length = 0;
      if (!chain.some((x) => flat(x.input) === flat(i.input))) chain.push(i);
    }
    const spent = chain.reduce((sum, i) => sum + (i.to ?? now) - i.from, 0);
    if (chain.length >= SERIAL.times && spent >= SERIAL.total) return `You ran ${chain.length} similar commands one after the other, ${Math.round(spent / MIN)} minutes in all, such as: ${clip(flat(chain.at(-1).input), 160)}`;
  }
  return "";
}

/** The line of an output that says most: the last with an error in it, else the last one. A stack's last line names no cause. */
const telling = (output) => { const ls = output.split("\n").map(flat).filter(Boolean); return ls.findLast((l) => /error|fail|expected|cannot|not found/i.test(l) && !/^at /.test(l)) ?? ls.at(-1); };

/** The three tries that failed alike, in words for the agent, or "". */
function loop(items, now) {
  const failed = items.filter((i) => ["command_execution", "dynamic_tool"].includes(i.type) && i.to > now - LOOP.within && (i.code > 0 || i.status === "failed") && !asks(i) && !peeks(i));
  const worst = (key) => [...count(failed, key).values()].find((x) => x.length >= LOOP.times);
  const alike = worst((i) => { const out = bare(i.output); return out.length >= TELLING && !SILENT.test(out) && out.slice(-400); });
  if (alike) return `This failed the same way ${alike.length} times: ${clip(telling(alike.at(-1).output), 200)}`;
  const same = worst((i) => flat(i.input));
  return same ? `This command failed ${same.length} times: ${clip(flat(same.at(-1).input), 200)}` : "";
}

/**
 * What shows that this turn gets nowhere, the clearest first: [{ kind, plain, fact, ask }]: what was measured, and what the fixed message asks for. `since`: when it began, or when the computer woke up.
 * `builds`: it has to write files. `minutes`: its time box. `changed`: asked only when it matters, whether anything in its copy changed.
 */
export async function signs({ items, since, builds, minutes, changed }, now = Date.now()) {
  const out = [], failing = loop(items, now), after = now - Math.max(POLL.within, WAIT.of);
  if (failing) out.push({ kind: "loop", plain: "failed the same way again and again", fact: failing, ask: "Name the assumption all these tries share, test it, and only then try again, or return blocked." });
  const lately = items.filter((i) => i.from > after), again = [...count(lately.filter((i) => !asks(i) && peeks(i)), (i) => bare(i.input)).values()].filter((x) => x.length >= POLL.same).flat();
  const looks = lately.filter(asks).length + again.length;
  if (looks >= POLL.times) out.push({ kind: "poll", plain: "keeps looking whether something is done", fact: `You looked ${looks} times in ${POLL.within / MIN} minutes whether something is done.`, ask: "Stop looking; use one `kit long -- <command>`, which answers when it is done." });
  const one = serial(items, now);
  if (one) out.push({ kind: "one by one", plain: "runs one after the other what could run at once", fact: one, ask: "Give the rest to `kit each` (many cases) or `kit race` (versions against each other): they run as many at once as this computer has room for. Only a run that needs the whole computer goes alone." });
  if (!builds) return out;
  const waited = covered(items.filter((i) => i.type !== "file_change"), now - WAIT.of, now);
  const edits = items.filter((i) => i.from > now - WAIT.of && (i.type === "file_change" || writes(i.input))).length;
  if (now - since >= WAIT.from && waited >= WAIT.most && edits <= WAIT.edits) out.push({ kind: "wait", plain: "mostly waits for its own commands", fact: `${Math.floor(waited / MIN)} of your last ${WAIT.of / MIN} minutes went into your own commands and tools.`, ask: "Which decision needs the next run? Take the smallest one that settles it, with `kit race` to compare versions, `kit each` for many similar runs and `kit long` for one, or hand in." });
  if (now - since >= minutes * MIN * IDLE && !(await changed())) out.push({ kind: "idle hands", plain: "has changed no file yet", fact: `${Math.floor((now - since) / MIN)} of your ${minutes} minutes are gone and no file in your copy has changed.`, ask: "Write the first version of every file now, then improve. If nothing needs changing, hand that in." });
  return out;
}

/** Whether anything in this turn's copy changed since it began. Git knows, however it was written; without git what T3 Code saw has to do. */
async function touched({ dir, start, items }) {
  try {
    if (!dir) throw new Error("no copy");
    const at = { cwd: dir, timeout: 10000 };
    // Without a lock, which could make the agent's own git command fail.
    return !!(await git(at, "--no-optional-locks", "status", "--porcelain")) || Number(await git(at, "log", "-1", "--format=%ct")) * 1000 >= start;
  } catch { return items.some((i) => i.type === "file_change" || writes(i.input)); }
}

/** What only this process has to know: when it last looked, when the computer woke up, how often it tried to send what, whom the critic reads now and what it said. */
export const fresh = () => ({ at: 0, woke: 0, tried: new Map(), reading: new Map(), read: new Map() });
const looked = fresh();

/** What the agent gets to read. The critic's sentence is a second opinion and says so, because it saw only the last steps. */
const message = (s, r) => `From MnM, not from the user: ${s.fact}\n${r?.going === "nowhere" ? `Another AI that read your last steps says: ${r.say}` : s.ask}`;

/** Tells one agent, or only writes down that it is going well. */
async function tell({ t, run, who, s, r }, { t3, send, now, seen }) {
  const key = `${t.turn} ${s.kind}`, well = r?.going === "well";
  if (!well) {
    seen.tried.set(key, (seen.tried.get(key) ?? 0) + 1);
    try { await send(t.thread, message(s, r), { t3, turn: t.turn, still: () => runsStill(t.turn) }); } catch (e) { if (!e.maybeSent) return; }
  }
  seen.tried.set(key, TRIES);
  note(run, {
    at: new Date(now).toISOString(), type: "pulse", kind: s.kind, minute: Math.round((now - t.start) / MIN), who, step: t.step, thread: t.thread, ...(r && { judged: r.going, why: r.why, ...(r.by && { by: r.by }) }),
    plain: `${who} ${s.plain}, ${well ? "but gets somewhere, so nobody disturbed them" : "so MnM told them"}.`,
  });
}

/**
 * One look at every running turn. What was said stands in the run's log, so a server that starts again doesn't say it twice.
 * Nobody waits for the critic: it reads in the background, and what it says is sent when it is there. `critic`: stand-ins for tests.
 */
export async function beat({ t3, send = sendNow, now = Date.now(), seen = looked, critic = {} } = {}) {
  if (seen.at && now - seen.at > NAP) seen.woke = now;
  seen.at = now;
  const logs = new Map(), reads = new Map();
  for (const t of await turnsNow()) {
    // Who can't read it now would get it as new work after the turn, and that would spoil a step that is over.
    if (!t.takes || t.waits || !t.start || seen.reading.has(t.turn)) continue;
    try {
      const run = runName(t.run), events = logs.get(run) ?? logs.set(run, jsonLines(readText(runFile(run)))).get(run), begun = events.find((e) => e.type === "start");
      if (begun?.runId !== t.run || events.some((e) => e.type === "end")) continue;
      const config = merge(loadConfig(), begun.options);
      if (config.pulse === false) continue;
      const said = events.filter((e) => e.type === "pulse" && e.step === t.step);
      if (said.some((e) => e.judged !== "well" && now - Date.parse(e.at) < QUIET)) continue;
      const by = events.findLast((e) => ["job", "thinking"].includes(e.type) && e.step === t.step), who = by?.label ?? by?.who ?? t.title, builds = by?.type === "job", { minutes } = tuned(begun.project);
      const all = await signs({ items: t.items, since: Math.max(t.start, seen.woke), builds, minutes, changed: () => touched(t) }, now);
      const s = all.find((x) => !said.some((e) => e.kind === x.kind) && (seen.tried.get(`${t.turn} ${x.kind}`) ?? 0) < TRIES);
      if (!s) continue;
      const key = `${t.turn} ${s.kind}`, how = { t3, send, now, seen };
      // Three times the same failure needs no second opinion.
      if (["loop", "one by one"].includes(s.kind) || seen.read.has(key)) { await tell({ t, run, who, s, r: seen.read.get(key) }, how); continue; }
      if ((reads.get(run) ?? 0) >= READS) continue;
      reads.set(run, (reads.get(run) ?? 0) + 1);
      seen.reading.set(t.turn, (async () => {
        try {
          const r = await judge({ project: await homeOf(begun.project).catch(() => begun.project), ...await wordsOf(t.turn), items: t.items, start: t.start, fact: s.fact, ...(builds && { minutes }) }, config, { t3, ...critic, now });
          seen.read.set(key, r);
          await tell({ t, run, who, s, r }, how);
        } catch {} finally { seen.reading.delete(t.turn); }
      })());
    } catch {} // one turn that can't be read must not hide the others
  }
}
