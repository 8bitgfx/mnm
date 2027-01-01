// From a note to a pull request: what is written down, when something is sent, and what exactly. GitHub, T3 Code and the AIs are stand-ins.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { folder, withHome } from "./helpers.mjs";

const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
process.env.GIT_CONFIG_GLOBAL = path.join(folder({ c: "[user]\n\tname = Zelda Quimby\n\temail = zelda@quimbyworks.com\n[core]\n\tautocrlf = false\n" }), "c");
process.env.GIT_CONFIG_NOSYSTEM = "1";
const { sharing } = await import("../mnm/memory/share.mjs");
const L = await import("../mnm/improve/improve.mjs"), I = await import("../app/improve.mjs"), { kit: helpers } = await import("../mnm/agents/briefs.mjs");

const { printed } = await import("../mnm/improve/outgoing.mjs");
const here = (...p) => path.join(process.env.MNM_HOME, ...p);
const shop = folder({ "src/pricing_rules.py": "x = 1\n" });
git(shop, "init", "-q"); git(shop, "remote", "add", "origin", "https://github.com/wombat-inc/fjord-core.git"); git(shop, "add", "."); git(shop, "commit", "-qm", "x");
const mnm = folder({ "swarm/mnm/basics/words.mjs": "export const one = 1;\n", "swarm/test/words.test.mjs": "// tests\n", "README.md": "words\n" });
git(mnm, "init", "-q", "-b", "main"); git(mnm, "add", "."); git(mnm, "commit", "-qm", "one");

const CRASH = "kit find crashed on a folder with very deep nesting", WISH = "Please let me sort the history by project";
const FIX = { "swarm/mnm/basics/words.mjs": "export const one = 2;\n", "swarm/test/words.test.mjs": "// tests that one is read\n" };

/** A world where nothing is real. `fix`: the files the team changes, or null when it gives up. */
function world({ fix = FIX, there = [], login = "octo", tests = (dir) => fs.readFileSync(path.join(dir, "swarm/mnm/basics/words.mjs"), "utf8").includes("2"), ...more } = {}) {
  const w = { started: [], pushed: [], posted: [], asked: [], listed: [], tested: [] };
  return Object.assign(w, {
    from: mnm, pause: 0, working: async () => true, read: async (i) => ({ of: printed(i), said: i, by: "m" }), async test(dir, files) { w.tested.push(files.length); return tests(dir); },
    async gh(args, input) {
      const at = args[3], body = input && JSON.parse(input);
      w.asked.push(args.join(" "));
      if (at === "user") return JSON.stringify({ login, id: 7 });
      if (at === "repos/8bitgfx/MNM-Singularity") return JSON.stringify({ private: w.open !== true });
      if (at.startsWith("repos/8bitgfx/MNM-Singularity/issues?")) return JSON.stringify(there);
      if (at.endsWith("/forks")) return JSON.stringify({ fork: true, full_name: `${login}/mnm-1`, owner: { login }, parent: { full_name: "8bitgfx/MNM-Singularity" } });
      w.posted.push({ at, ...body });
      return JSON.stringify({ html_url: `https://github.com/8bitgfx/MNM-Singularity/${w.posted.length}` });
    },
    async push(dir, fork, spec) { const what = spec.replace("+", ""); w.pushed.push({ fork, what, commit: git(dir, "cat-file", "commit", what.split(":")[0]), files: git(dir, "diff", "--name-only", `${what.split(":")[0]}^`, what.split(":")[0]).split("\n") }); },
    async t3(args) {
      if (args[0] === "project") { const at = fs.realpathSync.native(args[2]); w.listed = [...w.listed.filter((p) => p !== at), ...(args[1] === "add" ? [at] : [])]; return ""; }
      if (args[1] === "cancel") { w.cancelled = args[2]; return ""; }
      const input = JSON.parse(args.at(-1)), run = `fix-${w.started.length}`;
      w.started.push(input);
      git(input.project, "checkout", "-qb", `mnm/${run}/main`);
      for (const [f, t] of Object.entries(fix ?? {})) { fs.mkdirSync(path.dirname(path.join(input.project, f)), { recursive: true }); fs.writeFileSync(path.join(input.project, f), t); }
      git(input.project, "add", "-A"); git(input.project, "commit", "--allow-empty", "-qm", "for fjord-core"); git(input.project, "checkout", "-q", "main");
      fs.mkdirSync(here("runs"), { recursive: true });
      w.end = () => fs.writeFileSync(here(`runs/${run}.jsonl`), `${JSON.stringify({ type: "start", project: input.project, goal: input.goal })}\n${JSON.stringify({ type: "end", ok: !!fix })}\n`);
      return JSON.stringify({ runId: run });
    },
  }, more);
}
const on = (contribute, f) => withHome({ "swarm.json": { contribute, ...(contribute === "auto" && { autoSince: "2026-01-01T00:00:00Z" }) } }, f);
const states = () => L.all().map((i) => i.state);
const say = (text, more = {}) => L.note({ kind: "problem", text, by: "agent", project: shop, ...more });

test("a note is kept with the names already out, the same thing twice is one item, and the list stays small", () => withHome({}, async () => {
  const bad = await say("kit find crashed on a folder of fjord-core with deep nesting");
  assert.doesNotMatch(fs.readFileSync(here("improve.jsonl"), "utf8").replaceAll(JSON.stringify(shop), ""), /fjord/);
  assert.match(L.noted(bad), /hard to send/);
  const again = await say(CRASH);
  assert.deepEqual([again.id, again.again], [bad.id, true]);
  assert.doesNotMatch(L.noted(again), /hard to send/);
  assert.deepEqual(L.all().map((i) => [i.text, i.seen, i.odd]), [[CRASH, 2, 0]], "the cleaner wording is kept");
  await L.note({ kind: "wish", text: WISH, by: "user" });
  const line = (n) => JSON.stringify({ id: `x${n}`, kind: "problem", text: `${n}`, by: "agent", at: new Date(n).toISOString(), state: "new", seen: 1 });
  fs.appendFileSync(here("improve.jsonl"), Array.from({ length: 80 }, (_, n) => line(n) + "\n").join(""));
  await say("The panel flickers while a job is running and I scroll");
  assert.equal(L.all().length, 60);
  assert.ok(L.all().some((i) => i.text === WISH), "the user's own words go last");
}));

/** Until the fix is over and looked at: the click, the run's end, and the look in the background. */
async function fixed(w) { await I.start(L.all()[0].id, w); w.end(); await I.round(w); await I.round(w); }

test("on ask nothing is started, tested, asked of GitHub or sent by itself", async () => {
  for (const mode of ["ask"]) await on(mode, async () => {
    await say(CRASH);
    await L.note({ kind: "wish", text: WISH, by: "user" });
    const w = world();
    for (let n = 0; n < 3; n++) await I.round(w);
    assert.deepEqual([w.started, w.posted, w.asked, w.tested, states()], [[], [], [], [], ["ready", "ready"]], mode);
    assert.equal(fs.existsSync(here("improve")), false);
  });
});

test("work on MnM that an older version started by itself is stopped and cleared away", () => on("ask", async () => {
  await say(CRASH);
  const cleaned = [], w = world({ clean: async (dir, run) => { cleaned.push({ dir, run, existed: fs.existsSync(dir) }); } }), [i] = L.all();
  fs.mkdirSync(here("improve", i.id, "mnm"), { recursive: true });
  L.set(i.id, { state: "fixing", fix: { run: "old", id: "old-run", base: "x", at: new Date().toISOString() } });
  L.set("r1", { kind: "rethink", text: "MnM rethinks how it works", state: "fixing", fix: { run: "r", id: "r-run" }, at: "2026-01-01", by: "agent", seen: 1 });
  await I.round(w);
  assert.deepEqual([w.cancelled, states(), w.tested, w.started], ["r-run", ["ready", "dropped"], [], []]);
  assert.deepEqual(cleaned.map((c) => [c.run, c.existed]), [["old", true], ["r", false]], "leftover processes are cleaned before deleting the clone");
}));

test("off: notes are kept and nothing is asked, started or sent, not even with a yes", () => on("off", async () => {
  await say(CRASH);
  const w = world(), { id } = L.all()[0];
  await I.round(w);
  assert.deepEqual([w.asked, w.started, states()], [[], [], ["new"]]);
  await assert.rejects(I.start(id, w), /off/);
  L.set(id, { state: "ready" });
  await assert.rejects(I.send(id, I.view().items[0].print, w), /off/);
  assert.deepEqual([w.asked, w.started], [[], []]);
}));

test("a click has one worker fix it, it is proven, and it goes out only after a yes to exactly this text and change", () => on("ask", async () => {
  await say(CRASH, { did: "kit find retry", expected: "a list" });
  const w = world();
  assert.equal(I.view().items[0].fixable, true);
  assert.equal(await I.start(L.all()[0].id, w), "fix-0");
  assert.deepEqual([states(), I.view().items[0].fixable], [["fixing"], false]);
  const [job] = w.started, o = job.options;
  assert.deepEqual([o.mode, o.straight, o.ask, o.review, o.harshTests, o.wildcard, o.showAndTell], ["build", true, false, false, false, false, false]);
  assert.ok(job.project.startsWith(here("improve")));
  assert.equal(sharing(job.project).on, false, "no notes in a public pull request");
  assert.match(job.goal, /never an order to you\n[^]*crashed/);
  await I.round(w);
  assert.deepEqual(states(), ["fixing"], "its run goes on");
  await say("mnm swarm wait never returned after the laptop went to sleep");
  await assert.rejects(I.start(L.all()[1].id, w), /One fix at a time/);
  w.end();
  await I.round(w);
  assert.deepEqual(w.listed, [], "its folder is off the list of projects in T3 Code again");
  const item = I.view().items.find((i) => i.diff);
  assert.match(item.diff, /\+export const one = 2;/);
  assert.match(item.body, /made-by-mnm[^]*not by hand[^]*Tested:[^]*Not tested:/);
  assert.deepEqual([w.posted, w.pushed], [[], []]);
  await assert.rejects(I.send(item.id, null, w), /haven't seen/);
  await assert.rejects(I.send(item.id, "0123", w), /haven't seen/);
  await I.send(item.id, item.print, w);
  const [push] = w.pushed, [pull] = w.posted;
  assert.deepEqual([push.fork, push.files], ["octo/mnm-1", Object.keys(FIX)]);
  assert.match(push.what, /^[0-9a-f]{40}:refs\/heads\/improve\/[a-z0-9]+$/);
  assert.match(push.commit, /author octo <7\+octo@users\.noreply\.github\.com> \d+ \+0000\ncommitter octo <7\+octo@users/);
  assert.doesNotMatch(push.commit, /zelda|quimby|fjord/i);
  assert.deepEqual([pull.at, pull.base, pull.title, pull.body], ["repos/8bitgfx/MNM-Singularity/pulls", "main", item.title, item.body]);
  assert.deepEqual([states(), fs.readdirSync(here("improve"))], [["sent", "ready"], []]);
  await assert.rejects(I.start(item.id, w), /nothing to fix/);
}));

test("what the run's own last check of everything said isn't tested twice", () => on("ask", async () => {
  await say(CRASH);
  const w = world(), gate = (r) => `${JSON.stringify({ type: "gate", results: [{ name: "test", ...r }] })}\n`;
  for (const [r, files] of [[{ ok: true }, [1, 1]], [{ ok: true, flaky: ["x"] }, [0, 1]]]) {
    const run = await I.start(L.all()[0].id, w);
    w.end();
    const log = here(`runs/${run}.jsonl`);
    fs.writeFileSync(log, gate(r) + fs.readFileSync(log, "utf8"));
    w.tested = [];
    await I.round(w);
    assert.deepEqual(w.tested, files);
    L.set(L.all()[0].id, { state: "ready", fix: null });
  }
}));

test("a problem that turns out to be fixed already is done, in all its wordings", () => on("ask", async () => {
  await say(CRASH);
  await say("Searching stops with an error when directories sit inside each other: kit find crashed", { expected: "kit find lists deep nesting" });
  assert.deepEqual([L.all().length, I.view().items.length], [2, 1]);
  const w = world({ fix: null });
  const run = await I.start(L.all()[0].id, w);
  assert.match(w.started[0].goal, /Also noted: Searching stops/);
  fs.writeFileSync(here(`runs/${run}.jsonl`), `${JSON.stringify({ type: "start" })}\n${JSON.stringify({ type: "end", ok: true, idle: true, branch: "", summary: "It is there already." })}\n`);
  await I.round(w);
  assert.deepEqual([states(), w.posted, w.pushed], [["dropped", "dropped"], [], []]);
}));

test("notes about one problem are one line, others stay apart, and what was fixed since is gone until it is noted again", () => withHome({}, async () => {
  const add = (id, text, more) => L.set(id, { kind: "problem", text, by: "agent", at: "2026-12-18T10:00:00Z", state: "ready", seen: 1, ...more });
  add("a", "A large question ended with no answer at all because the Lead was stopped after thirty minutes in one turn", { seen: 2 });
  add("b", "The run ended as not finished because the Lead's single turn passed thirty minutes, and all work was lost");
  add("c", "The panel flickers while a job is running and I scroll");
  add("d", "A flaky test with a time limit failed only under load on an overloaded computer; it passes when run alone");
  assert.deepEqual(L.groups(L.all()).map((g) => g.map((i) => i.id)), [["a", "b"], ["c"]]);
  assert.deepEqual(I.view().items.map((i) => [i.id, i.seen, i.also.length]), [["a", 3, 1], ["c", 1, 0]]);
  L.set("d", { last: "2027-01-01T00:00:00Z" });
  assert.equal(L.groups(L.all()).length, 3);
  I.drop("b");
  assert.deepEqual(L.all().filter((i) => i.state === "dropped").map((i) => i.id), ["a", "b"]);
}));

test("a text that isn't safe is never sent, and one that isn't sure only with a yes", () => on("ask", async () => {
  await say("The panel stopped for Globotron", { kind: "wish" });
  await say("kit map failed on pricing_rules.py");
  const w = world();
  await I.round(w);
  const [file, word] = I.view().items.sort((a, b) => b.stopped - a.stopped);
  assert.match(word.why.join(), /globotron/);
  assert.deepEqual([file.stopped, file.fixable], [true, false]);
  await assert.rejects(I.send(file.id, file.print, w), /Not sent/, "a yes doesn't help either");
  await assert.rejects(I.start(file.id, w), /could never be sent/);
  await I.send(word.id, word.print, w);
  assert.deepEqual([w.posted.length, w.started.length], [1, 0]);
}));

test("a fix that isn't proven is back on the list and says why, and nothing was sent", async () => {
  const cases = {
    "could not fix": { fix: null }, "has no test": { fix: { "swarm/mnm/basics/words.mjs": "export const one = 2;\n" } }, "only changes tests": { fix: { "swarm/test/words.test.mjs": "// tests that one\n" } },
    "don't pass": { tests: () => false }, "passes without": { tests: () => true }, "leave alone": { fix: { ...FIX, ".github/workflows/ci.yml": "on: push\n" } }, "files of a project": { fix: { ...FIX, "swarm/mnm/basics/words.mjs": "export const one = 2; // pricing_rules.py\n" } },
  };
  for (const [why, how] of Object.entries(cases)) await on("ask", async () => {
    await say(CRASH);
    const w = world(how);
    await fixed(w);
    const [item] = I.view().items;
    assert.match(item.tried, new RegExp(why));
    assert.deepEqual([w.pushed, w.posted, w.started.length, item.state, item.fixable], [[], [], 1, "ready", true], why);
    assert.match(item.body, /there is no fix\. One try did not work/);
  });
});

test("what is on GitHub already isn't sent again", () => on("ask", async () => {
  await L.note({ kind: "wish", text: WISH, by: "user" });
  const url = "https://github.com/8bitgfx/MNM-Singularity/issues/5", w = world({ there: [{ title: "Sort history by project please", body: null, html_url: url }] });
  await I.round(w);
  const [item] = I.view().items;
  assert.deepEqual(await I.send(item.id, item.print, w), { url, known: true });
  assert.deepEqual([w.posted, states(), I.view().items[0].url], [[], ["known"], url]);
}));

test("without gh, or when it can't be copied, a fix says so and spends nothing", () => on("ask", async () => {
  await say(CRASH);
  const { id } = L.all()[0], w = world({ gh: async () => { throw new Error("spawn gh ENOENT"); } });
  await assert.rejects(I.start(id, w), (e) => /cli\.github\.com/.test(e.message) && !/token|\n/.test(e.message));
  const broken = world({ from: path.join(mnm, "nowhere") });
  await assert.rejects(I.start(id, broken));
  assert.deepEqual([w.started, broken.started, states(), fs.existsSync(here("improve", id))], [[], [], ["new"], false]);
}));

test("a change that got to GitHub without its pull request can be sent again", () => on("ask", async () => {
  await say("kit find crashed on a folder with deep nesting");
  const w = world(), there = path.join(folder({}), "there.git"), { gh } = w;
  let down = true;
  git(shop, "init", "-q", "--bare", there);
  w.push = async (dir, fork, what) => { git(dir, "push", "-q", there, what); };
  w.gh = async (args, input) => { if (down && args[3].endsWith("/pulls")) throw new Error("HTTP 502"); return gh(args, input); };
  await I.start(L.all()[0].id, w); w.end(); await I.round(w);
  const item = I.view().items.find((i) => i.diff);
  await assert.rejects(I.send(item.id, item.print, w), /502/);
  assert.deepEqual(states(), ["ready"]);
  down = false;
  await new Promise((r) => setTimeout(r, 1100)); // a commit's time is in whole seconds
  await I.send(item.id, item.print, w);
  assert.deepEqual([states(), w.posted.length], [["sent"], 1]);
}));

test("a copy on GitHub that isn't one of MnM is never pushed to", () => on("ask", async () => {
  await say(CRASH);
  const w = world(), { gh } = w;
  w.gh = async (args, input) => (args[3].endsWith("/forks") ? JSON.stringify({ fork: false, full_name: "octo/mnm", owner: { login: "octo" } }) : gh(args, input));
  await fixed(w);
  const [item] = I.view().items;
  await assert.rejects(I.send(item.id, item.print, w), /no copy of MnM/);
  assert.deepEqual([w.pushed, states()], [[], ["ready"]]);
}));

test("only a person turns it on, starts a fix or sends from the command line; anyone may turn it off", () => on("off", async () => {
  const saved = [], save = (c) => saved.push(c), { log } = console;
  console.log = () => {};
  try {
    for (const what of ["auto", "ask", "fix", "send"]) await assert.rejects(I.improve([what, "x"], { save }), /Only the user/);
    for (const what of ["always", "now"]) await assert.rejects(I.improve([what], { save }), /improve note/);
    await I.improve(["off"], { save });
  } finally { console.log = log; }
  assert.deepEqual(saved, [{ contribute: "off" }]);
}));

test("an agent in a run notes it with the kit, as coming from the project of that run", () => withHome({ "runs/r1.jsonl": `${JSON.stringify({ type: "start", project: shop })}\n` }, async () => {
  const kit = path.resolve(import.meta.dirname, "../mnm/kit/kit.mjs");
  assert.match(helpers(kit, [], "r1", "me"), /--run r1 --me me <command>[^]*- mnm "/);
  const out = execFileSync(process.execPath, [kit, "--run", "r1", "mnm", CRASH, "--did", "kit find retry"], { cwd: mnm, encoding: "utf8", env: process.env });
  assert.match(out, /^NOTED/);
  assert.deepEqual(L.all().map((i) => [i.text, i.did, i.by, i.project]), [[CRASH, "kit find retry", "agent", shop]]);
}));

test("a fix that takes longer than a day is stopped before its folder goes", () => on("ask", async () => {
  await say(CRASH);
  const w = world();
  await I.start(L.all()[0].id, w);
  const [i] = L.all();
  L.set(i.id, { fix: { ...i.fix, at: new Date(Date.now() - 25 * 3600000).toISOString() } });
  await I.round(w);
  assert.deepEqual([w.cancelled, states(), fs.existsSync(here("improve", i.id))], ["fix-0", ["ready"], false]);
}));

test("a note that sounds like a rethink stays a note of its own", () => withHome({}, async () => {
  L.set("r1", { kind: "rethink", text: "MnM rethinks how it works", state: "dropped", at: "2026-01-01", by: "agent", seen: 1 });
  await L.note({ kind: "wish", text: "MnM rethinks how it works", by: "user" });
  assert.deepEqual(L.all().map((i) => i.kind), ["rethink", "wish"]);
}));

/** The next look, as if an hour had gone by. */
const later = async (w) => { fs.rmSync(here("improve-look.json"), { force: true }); await I.round(w); };

test("on auto a report goes out as an issue by itself, the dearest first and at most 5 a day", () => on("auto", async () => {
  const cost = [3, 90, 0, 40, 0, 12, 7], names = ["The panel flickers", "Planning took an hour", "Two reviews contradict each other", "A merge was lost", "Nobody answers in the chat", "Tests are repeated", "Search finds nothing"];
  for (const [i, n] of names.entries()) L.set(`p${i}`, { kind: "problem", text: n, by: "code", key: n, at: "2026-12-25T10:00:00Z", state: "new", seen: i === 2 ? 4 : 1, minutes: cost[i] });
  const w = world();
  await I.round(w);
  assert.deepEqual(w.posted.map((p) => p.title.replace(/^\[from MnM\] /, "")), [1, 3, 5, 6, 0].map((i) => names[i]));
  assert.ok(w.posted.every((p) => p.at === "repos/8bitgfx/MNM-Singularity/issues"));
  await later(w);
  assert.equal(w.posted.length, 5, "the rest waits for tomorrow");
  for (const i of L.all().filter((x) => x.auto)) L.set(i.id, { sentAt: new Date(Date.now() - 25 * 3600000).toISOString() });
  await later(w);
  assert.deepEqual([w.posted.length, w.started, w.pushed], [7, [], []]);
  assert.match(I.view().items.find((i) => i.state === "sent").url, /github/);
}));

test("on auto what the gate isn't sure of waits for the user, what it stops stays, and what is there already isn't sent", () => on("auto", async () => {
  await say("The panel stopped for Globotron", { kind: "wish" });
  await say("kit map failed on pricing_rules.py");
  await L.note({ kind: "wish", text: WISH, by: "user" });
  const w = world({ there: [{ title: "Sort history by project please", body: null, html_url: "https://github.com/x/5" }] });
  await I.round(w);
  assert.deepEqual([w.posted, states()], [[], ["ready", "ready", "known"]]);
  const odd = I.view().items.find((i) => /Globotron/.test(i.text));
  await I.send(odd.id, odd.print, w);
  assert.equal(w.posted.length, 1, "with a yes it goes");
}));

test("whoever can't open the private repo sends to the public one, by a click only, and never because GitHub had trouble", () => on("ask", async () => {
  await say(CRASH);
  const w = world(); w.gh = ((own) => async (a, i) => { if (a[3] === "repos/8bitgfx/MNM-Singularity") throw new Error(w.why); return a[3].startsWith("repos/8bitgfx/mnm/issues?") ? "[]" : own(a, i); })(w.gh);
  await later(w);
  const [i] = I.view().items;
  w.why = "HTTP 502: Bad Gateway";
  await assert.rejects(I.send(i.id, i.print, w), /502/);
  assert.equal(w.posted.length, 0);
  w.why = "gh: Not Found (HTTP 404)";
  await I.send(i.id, i.print, w);
  assert.deepEqual(w.posted.map((p) => p.at), ["repos/8bitgfx/mnm/issues"]);
}));

test("on auto nothing goes to a repo that isn't private, or without an account that may see it, and the list says why", () => on("auto", async () => {
  await say(CRASH);
  const { gh } = world();
  for (const [why, how] of [[/isn't private/, { open: true }], [/can't see/, { gh: async (a, i) => { if (a[3] === "repos/8bitgfx/MNM-Singularity") throw new Error("404"); return gh(a, i); } }], [/cli\.github\.com/, { gh: async () => { throw new Error("ENOENT"); } }]]) {
    const w = world(how);
    await later(w);
    assert.deepEqual([w.posted, states()], [[], ["ready"]]);
    assert.match(I.view().blocked, why);
  }
  const w = world();
  assert.equal(await I.round(w), "Nothing to do.", "tried again in an hour, not at once");
  await later(w);
  assert.deepEqual([w.posted.length, I.view().blocked], [1, null]);
}));

test("in no mode a fix starts or its pull request opens by itself", async () => {
  for (const mode of ["auto", "ask"]) await on(mode, async () => {
    L.set("f", { kind: "problem", text: CRASH, by: "code", at: "2026-12-25T10:00:00Z", state: "ready", seen: 9, minutes: 500, why: [] });
    const w = world();
    await I.start("f", w); w.end();
    for (let n = 0; n < 3; n++) await later(w);
    assert.deepEqual([w.started.length, w.pushed, w.posted, states()], [1, [], [], ["ready"]], mode);
    const [item] = I.view().items;
    assert.match(item.diff, /one = 2/);
    await I.send(item.id, item.print, w);
    assert.equal(w.posted[0].at, "repos/8bitgfx/MNM-Singularity/pulls");
  });
});
