import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { atLeast, command, everything, NEEDS } from "../../bin/setup.mjs";
import { look, verdict } from "../app/doctor.mjs";
import { findT3, quick, shortPath, trusted } from "../app/frontend.mjs";
import { catchUp, checkVersion, distOf, finish, followT3, foreignChanges, panelNow, remove, setup, steps, stepsLeft, teach } from "../app/setup.mjs";
import { createServer, healthy } from "../app/server.mjs";
import { aside, installed as commit, land, news, owed, showPanel, sourceOf } from "../app/update.mjs";
import { hookUp } from "../mnm/contact/hookup.mjs";
import { folder } from "./helpers.mjs";
import { startupPath } from "../mnm/computer/service.mjs";

// setup teaches the agents it finds in the user's home. In here that is an empty folder, never the real one.
process.env.HOME = process.env.USERPROFILE = folder({});

/** An Electron archive with these files in it, packed the way T3 Code's are. */
function asar(file, files) {
  const root = { files: {} }, parts = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const dirs = name.split("/"), last = dirs.pop(), data = Buffer.from(text);
    const dir = dirs.reduce((d, n) => (d.files[n] ??= { files: {} }), root);
    dir.files[last] = { size: data.length, offset: String(offset) };
    offset += data.length; parts.push(data);
  }
  const json = Buffer.from(JSON.stringify(root)), room = Math.ceil(json.length / 4) * 4, head = Buffer.alloc(16 + room);
  head.writeUInt32LE(4, 0); head.writeUInt32LE(room + 8, 4); head.writeUInt32LE(room + 4, 8); head.writeUInt32LE(json.length, 12);
  json.copy(head, 16);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([head, ...parts]));
}
const PAGE = "<html><style>.m{}</style><div id=\"root\"></div><script type=\"module\">panel('$&')</script></html>";
const CLIENT = { "apps/server/dist/client/index.html": "<head></head><div id=\"root\"></div>", "apps/server/dist/client/assets/app.js": "t3()" };
function installed(version = "0.1.16") {
  const d = folder({});
  asar(path.join(d, "app.asar"), { "package.json": JSON.stringify({ version }) });
  asar(path.join(d, "server.asar"), CLIENT);
  return d;
}

/** The repo these tests are run from: a clone of either one, or npm's copy. */
const { repo: HERE } = await sourceOf(path.resolve(import.meta.dirname, "../.."));

/** Runs with MnM's and T3 Code's folders somewhere else, and keeps what was printed. */
async function inHomes(f, t3files = {}) {
  const before = { ...process.env }, log = console.log, said = [];
  Object.assign(process.env, { MNM_HOME: folder({}), T3CODE_HOME: folder(t3files) });
  delete process.env.MNM_UPDATE;
  console.log = (...x) => said.push(x.join(" "));
  try { await f(said); } finally {
    console.log = log;
    for (const k of ["MNM_HOME", "T3CODE_HOME", "MNM_UPDATE"]) if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k];
    process.exitCode = undefined;
  }
}
const chosen = (dist) => {
  fs.mkdirSync(path.join(process.env.T3CODE_HOME, "userdata"), { recursive: true });
  fs.writeFileSync(path.join(process.env.T3CODE_HOME, "userdata/desktop-settings.json"), JSON.stringify({ customFrontend: { directory: dist } }));
};
const switchOn = () => fs.writeFileSync(path.join(process.env.T3CODE_HOME, "userdata/settings.json"), '{"workflowsEnabled":true}');

test("setup refuses a missing, old or unsafe T3 Code version", () => {
  assert.equal(checkVersion("0.1.16\n"), "0.1.16");
  assert.equal(checkVersion("v0.2.0-nightly.3"), "0.2.0-nightly.3");
  for (const bad of [null, "", "0.1.15", "0.0.99", '0.1.16" && calc "']) assert.throws(() => checkVersion(bad));
});

test("setup only overwrites the panel's own files in a checkout", () => {
  assert.deepEqual(foreignChanges(" M apps/web/src/components/AppSidebarLayout.tsx\n?? apps/web/src/mnm/ui.tsx\n"), []);
  assert.deepEqual(foreignChanges(" M README.md\n"), ["README.md"]);
});

test("setup teaches the agents that are installed, with a command that works here, and no others", () => {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-user-"));
  fs.mkdirSync(path.join(user, ".claude"));
  assert.deepEqual(teach(user, "C:\\x y\\app"), [".claude"]);
  const text = fs.readFileSync(path.join(user, ".claude/skills/mnm-swarm/SKILL.md"), "utf8");
  assert.match(text, /^---\nname: mnm-swarm\n/); assert.match(text, /cli\.mjs" *`/); assert.doesNotMatch(text, /\{\{/);
  assert.ok(Buffer.byteLength(text) < 5500, "the skill stays short; detail is in BUILD.md next to it");
  assert.match(text, /IN PLAIN WORDS[^]*FALSE[^]*parallel workers[^]*next check/);
  assert.match(text, /MNM tell <id>[^]*cannot reopen[^]*authorized[^]*MNM ask[^]*--notes/);
  assert.match(text, /one-off review[^]*permission/i);
  assert.match(text, /\[BUILD\.md\]\(BUILD\.md\)/);
  const build = fs.readFileSync(path.join(user, ".claude/skills/mnm-swarm/BUILD.md"), "utf8");
  assert.match(build, /--straight/); assert.match(build, /mnm\/<id>\/main/); assert.doesNotMatch(build, /\{\{/);
  assert.deepEqual(fs.readdirSync(user), [".claude"]);
  fs.rmSync(user, { recursive: true });
});

test("the quick panel is T3 Code's own frontend with the panel added, and the app itself isn't touched", () => inHomes(() => {
  const app = installed(), before = fs.readFileSync(path.join(app, "server.asar"));
  assert.deepEqual(findT3([folder({}), app]), { resources: app, version: "0.1.16" });
  assert.equal(quick(app, PAGE, aside()), true);
  const read = (f) => fs.readFileSync(path.join(aside(), f), "utf8");
  assert.equal(read("assets/app.js"), "t3()");
  assert.equal(read("assets/mnm-panel.js"), "panel('$&')");
  assert.match(read("index.html"), /mnm-panel\.css.*\n.*mnm-panel\.js.*\n *<\/head>/);
  assert.deepEqual(fs.readFileSync(path.join(app, "server.asar")), before);
  assert.equal(quick(folder({}), PAGE, aside()), false, "no T3 Code files to copy");
}));

/** setup() on a pretend computer. `did` keeps what it ran, in order. `full` is what the full build makes. */
function computer(app = installed(), over = {}) {
  const did = [], write = (into, text) => { fs.mkdirSync(into, { recursive: true }); fs.writeFileSync(path.join(into, "index.html"), text); };
  const io = {
    find: () => findT3([io.app]), quick: (...a) => { did.push("quick"); return quick(...a); }, later: () => did.push("later"), tools: async () => { did.push("tools"); },
    exec: () => "", build: ({ into }) => { did.push("build"); write(into, "full"); }, install: () => did.push("workflow"), start: () => did.push("ui"), inTheWay: async () => false, pause: 1, ...over, app,
  };
  return { did, io, go: (...args) => setup(args, io), index: () => fs.readFileSync(path.join(distOf(panelNow().t3code), "index.html"), "utf8") };
}
const NEW = "b".repeat(40);
const update = async (c) => { process.env.MNM_UPDATE = NEW; try { await c.go(); } finally { delete process.env.MNM_UPDATE; } };
const age = () => fs.writeFileSync(path.join(process.env.MNM_HOME, "t3-panel.json"), JSON.stringify({ ...panelNow(), print: "older" }));

test("setup is done at once, builds the full panel afterwards, and skips what is there", () => inHomes(async (said) => {
  const c = computer();
  await c.go();
  assert.deepEqual(c.did.splice(0), ["quick", "workflow", "ui", "later"]);
  assert.notEqual(os.homedir(), os.userInfo().homedir, "tests stay out of the real home");
  assert.equal(panelNow().full, false); assert.match(c.index(), /mnm-panel/); assert.match(said.join("\n"), /background/);
  assert.ok(said.some((l) => l.includes(`Custom frontend: ${distOf(panelNow().t3code)}`)), "setup prints the exact custom frontend build folder");
  const doc = (await look({ t3: c.io.find(), git: true, alive: true })).find((x) => x.what.includes("The panel"));
  assert.ok(doc?.what.includes(distOf(panelNow().t3code)), "doctor prints the exact custom frontend build folder");
  for (const f of ["swarm/app/doctor.mjs", "swarm/app/update.mjs", "swarm/panel/t3/build.mjs", "installed.json"]) assert.ok(fs.existsSync(path.join(process.env.MNM_HOME, "app", f)), f);
  chosen(fs.realpathSync(distOf(panelNow().t3code)));
  await finish(c.io);
  assert.deepEqual(c.did.splice(0), ["tools", "build"]);
  assert.deepEqual([panelNow().full, news()], [true, "MnM was updated. The new panel comes in by itself as soon as you pause, without a restart."], "T3 Code uses it now, and the user may be typing");
  assert.equal(showPanel(), true); assert.equal(c.index(), "full");
  await c.go("--wait");
  assert.deepEqual(c.did.splice(0), ["workflow", "ui", "tools"], "nothing is made again");
}));

test("a full panel that can't be built leaves the quick one working, and isn't tried for ever", () => inHomes(async () => {
  const c = computer(installed(), { build() { throw new Error("blocked\nby Windows"); } });
  await c.go();
  for (let i = 1; i <= 2; i++) { await assert.rejects(finish(c.io), /blocked/); assert.equal(panelNow().tries, i); }
  assert.match(c.index(), /mnm-panel/);
  assert.equal(catchUp(c.io), false);
  const panel = (await look({ t3: c.io.find(), git: true, alive: true })).find((x) => x.what.includes("couldn't be built"));
  assert.equal(panel.ok, null); assert.match(panel.what, /blocked by Windows/);
  await c.go();
  assert.equal(panelNow().tries, undefined, "asked by hand, it gets another chance");
}));

test("an update with the quick panel: no build, kept aside, the pinned commit; a failure leaves everything", () => inHomes(async () => {
  const c = computer();
  await c.go();
  age(); fs.writeFileSync(path.join(distOf(panelNow().t3code), "index.html"), "before");
  chosen(fs.realpathSync(distOf(panelNow().t3code))); // T3 Code uses it, so it would reload
  c.did.length = 0;
  const before = [panelNow(), commit()], start = c.io.start;
  c.io.start = () => { if (!c.did.includes("failed")) { c.did.push("failed"); throw new Error("doesn't start"); } };
  await assert.rejects(update(c), /doesn't start/);
  assert.deepEqual([[panelNow(), commit()], c.index(), news()], [before, "before", null]);
  c.did.length = 0; c.io.start = start;
  await update(c);
  assert.deepEqual(c.did, ["quick", "tools", "workflow", "ui"]);
  assert.deepEqual([commit(), c.index()], [{ commit: NEW, clean: true, repo: HERE }, "before"]);
  assert.match(news(), /comes in by itself/);
  assert.equal(showPanel(), true); assert.match(c.index(), /mnm-panel/);
  // The full panel that follows wasn't announced to anybody, so it waits too.
  chosen(fs.realpathSync(distOf(panelNow().t3code)));
  await finish(c.io);
  assert.match(c.index(), /mnm-panel/); assert.match(news(), /comes in by itself/);
  assert.equal(showPanel(), true); assert.equal(c.index(), "full");
}));

test("an update goes in without its panel when that can't be built: the one that is there stays, or a quick one when it doesn't fit T3 Code", () => inHomes(async (said) => {
  const c = computer();
  await c.go(); await finish(c.io); showPanel();
  age(); c.did.length = 0;
  c.io.build = () => { c.did.push("build"); throw new Error("blocked\nby Windows"); };
  await update(c);
  assert.deepEqual(c.did, ["build", "tools", "workflow", "ui"]);
  assert.deepEqual([commit().commit, c.index(), panelNow().full, panelNow().print, panelNow().tries], [NEW, "full", true, "older", 1]);
  assert.match(said.join("\n"), /the one you have stays\. Everything else is updated/);
  const panel = (await look({ t3: c.io.find(), git: true, alive: true })).find((x) => x.what.includes("couldn't be built"));
  assert.equal(panel.ok, null); assert.match(panel.what, /older one.*blocked by Windows/);
  // T3 Code was updated meanwhile, so the full one doesn't fit any more. Without any panel that does, the update stops.
  c.io.app = installed("0.1.17");
  const quickly = c.io.quick;
  c.io.quick = () => false;
  await assert.rejects(update(c), /blocked/);
  c.io.quick = quickly;
  await update(c); showPanel();
  assert.match(c.index(), /mnm-panel/);
  assert.deepEqual([panelNow().version, panelNow().full, panelNow().tries], ["0.1.17", false, 1]);
  assert.match(said.join("\n"), /you get the quick one\. Everything else is updated/);
}));

test("while a job runs its tests an update puts in all but the workflow at once, and the workflow follows when they end", () => inHomes(async () => {
  let testing = true;
  const c = computer(undefined, { inTheWay: async () => testing });
  await c.go();
  assert.deepEqual([c.did.splice(0, 2), owed()], [["quick", "workflow"], null], "by hand it doesn't wait");
  c.did.length = 0;
  await update(c);
  assert.deepEqual([c.did, process.exitCode, commit(), owed()?.commit], [["tools", "ui"], undefined, { commit: NEW, clean: true, repo: HERE }, NEW], "app and server now, the workflow is owed");
  assert.ok(fs.existsSync(path.join(process.env.MNM_HOME, "app/swarm/app/update.mjs")));
  const put = async () => c.did.push("workflow"), idle = async (args) => (args[1] === "list" ? "[]" : "{}"), testsRun = async (args) => (args[1] === "list"
    ? JSON.stringify(args.includes("running") ? [{ workflow: "mnm-swarm", runId: "r", version: 6 }] : []) : JSON.stringify({ steps: [{ kind: "step", status: "running" }] }));
  c.did.length = 0;
  assert.equal(await land({ t3: testsRun, put }), false);
  assert.deepEqual([c.did, owed()?.commit], [[], NEW], "still owed while the tests run");
  testing = false;
  assert.equal(await land({ t3: idle, put }), true);
  assert.deepEqual([c.did, owed()], [["workflow"], null]);
  assert.equal(await land({ t3: idle, put }), false, "nothing owed any more");
  // The old app comes back after a failure, and nothing is owed for it.
  testing = true; c.did.length = 0;
  const start = c.io.start;
  c.io.start = () => { throw new Error("doesn't start"); };
  await assert.rejects(update(c), /doesn't start/);
  c.io.start = start;
  assert.equal(owed(), null);
  testing = false; c.did.length = 0;
  await update(c);
  assert.deepEqual([c.did, owed()], [["tools", "workflow", "ui"], null], "nothing in the way: all of it at once");
}));

test("an update waits while the full panel is being built", () => inHomes(async () => {
  const c = computer();
  await c.go();
  c.did.length = 0;
  fs.writeFileSync(path.join(process.env.MNM_HOME, "t3-build.lock"), JSON.stringify({ pid: process.pid, at: Date.now() }));
  await update(c);
  assert.deepEqual([c.did, process.exitCode], [[], 75]);
}));

test("a checkout of T3 Code that is there already is used, unless it holds somebody's own work", () => inHomes(async () => {
  const t3code = folder({ ".git/x": "", "README.md": "", "apps/web/dist/index.html": "full" });
  fs.writeFileSync(path.join(process.env.MNM_HOME, "t3-panel.json"), JSON.stringify({ version: "0.1.16", print: "older", t3code }));
  const c = computer();
  await c.go("--t3code", t3code);
  assert.deepEqual(c.did.splice(0), ["workflow", "ui", "later"], "the full panel of an earlier MnM stays until the next is built");
  assert.equal(c.index(), "full");
  c.io.exec = () => " M README.md\n";
  await assert.rejects(c.go(), /has other changes/);
  await assert.rejects(c.go("--t3code", folder({ "letter.txt": "" })), /not a T3 Code checkout/);
  assert.deepEqual(c.did, []);
}));

test("a newer T3 Code gets a quick panel at once, then the full one", () => inHomes(async () => {
  const c = computer();
  await c.go("--wait");
  assert.equal(panelNow().full, true);
  c.io.app = installed("0.1.17");
  let first;
  await finish({ ...c.io, tools: async () => { first = [panelNow().version, panelNow().full, c.index().includes("mnm-panel")]; } });
  assert.deepEqual(first, ["0.1.17", false, true]);
  assert.deepEqual([panelNow().version, panelNow().full], ["0.1.17", true]);
}));

test("the server keeps looking whether T3 Code was updated, also when a look fails", async () => {
  let looks = 0;
  const timer = followT3({ every: 5, go: () => { looks++; throw new Error("T3 Code is being replaced"); } });
  for (let i = 0; i < 200 && looks < 3; i++) await new Promise((r) => setTimeout(r, 10));
  clearInterval(timer);
  assert.ok(looks >= 3);
});

test("doctor says in its first line whether MnM is ready and which commit it is", () => {
  assert.equal(verdict([{ ok: true }, { ok: null }], { commit: NEW, clean: true }), `MNM SWARM READY (commit ${NEW})`);
  assert.match(verdict([{ ok: false }], null), /^MNM SWARM NOT READY: 1 to fix .*isn't known/);
});

test("the user's steps are read from T3 Code, never written, and go away by themselves", () => inHomes(async (said) => {
  const dist = distOf(path.join(process.env.MNM_HOME, "t3code"));
  fs.mkdirSync(dist, { recursive: true });
  assert.deepEqual(stepsLeft().map((s) => s.name), ["panel"], "one thing to click; the panel asks the rest");
  assert.equal(await steps(), false);
  const waiting = steps({ wait: true, pause: 5, patience: 2000 });
  setTimeout(() => chosen(fs.realpathSync(dist)), 20);
  assert.equal(await waiting, true);
  assert.ok(trusted(dist));
  assert.match(said.join("\n"), /Use Custom Frontend….*Trust and Use/s); assert.match(said.at(-1), /^Done.*asks you the rest/);
  assert.ok(said.join("\n").includes(dist), "steps prints the exact dist folder path");
  assert.deepEqual(stepsLeft().map((s) => s.name), ["workflows"]);
  switchOn();
  assert.deepEqual(stepsLeft(), []);
  assert.equal(shortPath(path.join(os.homedir(), ".mnm/x")), "~/.mnm/x");
  assert.equal(shortPath(path.resolve("/elsewhere/x")), path.resolve("/elsewhere/x"));
}));

test("showPanel writes index.html with a fresh mtime and removes stale assets before writing it", () => inHomes(async () => {
  const c = computer();
  await c.go();
  const dist = distOf(panelNow().t3code), dest = path.join(dist, "index.html"), stale = path.join(dist, "assets/old.js");
  fs.mkdirSync(path.dirname(stale), { recursive: true });
  fs.writeFileSync(stale, "old");
  fs.mkdirSync(aside(), { recursive: true });
  const staged = path.join(aside(), "index.html");
  fs.writeFileSync(staged, "new-index");
  const past = new Date(Date.now() - 60000);
  fs.utimesSync(staged, past, past);
  const before = Date.now() - 2000;
  assert.equal(showPanel(), true);
  assert.equal(fs.readFileSync(dest, "utf8"), "new-index");
  assert.equal(fs.existsSync(stale), false);
  assert.ok(fs.statSync(dest).mtimeMs >= before, "index.html gets a fresh mtime so T3 Code's watcher always reloads");
}));

test("dock CSS hides inactive layers and clears the Windows titlebar even when env(titlebar-area-height) is 0px", () => {
  const css = fs.readFileSync(path.resolve(import.meta.dirname, "../panel/src/mnm.css"), "utf8");
  assert.match(css, /\.m-dock-rail\s*\{[^}]*z-index:\s*1;[^}]*max\(var\(--workspace-topbar-height,\s*40px\),\s*env\(titlebar-area-height,\s*0px\)\)/);
  assert.match(css, /\.m-dock\[data-open\]\s+\.m-dock-rail\s*\{[^}]*visibility:\s*hidden;[^}]*pointer-events:\s*none;/);
  assert.match(css, /\.m-dock-body\s*\{[^}]*visibility:\s*hidden;[^}]*pointer-events:\s*none;/);
  assert.match(css, /\.m-dock\[data-open\]\s+\.m-dock-body\s*\{[^}]*visibility:\s*visible;[^}]*pointer-events:\s*auto;/);
});

test("one command sets up what fits, asks only a person, and says what is missing", () => inHomes(async (said) => {
  const run = async (io, m = {}) => {
    const did = [];
    said.length = 0;
    const ok = await everything({ cli: "mnm", clean: () => (did.push("clean"), "Took away the old research skill"), ...m },
    { person: false, has: () => true, t3: async () => "0.1.16", node: "v22.1.0", team: (args) => did.push(args.join(" ")), get: () => null, ask: () => assert.fail("asked an agent"), ...io });
    return { ok: !!ok, did, text: said.join("\n") };
  };
  const all = await run({});
  assert.deepEqual([all.ok, all.did], [true, ["clean", "setup --no-steps", "steps"]]);
  assert.match(all.text, /Took away the old research skill/, "what the old skill left goes, in one line"); assert.doesNotMatch(all.text, /Still missing/);
  const nothingLeft = await run({}, { clean: () => null });
  assert.doesNotMatch(nothingLeft.text, /research/i, "and nothing is said when nothing was there");
  const broken = await run({}, { clean: () => { throw new Error("locked"); } });
  assert.deepEqual([broken.ok, broken.did], [true, ["setup --no-steps", "steps"]], "a leftover that can't go doesn't stop the setup");
  assert.match(broken.text, /locked.*mnm uninstall/);
  const bare = await run({ t3: async () => null });
  assert.deepEqual([bare.ok, bare.did], [false, ["clean"]]); assert.match(bare.text, /T3 Code, for .*https:\/\/t3\.codes/);
  const old = await run({ node: "v18.0.0", t3: () => assert.fail("needs Node 22") });
  assert.deepEqual([old.ok, old.did], [false, ["clean"]]); assert.match(old.text, /Node 22.*\n?/);

  const answers = ["y"], cmds = [];
  let here = false;
  const person = await run({ person: true, get: (n) => `get ${n.name}`, ask: async () => answers.shift(), run: (c) => { cmds.push(c); here = true; }, t3: async () => (here ? "0.1.16" : null) });
  assert.deepEqual(cmds, ["get T3 Code"]);
  assert.deepEqual(person.did, ["clean", "setup --no-steps", "steps --wait"]);
  const no = await run({ person: true, get: () => "install it", ask: async () => "", run: () => assert.fail("installed without a yes"), t3: async () => null });
  assert.deepEqual(no.did, ["clean"], "Enter installs nothing");
}));

test("what a missing program costs and the one way to get it", () => {
  assert.equal(command(NEEDS.git, { win: true, has: () => true }), "winget install -e --id Git.Git");
  assert.equal(command(NEEDS.t3, { win: false, mac: true, has: () => true }), "brew install --cask t3-code");
  assert.equal(command(NEEDS.git, { win: true, has: () => false }), null);
  assert.deepEqual(["v22.0.0", "v21.9.1", "Python 3.10.2", null].map((v) => atLeast(v, 22, 0)), [true, false, false, false]);
});

test("removing MnM also stops its server and takes the installed copy and the skill, but no runs or other skills", async () => {
  const home = folder({ "app/swarm/app/update.mjs": "", "runs/a.jsonl": "" }), user = folder({ ".claude/skills/mnm-swarm/SKILL.md": "", ".claude/skills/mine/SKILL.md": "", ".claude/settings.json": { hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] } } });
  hookUp(user, path.join(home, "app/swarm/mnm/contact/mention.mjs"));
  const flows = folder({ "mnm-swarm.ts": "", "mnm/config.mjs": "", "mnm-swarm-v6.ts": "", "mnm-0123456789ab/config.mjs": "", "mnm-mine/a.mjs": "", "mine.ts": "" }), old = process.env.MNM_HOME;
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address();
  process.env.MNM_HOME = home;
  try {
    const { set } = await import("../mnm/improve/improve.mjs");
    set("old", { state: "fixing", fix: { id: "workflow-a", run: "a" } });
    set("done", { state: "sent", fix: { id: "workflow-b", run: "b" } });
    const calls = [];
    await remove(flows, { user, port, t3: async (args) => calls.push(args.slice(0, 3)) });
    assert.deepEqual(calls, [["workflow", "cancel", "workflow-a"]]);
    assert.equal(await healthy(port), false);
    assert.ok(startupPath().startsWith(process.env.MNM_STARTUP_DIR) && !startupPath().startsWith(process.env.APPDATA ?? os.homedir() + path.sep + ".config"), "never the real autostart");
    assert.deepEqual(fs.readdirSync(flows), ["mine.ts", "mnm-mine"]);
    assert.deepEqual(fs.readdirSync(path.join(user, ".claude/skills")), ["mine"]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(user, ".claude/settings.json"), "utf8")).hooks, { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] });
    assert.equal(fs.existsSync(path.join(user, ".claude/commands/mnm.md")), false);
    assert.deepEqual(fs.readdirSync(home).sort(), ["improve.jsonl", "runs"]);
  } finally { if (old === undefined) delete process.env.MNM_HOME; else process.env.MNM_HOME = old; server.close(); }
});
