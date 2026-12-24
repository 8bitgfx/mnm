// What goes wrong with MnM itself and what could be better, as agents and the user noticed it: ~/.mnm/improve.jsonl.
// It only keeps the list, on this computer, and puts together what says the same. Fixing and sending is up to ../improve.mjs.
import fs from "node:fs";
import path from "node:path";
import { home, loadConfig, MNM } from "../basics/config.mjs";
import { addLine, jsonLines, readText } from "../basics/files.mjs";
import { check, clean, known } from "./privacy.mjs";
import { phrase, stems } from "../basics/words.mjs";

const file = () => path.join(home(), "improve.jsonl");
/** How many are kept that were not sent, and how large the file gets before it is written anew. */
const KEEP = 60, MAX_BYTES = 256 * 1024;

/** Each line adds to what is known about one item: { id, ...changes }. */
export function all() {
  const items = new Map();
  for (const { again, ...l } of jsonLines(readText(file()))) {
    const old = items.get(l.id);
    items.set(l.id, { ...old, ...l, seen: (l.seen ?? old?.seen ?? 1) + (again ? 1 : 0), ...((old?.minutes || l.minutes) && { minutes: (old?.minutes ?? 0) + (l.minutes ?? 0) }) });
  }
  return [...items.values()];
}
const add = (line) => { fs.mkdirSync(home(), { recursive: true }); addLine(file(), line); };
export const set = (id, change) => add({ id, ...change });
export function find(id) {
  const hits = all().filter((i) => id && i.id.startsWith(id));
  if (hits.length !== 1) throw new Error(`${hits.length ? "More than one report starts" : "No report starts"} with "${id ?? ""}". See: ${MNM} improve list`);
  return hits[0];
}

/** Over the limit, the oldest that only an agent noted go first. What was sent or turned down stays known, so it never comes back. */
function tidy() {
  const items = all(), settled = (i) => ["sent", "known", "dropped"].includes(i.state), open = items.filter((i) => !settled(i));
  const oldest = open.filter((i) => i.state === "new").sort((a, b) => (a.by === "user") - (b.by === "user") || a.at.localeCompare(b.at));
  const gone = new Set(oldest.slice(0, Math.max(0, open.length - KEEP)).map((i) => i.id));
  if (!gone.size && Buffer.byteLength(readText(file())) < MAX_BYTES) return;
  const keep = [...items.filter(settled).slice(-300), ...items.filter((i) => !settled(i) && !gone.has(i.id))], tmp = `${file()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, keep.map((i) => JSON.stringify(i) + "\n").join(""));
  fs.renameSync(tmp, file());
}

/** Do two texts say the same thing? By their words, so a little other wording doesn't matter. */
export function alike(a, b) {
  const [x, y] = [a, b].map((t) => new Set(stems(t).filter((w) => w.length > 3)));
  const both = [...x].filter((w) => y.has(w)).length;
  return both >= 3 ? both / (x.size + y.size - both) >= 0.5 : x.size > 0 && both === x.size && both === y.size;
}

/**
 * What a later version took care of: [when, what, { key, commit }?]. Notes from before that which say the same need nobody. Noted again after it, they count.
 * `key`: code can see this problem in a run's log (noticed.mjs), so held.mjs counts whether the fix held. Fixed once more: add a line, the latest counts.
 */
const FIXED = [
  ["2026-12-24T18:00:00Z", "The final answer still listed flaws to fix, though the caller had passed on with tell that all of them were fixed and committed during the run."],
  ["2026-12-24T18:00:00Z", "The message with the first answer arrived after the run had already ended with the opposite final answer.", { commit: "082876f" }],
  ["2026-12-24T18:00:00Z", "The plain-words part still states a claim its own Referee marked FALSE. A user who only reads the plain words gets the false version."],
  ["2026-12-24T18:00:00Z", "The outcome buried a good result: a side attempt improved most cases, and the summary still led with the original failed. Promising partial results must be the headline, with their evidence weighed.", { commit: "46aa76e" }],
  ["2026-12-24T18:00:00Z", "kit run and kit check hung in the queue behind long runs with no output, timeout, queue position or status."],
  ["2026-12-24T18:00:00Z", "Shared run mutex queued short commands behind multi-minute commands. kit should report queue position."],
  ["2026-12-16T09:12:38Z", "Run ended as NOT FINISHED because the Lead's single turn passed 30 minutes, it was not done after 30m. All work was lost: result --full has no draft and no findings.", { commit: "3210e21" }],
  ["2026-12-24T12:44:50Z", "A repair of what the review found was thrown away whole, although it had solved one finding and only another was left.", { key: "lost a repair of what the review found", commit: "4dae5bc" }],
  ["2026-12-24T12:44:50Z", "A repair of failed checks was thrown away whole, although it had solved a part of them and only the rest was left.", { key: "lost a repair of failed checks", commit: "4dae5bc" }],
  ["2026-12-24T12:44:50Z", "The hidden tests were sent back because they quote no promise, which their author could not see before handing them in.", { key: "tests without a promise", commit: "4dae5bc" }],
  ["2026-12-17T06:08:30Z", "The Lead could not say that a thing is there already, so a plan without anything to build failed.", { commit: "fa2f502" }],
  ["2026-12-16T18:36:23Z", "A worker received a \"Nothing was changed\" rejection right after its commit was already merged into the branch. A second check rejects the empty diff of finished work.", { commit: "9c5f733" }],
  ["2026-12-16T09:12:38Z", "A large question ended with no answer because the Lead was stopped after thirty minutes in one turn. All work was lost and nothing was saved, instead of handing over the draft and findings so far.", { commit: "3210e21" }],
  ["2026-12-23T18:10:00Z", "kit run makes all workers wait in one line behind a single long check, so a quick check stalls for 10 minutes in the queue behind long runs. Separate slots for short and long checks."],
  ["2026-12-23T18:10:00Z", "kit run held 11 workers behind 1 slot because free memory stayed under a quarter of total memory while Docker ran. The free RAM headroom serialized workers to 1 slot."],
  ["2026-12-20T18:00:00Z", "ask --help started a real run with --help as the question; stop and status said that no run starts with it."],
  ["2026-12-20T18:00:00Z", "A test with a time limit failed only because the computer was overloaded and several full test suites ran at the same time. It passes when run alone. A failed test of the project's own is run again alone before calling the Judge, and slow timed tests that fail under load aren't blamed."],
  ["2026-12-20T18:00:00Z", "Multiple concurrent check runs saturated the CPU and caused unrelated timing tests to flake. An older test of the project failed only from a timing race under load, and the Judge's ruling on it is ignored."],
  ["2026-12-20T18:00:00Z", "Tests that measure time or concurrency failed while the computer was overloaded, so finished jobs were thrown away."],
  ["2026-12-18T18:00:00Z", "Collecting an agent's copy fails at git add when that copy has a .drip folder that .gitignore also names."],
  ["2026-12-20T18:00:00Z", "The checks ran in a fresh copy where the dependencies of a subfolder or nested package folder were never installed, so every test that needs them failed."],
  ["2026-12-18T18:00:00Z", "The Judge said in its text that two hidden tests were wrong, but left its list of wrongTests empty, so they were never dropped and every later check failed on them."],
];

/** The fixes that code can check, the latest for each problem: [{ key, at, commit, text }]. */
export const fixes = () => [...FIXED.reduce((m, [at, text, { key, commit } = {}]) => (key && !(m.get(key)?.at >= at) ? m.set(key, { key, at, commit, text }) : m), new Map()).values()];

/** How much alike texts are by their rare words, 0 to 1. Coarser than `alike`: good enough to show two notes as one, not to throw one away. */
function likeness(texts) {
  const bags = texts.map((t) => new Set(phrase(t))), held = new Map();
  for (const b of bags) for (const w of b) held.set(w, (held.get(w) ?? 0) + 1);
  const says = (w) => Math.log(1 + Math.max(texts.length, 30) / held.get(w)) ** 2, size = bags.map((b) => Math.sqrt([...b].reduce((n, w) => n + says(w), 0)));
  return (i, j) => [...bags[i]].reduce((n, w) => n + (bags[j].has(w) ? says(w) : 0), 0) / (size[i] * size[j] || 1);
}
const SAME = 0.15;

/** The open notes, those about one problem together: [[the one that speaks for them, ...others]]. Without what was fixed since. What code sees is open again
 *  only when a run that had the fix shows it (`back`, held.mjs): a run of an older version may end long after. */
export function groups(items) {
  const open = items.filter((i) => ["new", "fixing", "ready"].includes(i.state) && i.kind !== "rethink" && i.text);
  const like = likeness([...open.map((i) => [i.text, i.expected].filter(Boolean).join(". ")), ...FIXED.map(([, t]) => t)]);
  const sure = fixes();
  const done = (i, n) => { const f = i.key && sure.find((x) => x.key === i.key); return f ? !i.fix && i.back?.at !== f.at : old(i, n); };
  const old = (i, n) => !i.fix && i.by !== "user" && FIXED.some(([at], f) => (i.last ?? i.at) < at && like(n, open.length + f) >= SAME);
  const left = open.map((i, n) => ({ i, n })).filter(({ i, n }) => !done(i, n)), out = [];
  while (left.length) {
    const g = [left.shift()];
    for (const a of g) for (let k = left.length - 1; k >= 0; k--) if (left[k].i.kind === a.i.kind && like(a.n, left[k].n) >= SAME) g.push(...left.splice(k, 1));
    out.push(g.map((x) => x.i).sort((a, b) => !!b.fix - !!a.fix || (b.by === "user") - (a.by === "user") || !!a.stopped - !!b.stopped || (a.why?.length ?? 0) - (b.why?.length ?? 0) || b.seen - a.seen));
  }
  return out;
}

/**
 * n: { kind: "problem" | "wish", text, did?, expected?, by: "agent" | "user" | "code", project?, key?, minutes?, run? }. Keys and names are gone before it is
 * written down. The same thing again becomes one item that was seen more often. `odd`: what would keep it from being sent.
 * `typed`: the user wrote it in the box of the panel and pressed the button there. An agent that passes on their words can't say that.
 * What code noticed (noticed.mjs) has a `key` that says which problem it is, and `minutes` it cost, which add up.
 */
export async function note(n) {
  const k = await known(n.project ?? null, { all: false }), cut = new Set();
  const safe = (t) => { const c = clean(t, k); c.cut.forEach((x) => cut.add(x)); return c.text; };
  const said = { text: safe(n.text), did: safe(n.did), expected: safe(n.expected) };
  if (!said.text) throw new Error("Say what happened, or what would be better");
  const { stop, unsure } = await check(Object.values(said).filter(Boolean).join(". "), { ...k, places: [] }, { cut: [...cut] }), odd = [...stop, ...unsure];
  const twin = all().find((i) => (n.key ? i.key === n.key : i.kind !== "rethink" && alike(i.text, said.text))), cost = n.key ? { key: n.key, run: n.run, minutes: n.minutes ?? 0 } : {};
  if (twin) {
    // Said better this time? Only while nobody has looked at it.
    const better = twin.state === "new" && !twin.fix && (twin.odd > odd.length || (n.by === "user" && twin.by !== "user"));
    // The user's own words, sent just now, take the place of whatever was noted before.
    if (n.typed && !twin.fix && ["new", "ready", "dropped"].includes(twin.state)) {
      add({ id: twin.id, again: 1, ...said, cut: [...cut], odd: odd.length, by: "user", typed: true, project: n.project ?? null, at: new Date().toISOString(), state: "new", why: [], stopped: false });
      return { id: twin.id, again: true, odd };
    }
    // Removed before, and now the user says it once more: then it counts.
    const back = twin.state === "dropped" && n.by === "user";
    add({ id: twin.id, again: 1, ...cost, ...(n.key && { did: said.did }), last: new Date().toISOString(), ...(back && { state: "new" }), ...(better && { ...said, cut: [...cut], odd: odd.length, by: n.by, typed: false, project: n.project ?? null }) });
    return { id: twin.id, again: true, odd };
  }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5).padEnd(3, "0");
  add({
    id, kind: n.kind === "wish" ? "wish" : "problem", ...said, cut: [...cut], odd: odd.length, by: ["user", "code"].includes(n.by) ? n.by : "agent", ...(n.typed && { typed: true }), ...cost,
    project: n.project ?? null, at: new Date().toISOString(), state: "new", seen: 1,
  });
  tidy();
  return { id, again: false, odd };
}

const SENT = { auto: "What is only about MnM goes to its private repo by itself. The rest waits for the user.", ask: "It stays on this computer until the user sends it.", off: "It stays on this computer." };
/** What whoever wrote it down gets to read. */
export const noted = ({ id, again, odd }) => `NOTED ${id}${again ? " (it was on the list already)" : ""}. ${SENT[loadConfig().contribute] ?? SENT.ask}${
  odd.length ? `\nIt is hard to send like this: ${odd.join("; ")}. Say it once more in plain words about MnM only, and that version is kept.` : ""}`;

/** Reads `"<what>" --did "<...>" --expected "<...>" --wish --user`. */
export function parse(args) {
  const rest = [...args], out = { kind: "problem", by: "agent" };
  for (const name of ["did", "expected"]) {
    const i = rest.indexOf(`--${name}`);
    if (i >= 0) out[name] = rest.splice(i, 2)[1] ?? "";
  }
  if (rest.includes("--wish")) out.kind = "wish";
  if (rest.includes("--user")) out.by = "user";
  return { ...out, text: rest.filter((a) => !["--wish", "--user"].includes(a)).join(" ") };
}
