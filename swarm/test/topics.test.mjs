// What the research skill found out is in the library too, and the Librarian sorts everything known into pages by subject.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { overview, read } from "../mnm/library.mjs";
import * as N from "../mnm/notes.mjs";
import { begins, keyOf } from "../mnm/reading.mjs";
import { research } from "../mnm/research.mjs";
import { keepTopics, numbered, subjects, unsorted } from "../mnm/topics.mjs";
import { project, script, sized, swarm, write } from "./fake-swarm.mjs";

const line = (id, kind, text, more = {}) => ({ op: "add", id, timestamp_utc: `2026-01-01T00:00:${id.slice(-2)}Z`, kind, who: "builder", status: "active", text, ...more });
const memory = (dir, rows) => write(dir, ".mnm/memory.jsonl", `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
const FOUND = Array.from({ length: 12 }, (_, i) => line(`m${10 + i}`, "discovery", `Cache size ${100 + i} gives ${40 + i}.5 ms on 20 repeats.`));
const as = (dir, role) => { const r = { run: "r", me: keyOf("r", role) }; begins(dir, { ...r, who: role, as: role, had: [] }); return r; };

test("what the research skill found out is in the library with its later history, for whoever plans or builds and not for judges", () => {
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
  for (const n of ["questioner", "dispatcher", "referee", "reviewer"]) if (next.names.includes(n)) assert.doesNotMatch(of(n), /by subject/, n);
});
