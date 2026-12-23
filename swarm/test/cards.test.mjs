// The file cards, the parts of a contract a job gets, and the Librarian in a whole run.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { LEAN } from "../mnm/agents/lean.mjs";
import { project, script, sized, swarm, write, git, tmp, lastRun } from "./fake-swarm.mjs";
import { card, forJob, forPlan, keep, wanted } from "../mnm/memory/cards.mjs";
import * as C from "../mnm/agents/contract.mjs";
import { blobs } from "../mnm/run/repo.mjs";

const LONG = `// Adds up\nexport function addUp(a, b) {\n  return a + b;\n}\nexport const LIMIT = 3;\n${"// filler line\n".repeat(700)}`;
const commit = (d) => { git(d, "add", "-A"); git(d, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "more"); };
const sample = () => { const d = project(); for (const f of ["one", "two", "three"]) write(d, `src/${f}.js`, LONG); commit(d); return d; };
const cardOf = (file, more = {}) => ({ file, what: "Adds numbers with `addUp`.", parts: [{ name: "addUp(a, b)", does: "the sum" }, { name: "madeUp", does: "nothing" }], ...more });

test("a card keeps every line, marks what isn't in the file, and is gone once the file changes", async () => {
  const d = sample(), at = await blobs(d), asked = [{ file: "src/one.js", n: 2 }, { file: "src/two.js", n: 1 }];
  assert.equal(keep(d, d, at, asked, { cards: [cardOf("src/one.js", { careful: "`LIMIT` is 3." }), cardOf("src/two.js", { what: "Uses `notThere`." }), cardOf("src/three.js")], page: "Run `src/one.js` first.\nThen `src/gone.js`." }), 2, "one nobody asked for");
  assert.equal(card(d, at, "src/one.js"), `src/one.js (${LONG.split("\n").length} lines): Adds numbers with \`addUp\`.\n  2 addUp: the sum\n  (no such name found) madeUp: nothing\n  Careful: \`LIMIT\` is 3.`);
  assert.match(card(d, at, "src/two.js"), /Uses `notThere`\. \(not in this file: notThere\)/);
  const plan = forPlan(d, at, "x");
  assert.match(plan, /Run `src\/one\.js` first\.[^]*- src\/one\.js \(/);
  assert.match(plan, /`src\/gone\.js`\. \(not in the repo: src\/gone\.js\)/);
  assert.match(forJob(d, at, "Change addUp in src/one.js."), /2 addUp: the sum/);
  assert.equal(forJob(d, at, "Something else"), "");
  write(d, "src/one.js", LONG + "// new\n"); commit(d);
  assert.equal(card(d, await blobs(d), "src/one.js"), "");
});

const part = (n, file, more = "") => `## ${n}. Piece (\`${file}\`)\n${more}${"Exact words. ".repeat(120)}`;
const CONTRACT = ["# All", "## Rules for everybody\nNever touch `x.py`.", part(1, "a.py", "`compute_total(x)` returns y. "), part(2, "b.py"), part(3, "c.py"), part(4, "d.py", "Calls `compute_total`. ")].join("\n\n");
test("a job gets the parts of a long contract about its files, word for word, and the titles of the rest", () => {
  const { text, rest } = C.forJob(CONTRACT, { files: ["src/b.py"], instructions: "Do it." });
  assert.match(text, /Never touch[^]*## 2\. Piece/);
  assert.deepEqual(rest.map((r) => r.title), ["1. Piece (`a.py`)", "3. Piece (`c.py`)", "4. Piece (`d.py`)"]);
  assert.match(C.sections(CONTRACT)[rest[0].n - 1].text, /compute_total\(x\)/, "the number opens that part");
  assert.ok(CONTRACT.includes(C.sections(CONTRACT)[3].text) && text.includes(C.sections(CONTRACT)[3].text));
  const left = (t, near) => C.forJob(CONTRACT, t, near).rest.map((r) => r.title[0]).join("");
  assert.equal(left({ files: ["src/b.py"], instructions: "Call `compute_total`." }), "3");
  assert.equal(left({ files: ["src/b.py"], instructions: "See section 3." }), "14");
  assert.equal(left({ files: ["src/b.py"] }, ["a.py"]), "34", "what it builds on");
  assert.deepEqual(C.forJob("## 1. a.py\nshort", { files: ["b.py"] }), { text: "## 1. a.py\nshort", rest: [] });
});

test("parts about files with the same name go by the folder, so nobody gets everybody's", () => {
  const contract = ["## All\nRules.", ...["a", "b", "c", "d"].map((d) => `## solvers/${d}/solve.py\n${"Exact words. ".repeat(120)}`)].join("\n\n");
  assert.deepEqual(C.forJob(contract, { files: ["solvers/b/solve.py"], instructions: "" }).rest.map((r) => r.title[8]), ["a", "c", "d"]);
  assert.equal(C.forJob(contract, { files: ["elsewhere/solve.py"], instructions: "" }).rest.length, 0, "unsure which: all of them");
});

test("builders get every rule of Ponytail, without what is for a person at a keyboard", () => {
  const original = fs.readFileSync(path.join(import.meta.dirname, "../mnm/agents/ponytail.md"), "utf8").replace(/\r/g, "");
  const rules = original.slice(original.indexOf("## Before you write"), original.indexOf("## Levels")).trim();
  assert.ok(rules.length > 2000 && LEAN.includes(rules));
  assert.doesNotMatch(LEAN, /ponytail lite|stop ponytail|End your reply|ultra/);
});

test("the Librarian reads what others had to read, and the next ones get the cards", async (t) => {
  const { DatabaseSync } = await import("node:sqlite").catch(() => ({}));
  if (!DatabaseSync) return t.skip("this Node has no sqlite");
  const dir = sample(), home = fs.mkdtempSync(path.join(tmp, "t3-")), old = process.env.T3CODE_HOME;
  fs.mkdirSync(path.join(home, "userdata"));
  const db = new DatabaseSync(path.join(home, "userdata/statev2.sqlite"));
  db.exec("CREATE TABLE orchestration_v2_projection_turn_items (thread_id TEXT, ordinal INTEGER, type TEXT, payload_json TEXT)");
  for (const [i, f] of ["one", "two", "three"].entries()) db.prepare("INSERT INTO orchestration_v2_projection_turn_items VALUES ('lead', ?, 'command_execution', ?)").run(i, JSON.stringify({ input: `cat /copy/src/${f}.js` }));
  db.close();
  process.env.T3CODE_HOME = home;
  try {
    assert.equal((await wanted(dir, dir, await blobs(dir), ["lead"])).length, 3);
    const { questions: _, ...plan } = script()({ name: "lead" }), lead = () => ({ ...plan, contract: CONTRACT });
    const work = ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); return { worktree: dir, summary: "add works" }; };
    const first = await swarm({ ...sized("normal"), lead, "1-core": work, librarian: () => ({ cards: ["one", "two", "three"].map((f) => cardOf(`src/${f}.js`)), page: "Adds numbers." }) }, {}, { dir, replay: true });
    assert.equal(first.out.ok, true, JSON.stringify(first.out));
    assert.equal(first.events.find((e) => e.type === "cards").files, 3);
    const told = first.t3.seen.find((s) => s.name === "librarian").brief, brief = first.t3.seen.find((s) => s.name === "1-core add 0").brief;
    assert.match(told, /- src\/one\.js[^]*You only write down what is in the files/);
    assert.match(brief, /Never touch[^]*Left out, because[^]*kit contract <number>\n3\. 1\. Piece/);
    assert.equal(lastRun().findLast((e) => e.type === "plan").contract, CONTRACT);
    const next = await swarm({ ...sized("normal"), lead }, {}, { dir });
    const of = (n) => next.t3.seen.find((s) => s.name === n).brief;
    assert.ok(!next.names.includes("librarian"), "every file has its card");
    assert.match(of("lead"), /# The project in short[^]*Adds numbers\.[^]*- src\/one\.js/);
    for (const n of ["examine 1", "dispatcher", "check", "reviewer"]) if (next.names.includes(n)) assert.doesNotMatch(of(n), /The project in short/, `${n} looks for himself`);
  } finally { if (old === undefined) delete process.env.T3CODE_HOME; else process.env.T3CODE_HOME = old; }
});
