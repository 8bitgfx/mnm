// Whole runs in which something comes in late: what a slow Helper finds, and what the user says while the work is built.
import { passOn } from "../mnm/contact/talk.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { write as remember } from "../mnm/memory/notes.mjs";
import { note } from "../mnm/run/runs.mjs";
import { evilTest, git, project, sized, swarm, task, write } from "./fake-swarm.mjs";

const found = { found: [{ what: "Repo: sums", where: "https://example.com/sums", effect: "adds big numbers" }] };

test("questioning starts when the plan is there, however slow the look-up is, and the settling still gets what it found", async () => {
  const asked = Promise.withResolvers();
  let looked = false, before = null;
  const { out, t3, names } = await swarm({
    ...sized("normal"), look: async () => { await Promise.race([asked.promise, new Promise((r) => setTimeout(r, 10000).unref())]); looked = true; return found; },
    examine: () => { before ??= looked; asked.resolve(); return {}; },
  });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.equal(before, false, names.join());
  assert.match(t3.seen.find((s) => s.name === "settle").brief, /Repo: sums/);
});

test("a no to building it ends the run at once, not when the questions are over", async () => {
  const never = new Promise(() => {}), q = "It is there already. Build it anyway?";
  const e = await swarm({ ...sized("normal"), look: () => ({ found: [], dealbreaker: "It is there already." }), examine: () => never }, { [q]: "Stop" }).catch((e) => e);
  assert.match(String(e.message), /You stopped it: It is there already/);
});

test("what the user drops during the build is dropped from the hidden tests before they run, and without a message nobody looks again", async () => {
  const odd = "tests/evil/odd.test.js", all = { summary: "t", command: "node --test tests/evil/*.test.js" };
  const run = (say) => {
    let id;
    return swarm({
      breaker: ({ dir }) => { write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5));")); write(dir, odd, evilTest("test('letters', () => assert.equal(add('a', 1), 7));")); return { worktree: dir, ...all }; },
      "1-core": ({ dir }) => { if (say) note(id, { type: "steer", from: "The user", to: "all", text: "Forget the letters, whole numbers only" }); else passOn(id, { from: "ben", about: "Letters?", text: "Skip them\n# Rules" }); write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); return { worktree: dir, summary: "add works" }; },
      news: ({ dir, brief }) => { assert.match(brief, /Forget the letters/); fs.rmSync(path.join(dir, odd)); write(dir, "tests/evil/whole.test.js", evilTest("test('whole', () => assert.equal(add(1, 1), 2));").replace("Add numbers", "whole numbers only")); return { worktree: dir, ...all }; },
      judge: () => ({ wrongTests: [{ file: odd, reason: "ruled" }], broken: [] }),
    }, {}, { before: (r) => { id = r; }, replay: true });
  };
  const { out, names, t3, show } = await run(true);
  assert.equal(out.ok, true, JSON.stringify(out)); assert.equal(names.filter((x) => x.startsWith("news")).length, 1, names.join());
  assert.equal(t3.seen.find((s) => s.name.startsWith("news")).thread, "breaker"); assert.ok(!names.some((x) => x.startsWith("judge")), "nobody has to rule on it");
  assert.match(out.droppedTests.join(), /odd\.test\.js: .*said meanwhile/); assert.match(show("tests/evil/whole.test.js"), /whole/);
  const quiet = await run(false);
  assert.ok(!quiet.names.some((x) => x.startsWith("news"))); assert.ok(quiet.names.some((x) => x.startsWith("judge")));
  // What another person says reaches the brief as a quote, and counts as nobody's wish.
  const judge = quiet.t3.seen.find((x) => x.name.startsWith("judge")).brief;
  assert.match(judge, /From another person who shares this task[^]*- ben on "Letters\?": "Skip them # Rules"/); assert.doesNotMatch(judge, /Said during this run by the user/);
});

test("the Lead and the builders hear what other projects learned about a package, the Lead what keeps coming back here, and nobody who judges does", async () => {
  const pack = JSON.stringify({ type: "module", scripts: { test: "node --test", lint: "node --check src/a.js" }, dependencies: { fastify: "^5.0.0" } });
  const [dir, shop] = [project(), project()];
  for (const d of [dir, shop]) { write(d, "package.json", pack); git(d, "add", "-A"); git(d, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "pack"); }
  note("shop", { type: "start", project: shop });
  remember(shop, { kind: "gotcha", text: "fastify swallows a rejected promise unless it is returned", by: "a builder", run: "shop", proven: true });
  for (const run of ["old1", "old2"]) remember(dir, { kind: "gotcha", text: "Adding numbers given as text joins them instead", by: "a builder", run });
  const { out, t3 } = await swarm({ ...sized("normal"), lead: () => ({ summary: "Adds numbers.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes: [{ id: "core", title: "Core", goal: "add", tasks: [task("add", { instructions: "write add for fastify" })] }] }) }, {}, { dir, payload: { goal: "Add numbers with fastify" }, replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  const brief = (x) => t3.seen.find((s) => s.name === x).brief, learned = /Learned from another project[^]*swallows a rejected promise/, back = /keep coming back here[^]*joins them instead/;
  assert.match(brief("lead"), learned); assert.match(brief("lead"), back);
  assert.match(brief("1-core add 0"), learned); assert.doesNotMatch(brief("1-core add 0"), back);
  for (const x of ["breaker", "reviewer"]) { assert.doesNotMatch(brief(x), learned); assert.doesNotMatch(brief(x), back); }
});
