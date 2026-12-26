// Updating itself: when it does and doesn't, and that a failure leaves the old version working. No network, no real setup.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { folder, withHome } from "./helpers.mjs";

process.env.MNM_HOME = folder({ "t3-panel.json": "{}" });
process.env.T3CODE_HOME = folder({ "userdata/desktop-last-started-version": "0.1.16" });
process.env.HOME = process.env.USERPROFILE = folder({}); // setup teaches the agents it finds here: none
const U = await import("../app/update.mjs"), { setup } = await import("../app/setup.mjs");

const OLD = "a".repeat(40), NEW = "b".repeat(40), PRIVATE = "8bitgfx/MNM-Singularity";
const passed = { status: "completed", conclusion: "success" };
const github = ({ status = "ahead", checks = [passed, passed], sha = NEW } = {}) => async (what) => {
  if (what.startsWith("git/ref")) return { object: { sha } };
  if (what.startsWith("compare/")) { if (status === 404) throw Object.assign(new Error("gone"), { status: 404 }); return { status }; }
  if (what.startsWith("actions/")) return { workflow_runs: [] };
  return { check_runs: checks };
};
const ask = (over = {}, hub) => U.check({ get: github(hub), have: { commit: OLD, clean: true }, failed: null, ...over }).then((r) => r.sha);
const read = (...p) => fs.readFileSync(path.join(...p), "utf8");
const here = (...p) => path.join(process.env.MNM_HOME, ...p);
const quiet = async (f) => { const { log, error } = console; console.log = console.error = () => {}; try { return await f(); } finally { Object.assign(console, { log, error }); } };

test("takes a newer commit of main whose checks passed, and nothing else", async () => {
  assert.equal(await ask(), NEW);
  assert.equal(await ask({}, { checks: [passed, { status: "completed", conclusion: "skipped" }] }), NEW);
  assert.equal(await ask({}, { sha: OLD }), null, "already there");
  assert.equal(await ask({}, { checks: [passed, { status: "in_progress", conclusion: null }] }), null, "still running");
  assert.equal(await ask({}, { checks: [{ ...passed, name: "plan" }, { ...passed, name: "quick" }] }), null, "the tests haven't begun yet");
  assert.equal(await ask({}, { checks: [{ ...passed, name: "plan" }, { ...passed, name: "passed" }] }), NEW);
  assert.equal(await ask({}, { checks: [passed, { status: "completed", conclusion: "failure" }] }), null, "failed");
  assert.equal(await ask({}, { checks: [] }), null, "no checks");
  for (const status of ["behind", "diverged", "identical", 404]) assert.equal(await ask({}, { status }), null, `never backwards: ${status}`);
  assert.equal(await ask({ have: { commit: OLD, clean: false } }), null, "a developer's own changes");
  assert.equal(await ask({ have: null }), null, "nobody knows what is installed");
  await assert.rejects(U.check({ get: async () => { throw new Error("offline"); }, have: { commit: OLD, clean: true } }));
});

test("the owner's mark from a test run at home decides, and nobody else's counts", async () => {
  const mark = (state, login = "8bitgfx", context = "mnm/local-ci") => ({ state, context, creator: { login } }), broke = { status: "completed", conclusion: "failure" };
  const take = async (marks, checks = []) => ask({ have: { commit: OLD, clean: true, repo: PRIVATE }, get: async (what) => (/\/statuses\b/.test(what) ? marks : github({ checks })(what)) });
  assert.equal(await take([mark("success")]), NEW);
  assert.equal(await take([mark("success")], [broke]), NEW, "GitHub's own jobs never started");
  assert.equal(await take([mark("failure"), mark("success")], [passed]), null, "the newest mark counts");
  assert.equal(await take([mark("success", "somebody")]), null);
  assert.equal(await take([mark("success", "8bitgfx", "other")]), null);
  assert.equal(await take([]), null);
});

test("a version that passed is taken while a later one is still being checked, or didn't pass", async () => {
  const MID = "c".repeat(40), LOW = "d".repeat(40), all = [LOW, MID, NEW].map((sha) => ({ sha }));
  const hub = (how) => async (what) => (what.startsWith("git/ref") ? { object: { sha: NEW } } : what.startsWith("compare/") ? { status: "ahead", commits: all }
    : what.startsWith("actions/") ? { workflow_runs: Object.keys(how).filter((k) => how[k] === passed).map((head_sha) => ({ head_sha })) }
    : { check_runs: [how[what.split("/")[1]] ?? { status: "in_progress" }] });
  const take = async (how, over) => (await U.check({ get: hub(how), have: { commit: OLD, clean: true }, failed: null, ...over })).sha;
  const broke = { status: "completed", conclusion: "failure" };
  assert.equal(await take({ [MID]: passed, [LOW]: passed }), MID);
  assert.equal(await take({ [NEW]: broke, [LOW]: passed }), LOW);
  assert.equal(await take({ [NEW]: passed, [MID]: passed }), NEW);
  assert.equal(await take({}), null);
  assert.equal(await take({ [MID]: passed }, { failed: { sha: MID, tries: 3 } }), null);
});

test("an install only ever looks at the repo it came from, and one it may not open leaves it alone", async () => {
  const real = globalThis.fetch, key = process.env.GH_TOKEN, seen = [];
  process.env.GH_TOKEN = "abc";
  let status = 200;
  globalThis.fetch = async (url) => { seen.push(url); return status === 200 ? Response.json(await github()(url.split(/repos\/[^/]+\/[^/]+\//)[1])) : new Response("{}", { status }); };
  const look = (repo) => U.check({ have: { commit: OLD, clean: true, ...(repo && { repo }) }, failed: null });
  try {
    assert.equal((await look(PRIVATE)).sha, NEW);
    assert.ok(seen.length && seen.every((u) => u.startsWith(`https://api.github.com/repos/${PRIVATE}/`)), seen.join());
    seen.length = 0; status = 404;
    const no = await look(PRIVATE);
    assert.equal(no.sha, null); assert.match(no.why, /can't open that repo, so it is left alone.*gh auth login/);
    assert.ok(seen.every((u) => u.includes(PRIVATE)), "never the public one instead");
    seen.length = 0; status = 200;
    assert.equal((await look()).sha, NEW, "from before this was written down");
    assert.ok(seen.every((u) => u.includes("/8bitgfx/mnm/")));
  } finally { globalThis.fetch = real; if (key === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = key; }
});

test("stops trying a commit that failed three times, until there is another one or the user asks", async () => {
  assert.equal(await ask({ failed: { sha: NEW, tries: 2 } }), NEW);
  assert.equal(await ask({ failed: { sha: NEW, tries: 3 } }), null);
  assert.equal(await ask({ failed: { sha: OLD, tries: 3 } }), NEW);
  assert.equal(await ask({ failed: { sha: NEW, tries: 3 }, again: true }), NEW);
});

test("a run that is going on is in the way; one that ended or died is not", async () => {
  const start = '{"type":"start","runId":"t3"}\n', says = (status) => async () => JSON.stringify({ run: { status } });
  await withHome({ "runs/a.jsonl": `${start}{"type":"end"}\n` }, async () => assert.equal(await U.running(says("running")), false));
  await withHome({ "runs/a.jsonl": start }, async () => {
    for (const s of ["running", "waiting", "paused"]) assert.equal(await U.running(says(s)), true, s);
    assert.equal(await U.running(says("cancelled")), false);
    const silent = async () => { throw new Error("T3 Code is closed"); };
    assert.equal(await U.running(silent), true, "can't tell");
    const old = Date.now() / 1000 - 8 * 86400;
    fs.utimesSync(here("runs/a.jsonl"), old, old);
    assert.equal(await U.running(silent), false);
    // Waiting for a weekly limit, it writes nothing for days and still goes on.
    fs.appendFileSync(here("runs/a.jsonl"), `{"type":"wait","state":"waiting","until":"${new Date(Date.now() + 86400000).toISOString()}"}\n`);
    fs.utimesSync(here("runs/a.jsonl"), old, old);
    assert.equal(await U.running(says("waiting")), true);
    // MnM gave up on it, so it must not hold up updates. When the user sets it going again, it counts again.
    fs.appendFileSync(here("runs/a.jsonl"), '{"type":"wait","state":"gave up"}\n');
    assert.equal(await U.running(says("paused")), false);
    assert.equal(await U.running(says("running")), true);
    fs.appendFileSync(here("runs/a.jsonl"), '{"type":"resumed"}\n');
    assert.equal(await U.running(says("paused")), true);
  });
});

test("one update at a time, and a crashed one doesn't block the next", () => withHome({}, () => {
  assert.equal(U.lock(), true);
  assert.equal(U.lock(), false);
  const dead = Number(execFileSync(process.execPath, ["-p", "process.pid"], { encoding: "utf8" }));
  fs.writeFileSync(here("update.lock"), JSON.stringify({ pid: dead, at: Date.now() }));
  assert.equal(U.lock(), true);
}));

test("installs exactly the commit that was checked, not the newest, and counts what fails", async () => {
  const from = folder({ "v.txt": "one" }), git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: from, encoding: "utf8" }).trim();
  git("init", "--quiet"); git("config", "uploadpack.allowAnySHA1InWant", "true"); git("add", "."); git("commit", "--quiet", "-m", "one");
  const sha = git("rev-parse", "HEAD");
  fs.writeFileSync(path.join(from, "v.txt"), "two"); git("commit", "--quiet", "-am", "two");
  await withHome({}, () => quiet(async () => {
    let got;
    assert.equal(await U.install(sha, { from, setup: async (src) => { got = [read(src, "v.txt"), U.locked()]; return 0; } }), 0);
    assert.deepEqual(got, ["one", true]);
    assert.deepEqual(fs.readdirSync(here()), [], "leaves nothing behind");
    assert.equal(await U.install(sha, { from, setup: async () => U.BUSY }), U.BUSY);
    assert.equal(fs.existsSync(here("update.json")), false, "a run in the way is not a failure");
    for (let i = 0; i < 2; i++) await U.install(sha, { from, setup: async () => 1 });
    assert.equal(U.news(), null);
    await U.install(sha, { from: path.join(from, "nowhere"), setup: async () => 0 });
    assert.equal(JSON.parse(read(here("update.json"))).tries, 3);
    assert.match(U.news(), /didn't install.*swarm setup$/);
    assert.equal(U.locked(), false);
  }));
});

test("the old version comes back, workflow and server too, when the new one doesn't start", async () => {
  const home = folder({ "app/swarm/cli.mjs": "old" }), app = path.join(home, "app"), ran = [];
  const fill = (to) => { fs.mkdirSync(path.join(to, "swarm"), { recursive: true }); fs.writeFileSync(path.join(to, "swarm/cli.mjs"), "new"); };
  const run = (at, ...args) => { const v = read(at, "swarm/cli.mjs"); ran.push(`${v} ${args[0]}`); if (v === "new") throw new Error("no"); };
  await assert.rejects(U.swap(app, { fill, workflow: () => ran.push("workflow"), run }), /no/);
  assert.equal(read(app, "swarm/cli.mjs"), "old");
  assert.deepEqual(ran, ["workflow", "new ui", "old install", "old ui"]);
  assert.deepEqual(fs.readdirSync(home), ["app"]);
  // The workflow knows how to take itself back, so the old command line needn't put its own over it.
  ran.length = 0;
  await assert.rejects(U.swap(app, { fill, workflow: async () => () => ran.push("taken back"), run }), /no/);
  assert.deepEqual(ran, ["new ui", "taken back", "old ui"]);
  // Cut off between the two moves: only the old one is left, under its other name.
  fs.renameSync(app, `${app}-old`);
  await U.swap(app, { fill, workflow() {}, run() {} });
  assert.equal(read(app, "swarm/cli.mjs"), "new");
  assert.deepEqual(fs.readdirSync(home), ["app"]);
});

test("knows the commit from a checkout, and from what npm wrote down", async () => {
  const npm = (url) => path.join(folder({ ".package-lock.json": { packages: { "node_modules/mnm-ml": { resolved: url } } }, "mnm-ml/package.json": "{}" }), "mnm-ml");
  assert.deepEqual(await U.sourceOf(npm(`git+ssh://git@github.com/8bitgfx/mnm.git#${NEW}`)), { commit: NEW, clean: true, repo: "8bitgfx/mnm" });
  assert.deepEqual(await U.sourceOf(npm(`git+ssh://git@github.com/8bitgfx/MNM-Singularity.git#${NEW}`)), { commit: NEW, clean: true, repo: PRIVATE });
  assert.equal((await U.sourceOf(npm(`git+ssh://git@github.com/someone/else.git#${NEW}`))).commit, null);
  const repo = folder({ a: "1" }), git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo });
  git("init", "--quiet"); git("add", "."); git("commit", "--quiet", "-m", "x");
  const { commit, clean } = await U.sourceOf(repo);
  assert.match(commit, /^[0-9a-f]{40}$/); assert.equal(clean, true);
  const cameFrom = async () => (await U.sourceOf(repo)).repo;
  assert.equal(await cameFrom(), "8bitgfx/mnm", "no remote");
  for (const [url, is] of [["https://github.com/8bitgfx/mnm-singularity", PRIVATE], ["git@github.com:8bitgfx/MNM-Singularity.git", PRIVATE], ["https://github.com/someone/mnm.git", "8bitgfx/mnm"]]) {
    git("config", "remote.origin.url", url); assert.equal(await cameFrom(), is, url);
  }
  fs.writeFileSync(path.join(repo, "b"), "2");
  assert.equal((await U.sourceOf(repo)).clean, false);
});

test("setup: an update keeps the new panel aside, without a panel that fits a failed build changes nothing", () => quiet(async () => {
  const t3code = folder({ ".git/x": "", "package.json": "{}", "apps/web/dist/index.html": "old", "apps/web/dist/assets/old.js": "" }), dist = path.join(t3code, "apps/web/dist");
  fs.mkdirSync(here("app/swarm"), { recursive: true }); fs.writeFileSync(here("app/swarm/cli.mjs"), "old");
  fs.writeFileSync(here("app/installed.json"), JSON.stringify({ commit: OLD, clean: true, repo: PRIVATE }));
  fs.writeFileSync(here("t3-panel.json"), JSON.stringify({ version: "0.1.1", print: "old", t3code }));
  const did = [];
  let broken = true;
  const how = {
    find: () => ({ version: "0.1.16", resources: null }), // another one than the panel is for, and it can't be copied
    install: () => did.push("workflow"), start: (_, what) => did.push(what), tools: async () => ({ tools: [], missing: [] }),
    exec(cmd) {
      if (!cmd.includes("t3/build.mjs") && !cmd.includes("t3\\build.mjs")) return "";
      if (broken) throw new Error("build failed");
      fs.mkdirSync(here("t3-built/assets"), { recursive: true });
      fs.writeFileSync(here("t3-built/index.html"), "new"); fs.writeFileSync(here("t3-built/assets/new.js"), "");
      return "";
    },
  };
  fs.writeFileSync(path.join(process.env.T3CODE_HOME, "userdata/desktop-settings.json"), JSON.stringify({ customFrontend: { directory: dist } })); // T3 Code uses it
  process.env.MNM_UPDATE = NEW;
  try {
    await assert.rejects(setup([], how), /build failed/);
    assert.deepEqual([did, read(here("app/swarm/cli.mjs")), U.news()], [[], "old", null]);
    broken = false;
    await setup([], how);
  } finally { delete process.env.MNM_UPDATE; }
  assert.deepEqual(did, ["workflow", "ui"]);
  assert.deepEqual(U.installed(), { commit: NEW, clean: true, repo: PRIVATE }, "an update stays with the repo");
  assert.ok(fs.existsSync(here("app/swarm/app/update.mjs")));
  assert.equal(read(dist, "index.html"), "old", "T3 Code would reload while somebody types");
  assert.equal(U.news(), "MnM was updated. The new panel comes in by itself as soon as you pause, without a restart.");
  assert.match(U.news({ old: true }), /Restart T3 Code/, "a panel from before autoshow.ts offers its button only then");
  assert.equal(U.showPanel(), true);
  assert.equal(read(dist, "index.html"), "new");
  assert.deepEqual(fs.readdirSync(path.join(dist, "assets")), ["new.js"]);
  assert.equal(U.news(), null);
}));

test("an update that fails says so to whoever ran the command, also when Node is too old", () => {
  const home = folder({ "app/installed.json": { commit: OLD, clean: true } });
  const run = (first) => spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../../bin/mnm.mjs"), "update", "--check"], {
    encoding: "utf8", env: { ...process.env, MNM_HOME: home, NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(first)}` },
  });
  const offline = run("globalThis.fetch=async()=>{throw new Error('offline')}"), old = run("Object.defineProperty(process,'version',{value:'v18.0.0'})");
  assert.match(offline.stderr, /can't be reached/); assert.equal(offline.status, 1);
  assert.match(old.stderr, /needs Node 22/); assert.equal(old.status, 1);
});

test("the panel's line about the version: unknown, installed, up to date, newer", async () => {
  await withHome({}, () => { const s = U.state(); assert.equal(s.commit, null); assert.match(s.fix, /swarm setup/); });
  await withHome({ "app/installed.json": { commit: OLD, clean: true } }, async () => {
    const now = () => { const { commit, current, newer } = U.state(); return { commit, current, newer }; };
    assert.deepEqual(now(), { commit: OLD, current: false, newer: null }, "nobody looked yet, so it claims nothing");
    assert.ok(Date.parse(U.state().installedAt));
    await U.ask({ get: github({ sha: OLD }) });
    assert.deepEqual(now(), { commit: OLD, current: true, newer: null });
    await U.ask({ get: github() });
    assert.deepEqual(now(), { commit: OLD, current: false, newer: NEW });
    await U.ask({ get: github({ checks: [] }) });
    assert.deepEqual(now(), { commit: OLD, current: false, newer: null }, "not tested yet is neither");
    fs.writeFileSync(here("app/installed.json"), JSON.stringify({ commit: NEW, clean: true }));
    assert.equal(U.state().why, null, "what was said about another version no longer counts");
  });
});

/** T3 Code with one run that goes on, and this step in it. */
const busy = (step, state = "running") => async (args) => JSON.stringify(args[1] === "show" ? { run: { status: state }, steps: [{ name: "x", status: "running", ...step }] }
  : args.includes(state) ? [{ workflow: "mnm-swarm", runId: "t3", version: 6, status: state }] : []);

test("a job that goes on is in the way of an update only while its tests run", () => withHome({ "runs/a.jsonl": '{"type":"start","runId":"t3"}\n' }, async () => {
  assert.equal(await U.inTheWay(busy({ kind: "step" })), true);
  assert.equal(await U.inTheWay(busy({ kind: "step", status: "completed" })), false);
  assert.equal(await U.inTheWay(busy({ kind: "agent" })), false, "an AI goes on working meanwhile");
  assert.equal(await U.inTheWay(busy({ kind: "step" }, "paused")), false, "paused for a day on a limit");
  const silent = async () => { throw new Error("no answer"); }, file = path.join(process.env.T3CODE_HOME, "userdata/server-runtime.json");
  assert.equal(await U.inTheWay(silent), true, "can't tell");
  const dead = Number(execFileSync(process.execPath, ["-p", "process.pid"], { encoding: "utf8" }));
  fs.writeFileSync(file, JSON.stringify({ pid: dead, startedAt: new Date().toISOString() }));
  try { assert.equal(await U.inTheWay(silent), false, "T3 Code is closed, so nothing runs"); } finally { fs.rmSync(file); }
}));

test("a new panel also shows when T3 Code was opened again and nobody saw it close", () => withHome({ "t3-next/index.html": "new" }, () => {
  const file = path.join(process.env.T3CODE_HOME, "userdata/server-runtime.json"), started = (ms) => fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: new Date(Date.now() + ms).toISOString() }));
  try {
    started(-60000); assert.equal(U.reopened(), false, "still the one from before the update");
    started(60000); assert.equal(U.reopened(), true);
    fs.rmSync(here("t3-next"), { recursive: true }); assert.equal(U.reopened(), false);
  } finally { fs.rmSync(file); }
}));

test("Update now goes in also while a job runs its tests, and only the installed copy updates itself", async () => {
  const went = [], how = (over) => ({ look: async () => ({ sha: NEW }), go: (sha) => went.push(sha), mine: () => true, ...over });
  await withHome({}, async () => {
    await assert.rejects(U.updateNow(how({ mine: () => false })), { status: 409 });
    U.lock();
    await assert.rejects(U.updateNow(how()), { message: /busy/ });
    U.unlock();
    await assert.rejects(U.updateNow(how({ look: async () => ({ sha: null, why: "MnM is up to date." }) })), { message: /up to date/ });
    assert.deepEqual(went, []);
    await U.updateNow(how());
    assert.deepEqual(went, [NEW]);
  });
});

test("while tests run, a new run gets the old workflow whole and keeps it after the owed one went in", () => withHome({ "runs/a.jsonl": '{"type":"start","runId":"t3"}\n' }, async () => {
  const { place } = await import("../mnm/computer/versions.mjs"), dir = folder({});
  const release = (name) => {
    const d = folder({ "mnm-swarm.ts": `import { x } from "./mnm/a.mjs";\nexport default workflow("mnm-swarm", { version: 6 }, ${name});\n`, "a.mjs": `// ${name}` });
    return { flow: path.join(d, "mnm-swarm.ts"), helpers: { "a.mjs": path.join(d, "a.mjs") } };
  };
  const loads = () => Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => {
    const text = read(dir, f), helpers = /from "\.\/([^/]+)\//.exec(text)[1];
    return [f, `${/version: (\d+)/.exec(text)[1]} ${read(dir, helpers, "a.mjs").slice(3)}`];
  }));
  await place(dir, release("old"), busy({ kind: "agent" }));
  U.owe(NEW); // the update put in the new app, and the workflow waits for the tests
  // A run started now gets what T3 Code has: the old workflow with the old helpers, nothing of the new.
  assert.deepEqual(loads(), { "mnm-swarm.ts": "6 old" });
  const put = () => place(dir, release("new"), busy({ kind: "agent" }, "running"));
  assert.equal(await U.land({ t3: busy({ kind: "step" }), put }), false);
  assert.deepEqual(loads(), { "mnm-swarm.ts": "6 old" });
  assert.equal(await U.land({ t3: busy({ kind: "agent" }), put }), true);
  assert.deepEqual(loads(), { "mnm-swarm-v6.ts": "6 old", "mnm-swarm.ts": "7 new" }, "the run goes on with version 6, new runs get 7");
  assert.equal(U.owed(), null);
  U.owe(NEW);
  await assert.rejects(U.land({ t3: busy({ kind: "agent" }), put: async () => { throw new Error("no"); } }), /no/);
  assert.deepEqual([U.owed()?.commit, U.locked()], [NEW, false], "tried again next time");
}));

test("a waiting panel goes in at once only where nobody can be typing, and T3 Code's own log says whether its window reloaded", () => withHome({ "t3-next/index.html": "new", "t3-panel.json": "{}" }, () => {
  const t3code = folder({ "apps/web/dist/index.html": "old" }), dist = path.join(t3code, "apps/web/dist");
  fs.writeFileSync(here("t3-panel.json"), JSON.stringify({ t3code }));
  const runtime = path.join(process.env.T3CODE_HOME, "userdata/server-runtime.json"), log = path.join(process.env.T3CODE_HOME, "userdata/logs/renderer-history.ndjson");
  const loaded = (ms) => fs.appendFileSync(log, JSON.stringify({ event: "dom-ready", surface: "main", timestampUnixMs: ms }) + "\n");
  fs.writeFileSync(runtime, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  try {
    assert.equal(U.reloadSeen(), null, "nothing went in yet");
    assert.equal(U.showSafely(true), false, "T3 Code is open and reloads when it changes: the panel waits for a pause");
    assert.equal(read(dist, "index.html"), "old");
    assert.equal(U.showSafely(false), true, "T3 Code doesn't use this folder yet, so nothing reloads");
    assert.equal(read(dist, "index.html"), "new");
    assert.equal(U.reloadSeen(), null, "no log to tell");
    fs.mkdirSync(path.dirname(log), { recursive: true });
    loaded(Date.now() - 60000);
    assert.equal(U.reloadSeen(), false, "only a load from before");
    loaded(Date.now() + 1000);
    assert.equal(U.reloadSeen(), true);
    fs.mkdirSync(here("t3-next"), { recursive: true }); fs.writeFileSync(here("t3-next/index.html"), "newer");
    fs.writeFileSync(runtime, JSON.stringify({ pid: Number(execFileSync(process.execPath, ["-p", "process.pid"], { encoding: "utf8" })), startedAt: new Date().toISOString() }));
    assert.equal(U.showSafely(true), true, "T3 Code is closed");
    assert.equal(read(dist, "index.html"), "newer");
  } finally { fs.rmSync(runtime, { force: true }); fs.rmSync(path.dirname(log), { recursive: true, force: true }); }
}));

test("asking GitHub uses this computer's token, and a used-up limit is said in words", async () => {
  const { github, refused, token } = await import("../app/update.mjs");
  assert.equal(token({ GH_TOKEN: "abc" }), "abc");
  const seen = [], real = globalThis.fetch;
  globalThis.fetch = async (url, o) => { seen.push(o.headers); return new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1700000000" } }); };
  try {
    await assert.rejects(github("git/ref/heads/main", { key: "abc" }), /hourly limit for this network is used up/);
    assert.equal(seen[0].Authorization, "Bearer abc");
    await assert.rejects(github("x", { key: null }), /hourly limit/);
    assert.equal(seen[1].Authorization, undefined);
  } finally { globalThis.fetch = real; }
  assert.equal(refused(404, new Headers()), "GitHub answered 404");
});
