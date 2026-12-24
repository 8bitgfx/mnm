// What an older MnM found out (.mnm/memory.jsonl) is in the library too, and the Librarian sorts everything known into pages by subject.
import assert from "node:assert/strict";
import { test } from "node:test";
import { doneBefore, find, offer, overview, read } from "../mnm/memory/library.mjs";
import * as N from "../mnm/memory/notes.mjs";
import { begins, keyOf } from "../mnm/memory/reading.mjs";
import { research } from "../mnm/memory/research.mjs";
import { doubtful, doubtOf, keepOutdated, refused } from "../mnm/memory/settle.mjs";
import { keepLinks, keepTopics, numbered, subjects, unsorted } from "../mnm/memory/topics.mjs";
import { project, script, sized, swarm, write } from "./fake-swarm.mjs";

const line = (id, kind, text, more = {}) => ({ op: "add", id, timestamp_utc: `2026-01-01T00:00:${id.slice(-2)}Z`, kind, who: "builder", status: "active", text, ...more });
const memory = (dir, rows) => write(dir, ".mnm/memory.jsonl", `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
const FOUND = Array.from({ length: 12 }, (_, i) => line(`m${10 + i}`, "discovery", `Cache size ${100 + i} gives ${40 + i}.5 ms on 20 repeats.`));
const as = (dir, role) => { const r = { run: "r", me: keyOf("r", role) }; begins(dir, { ...r, who: role, as: role, had: [] }); return r; };

test("what an older MnM found out is in the library with its later history, for whoever plans or builds and not for judges", () => {
  const dir = project();
  memory(dir, [line("m10", "discovery", "Caching halves the frame time, 41 to 20 ms.", { evidence: "runs/a.json" }), line("m11", "question", "Is disk enough?"), line("m12", "falsified", "Disk is as fast"), line("m13", "discovery", "Nine is best"), line("m14", "rule", "Always ask"),
    { op: "resolve", id: "m11", outcome: "No, 40 ms slower" }, { op: "retire", id: "m13", why: "the ruler was broken" }]);
  const by = (t) => N.all(dir).find((n) => n.text.startsWith(t));
  assert.deepEqual(["Caching", "Is disk", "Disk is"].map((t) => [by(t).kind, by(t).end]), [["finding", undefined], ["open", "works"], ["deadend", "failed"]]);
  assert.match(by("Is disk").why, /Settled: No, 40 ms slower/);
  assert.match(by("Nine").disputed, /taken back: the ruler was broken/, "said, not hidden");
  assert.equal(by("Always"), undefined, "rules reach everybody another way");
  assert.match(N.recall(dir, { as: "plan", text: "frame time caching" }), /found out, unchecked, n_\w+\] Caching halves/);
  assert.equal(N.recall(dir, { as: "judge", text: "frame time caching" }), "");
  assert.match(read(dir, by("Caching").id, as(dir, "plan")), /Shown by: runs\/a\.json/);
  assert.throws(() => read(dir, by("Caching").id, as(dir, "judge")), /your role/);
  assert.equal(N.own(dir).length, 0, "only read, so it is never shared either");
  memory(dir, [line("m10", "discovery", { odd: 1 }), { op: "add" }, null, "x"]);
  assert.ok(Array.isArray(research(dir)));
});

test("pages keep every line and its notes, and say what the notes don't show", () => {
  const dir = project();
  memory(dir, FOUND.slice(0, 5));
  assert.deepEqual(unsorted(dir), [], "too few to be worth it");
  memory(dir, FOUND);
  const asked = unsorted(dir), { ids } = numbered(dir, asked);
  assert.equal(asked.length, 12);
  assert.equal(keepTopics(dir, asked, ids, [{ title: "Cache size", short: "100 is best", lines: [{ text: "Holds: 100 gives 40.5 ms, see note 2", from: [1, 2] }, { text: "Holds: 103 gives 99.9 ms", from: [4] }, { text: "Everyone likes it", from: [77] }] }]), 1);
  const page = () => N.all(dir).find((n) => n.kind === "topic"), body = () => N.fullText(dir, page());
  assert.match(body(), new RegExp(`40\\.5 ms, see ${ids[1]} \\[${ids[0]}, ${ids[1]}\\]`), "a number in a list that is gone means nothing");
  assert.match(body(), /99\.9 ms \(not in its notes: 99\.9\)/);
  assert.match(body(), /Everyone likes it \(no note says this\)/);
  assert.match(subjects(dir), new RegExp(`- ${page().id} Cache size: 100 is best \\(3 notes\\)`));
  assert.match(read(dir, page().id, as(dir, "plan")), /Came from:\n- n_/);
  assert.ok(overview(dir).some((e) => e.kind === "topic"));
  assert.deepEqual(unsorted(dir), []);
  // The next sorting knows the page, and what it forgets stays.
  memory(dir, [...FOUND, ...Array.from({ length: 10 }, (_, i) => line(`m${30 + i}`, "discovery", `Disk ${i} is slow`)), { op: "retire", id: "m13", why: "broken ruler" }]);
  const more = unsorted(dir), next = numbered(dir, more);
  assert.equal(more.length, 10);
  assert.match(next.pages, /Cache size: 100 is best\n- Holds: 100 gives 40\.5 ms, see n_\w+ \[11, 12\]/);
  keepTopics(dir, more, next.ids, [{ title: "cache  size", short: "still", lines: [{ text: "Holds: disk is slow", from: [1] }] }]);
  assert.equal(N.all(dir).filter((n) => n.kind === "topic").length, 1);
  assert.match(body(), /disk is slow[^]*40\.5 ms[^]*99\.9 ms[^\n]*BUT someone found this wrong: taken back: broken ruler/);
});

test("the Librarian sorts next to the work, and the next council starts from the subjects", async () => {
  const dir = project();
  memory(dir, FOUND);
  const plan = script()({ name: "lead" }), lead = () => plan, work = ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); return { worktree: dir, summary: "add works" }; };
  const first = await swarm({ ...sized("normal"), lead, "1-core": work, "librarian sorts": () => ({ topics: [{ title: "Cache size", short: "100 is best", lines: [{ text: "Holds: 100 gives 40.5 ms", from: [1] }] }] }) }, {}, { dir, replay: true });
  assert.equal(first.out.ok, true, JSON.stringify(first.out));
  assert.match(first.events.find((e) => e.type === "cards").plain, /sorted \d+ notes into 1 subject\./);
  const told = first.t3.seen.find((s) => s.name === "librarian sorts").brief;
  assert.match(told, /\n1\. \[found out, unchecked, 2026-01-01\] Cache size 100 gives 40\.5 ms/);
  const next = await swarm({ ...sized("normal"), lead }, {}, { dir });
  const of = (n) => next.t3.seen.find((s) => s.name === n).brief;
  assert.match(of("lead"), /# What is known about this project, by subject[^]*Cache size: 100 is best/);
  for (const n of ["questioner", "dispatcher", "check", "reviewer"]) if (next.names.includes(n)) assert.doesNotMatch(of(n), /by subject/, n);
});

const note = (dir, text, more = {}) => N.write(dir, { kind: "finding", text, by: "a worker", run: `r${text.length}`, proven: true, ...more });
const get = (dir, id) => N.byId(N.all(dir), id);
/** Two notes never get the same time. */
const later = () => new Promise((r) => setTimeout(r, 5));

test("a note that a newer one overtook is told to nobody, still found with what replaced it, and comes back", async () => {
  const dir = project(), text = "loading pages with a cache";
  const old = note(dir, "Loading pages takes 41 ms with the cache on"), child = note(dir, "Therefore the menu may load late", { from: [old] }); await later();
  const by = note(dir, "Loading pages takes 9 ms since the cache was rewritten", { from: [old] }), ids = [old, by, child];
  assert.equal(keepOutdated(dir, ids, [{ old: 1, by: 2, why: "Measured again after the rewrite." }]), 1);
  assert.equal(get(dir, old).replaced.by, by);
  const told = N.recall(dir, { as: "plan", text });
  assert.ok(!told.includes(old) && told.includes(by), told);
  assert.ok(!(await offer(dir, { run: "r", me: keyOf("r", "x"), as: "plan" }, { texts: [text], n: 5 })).some((o) => o.key === old));
  assert.ok(!(await doneBefore(dir, text)).some((x) => x.id === old));
  assert.match((await find(dir, text, "plan")).find((l) => l.startsWith(old)), new RegExp(`REPLACED by ${by}: Loading pages takes 9 ms[^]*Measured again`));
  assert.match(read(dir, old, as(dir, "plan")), /REPLACED by/);
  assert.match(overview(dir).find((e) => e.id === old).disputed, /^replaced by "Loading pages takes 9 ms/);
  const weak = N.weakenedMap(dir);
  assert.match(weak.get(child), new RegExp(`builds on ${old}, which ${by} replaced`)); assert.ok(!weak.has(by), "what replaced it came from it");
  N.restore(dir, old);
  assert.equal(get(dir, old).replaced, undefined);
  // It lasts only as long as what replaced it stands.
  assert.equal(keepOutdated(dir, ids, [{ old: 1, by: 2, why: "w" }]), 1);
  N.dispute(dir, by, "the clock was wrong", "a worker");
  assert.equal(get(dir, old).replaced, undefined);
  const again = project(), first = note(again, "The parser drops empty lines in long files"); await later();
  const second = note(again, "Since the rewrite empty lines survive, seen on twelve long files"); await later();
  assert.equal(keepOutdated(again, [first, second], [{ old: 1, by: 2, why: "w" }]), 1); await later();
  note(again, "The parser drops empty lines in long files", { run: "another" });
  assert.equal(get(again, first).replaced, undefined, "found again later");
});

test("code refuses a replacement that is older, less well shown, in doubt, made up or about something else", () => {
  const dir = project(), n = (o) => ({ id: "n_1", kind: "finding", text: "Loading pages takes 41 ms", at: "2026-01-01", proven: true, by: "a worker", ...o }), old = n(), by = (o) => n({ id: "n_2", at: "2026-02-01", ...o });
  const why = (a, b, weak) => refused(dir, a, b, weak);
  assert.equal(why(old, by()), "");
  assert.equal(why(n({ proven: false, at: "2026-03-01" }), by()), "", "older, but better shown");
  assert.match(why(old, by({ at: "2025-01-01" })), /older/); assert.match(why(old, by({ proven: false })), /less well/); assert.match(why(old, by({ end: "thin" })), /less well/);
  for (const x of [{ disputed: "d" }, { contra: "c" }, { replaced: { by: "n_3" } }]) assert.match(why(old, by(x)), /doubt/);
  assert.match(why(old, by(), new Map([["n_2", "x"]])), /doubt/); assert.match(why(old, by({ text: "Birds sing" })), /different/); assert.match(why(old, by({ shared: true })), /repo/);
  assert.match(why(n({ by: "the user" }), by()), /user/); assert.match(why(old, old), /there/); assert.match(why(old, undefined), /there/); assert.match(why(n({ kind: "goal" }), by()), /found out/);
  assert.equal(keepOutdated(dir, [], [{ old: 1, by: 2, why: "w" }]), 0); assert.equal(keepOutdated(dir, [], undefined), 0);
});

test("a link needs both pages and a note from each, and shows on both while its notes stand", () => {
  const dir = project();
  memory(dir, FOUND);
  const asked = unsorted(dir), { ids } = numbered(dir, asked), page = (title, n) => ({ title, short: "s", lines: [{ text: "Holds: it is so", from: [n] }] });
  keepTopics(dir, asked, ids, [page("Cache size", 1), page("Page speed", 2), page("Disk", 3)]);
  const link = (o) => keepLinks(dir, ids, [{ one: "Cache size", other: "page speed", why: "The speed was measured with the old size.", from: [1, 2], ...o }]);
  assert.deepEqual([link({ other: "Nothing" }), link({ other: "Cache size" }), link({ from: [1] }), link({ from: [] }), link({ why: "" }), link({})], [0, 0, 0, 0, 0, 1]);
  const body = (t) => N.fullText(dir, N.all(dir).find((n) => n.kind === "topic" && n.text.startsWith(t)));
  assert.match(body("Cache size"), /See also Page speed \(n_\w+\): The speed was measured/); assert.match(body("Page speed"), /See also Cache size/); assert.doesNotMatch(body("Disk"), /See also/);
  link({ why: "It is 77 ms off." });
  assert.equal(body("Cache size").match(/See also/g).length, 1, "the new reason takes the place of the old one"); assert.match(body("Cache size"), /not in its notes: 77/);
  memory(dir, [...FOUND, { op: "retire", id: "m11", why: "broken ruler" }]);
  assert.doesNotMatch(body("Cache size"), /See also/);
});

test("the Librarian gets older notes in doubt with the new ones, and her word is checked", async () => {
  const dir = project();
  const old = note(dir, "Loading pages takes 41 ms with the cache on"), far = note(dir, "Birds sing in the morning only");
  keepTopics(dir, [{ id: old }, { id: far }], [old, far], [{ title: "Speed", short: "s", lines: [{ text: "Holds: 41 ms", from: [1] }] }]);
  N.dispute(dir, old, "slower here", "a worker"); N.dispute(dir, far, "no", "a worker"); await later();
  const by = note(dir, "Loading pages takes 9 ms since the cache was rewritten");
  for (let i = 0; i < 10; i++) note(dir, `Colour ${i} of the theme is ${"x".repeat(i + 4)}`);
  const asked = unsorted(dir), doubt = doubtOf(dir, null);
  assert.deepEqual(doubtful(dir, asked, doubt).map((x) => x.id), [old, far], "what a new note is about comes first");
  const at = asked.findIndex((a) => a.id === by) + 1;
  const r = await swarm({ ...sized("normal"), "librarian sorts": ({ brief }) => ({ topics: [{ title: "Speed", short: "s", lines: [{ text: "Holds: 9 ms", from: [at] }] }], outdated: [{ old: Number(/\n(\d+)\. \[[^\n]*Loading pages takes 41 ms/.exec(brief)[1]), by: at, why: "Measured again." }] }) }, {}, { dir, replay: true });
  assert.match(r.t3.seen.find((s) => s.name === "librarian sorts").brief, /# Older notes in doubt[^]*someone found this wrong: slower here/);
  assert.equal(get(dir, old).replaced?.by, by);
  assert.match(r.events.find((e) => e.type === "cards").plain, /1 older note was replaced/);
});
