import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { atLeast, command, everything, NEEDS, reviewers } from "../../bin/setup.mjs";
import { look } from "../doctor.mjs";
import { aside, findT3, place, quick, shortPath, trusted } from "../frontend.mjs";
import { catchUp, checkVersion, distOf, finish, foreignChanges, panelNow, setup, steps, stepsLeft, teach } from "../setup.mjs";
import { folder } from "./helpers.mjs";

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
const chosen = (dist) => fs.mkdirSync(path.join(process.env.T3CODE_HOME, "userdata"), { recursive: true })
  ?? fs.writeFileSync(path.join(process.env.T3CODE_HOME, "userdata/desktop-settings.json"), JSON.stringify({ customFrontend: { directory: dist } }));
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
  const dist = folder({ "index.html": "old", "assets/old.js": "old" });
  place(aside(), dist);
  assert.deepEqual(fs.readdirSync(path.join(dist, "assets")).sort(), ["app.js", "mnm-panel.css", "mnm-panel.js"]);
  assert.equal(fs.existsSync(aside()), false);
  assert.equal(quick(folder({}), PAGE, aside()), false, "no T3 Code files to copy");
}));

test("setup is done at once, builds the full panel afterwards, and skips what is there", () => inHomes(async (said) => {
  const app = installed(), did = [];
  const parts = { find: () => findT3([app]), quick: (...a) => { did.push("quick"); return quick(...a); }, later: () => did.push("later"), tools: async () => did.push("tools"),
    build: ({ into }) => { did.push("build"); fs.mkdirSync(into, { recursive: true }); fs.writeFileSync(path.join(into, "index.html"), "full"); } };
  const go = (args = []) => setup(args, { install: () => did.push("install"), ui: async () => did.push("ui"), parts });
  await go();
  assert.deepEqual(did.splice(0), ["install", "quick", "ui", "later"]);
  const { t3code } = panelNow(), index = () => fs.readFileSync(path.join(distOf(t3code), "index.html"), "utf8");
  assert.equal(panelNow().full, false); assert.match(index(), /mnm-panel/);
  for (const f of ["swarm/doctor.mjs", "swarm/panel/t3/build.mjs"]) assert.ok(fs.existsSync(path.join(process.env.MNM_HOME, "app", f)), f);
  await finish(parts);
  assert.deepEqual(did.splice(0), ["tools", "build"]);
  assert.equal(panelNow().full, true); assert.equal(index(), "full");
  await go(["--wait"]);
  assert.deepEqual(did.splice(0), ["install", "tools", "ui"], "nothing is made again");
  assert.match(said.join("\n"), /background/);
}));

test("a full panel that can't be built leaves the quick one working, and isn't tried for ever", () => inHomes(async () => {
  const app = installed();
  let built = 0;
  const parts = { find: () => findT3([app]), quick, later() {}, tools: async () => {}, build() { built++; throw new Error("blocked\nby Windows"); } };
  await setup([], { install() {}, ui: async () => {}, parts });
  for (let i = 1; i <= 2; i++) { await assert.rejects(finish(parts), /blocked/); assert.equal(panelNow().tries, i); }
  assert.equal(built, 2);
  assert.ok(fs.existsSync(path.join(distOf(panelNow().t3code), "index.html")));
  assert.equal(catchUp(parts), false);
  const panel = (await look({ t3: findT3([app]), git: true, alive: true })).find((x) => x.what.includes("couldn't be built"));
  assert.equal(panel.ok, null); assert.match(panel.what, /blocked by Windows/);
}));

test("an update of T3 Code gets a new quick panel", () => inHomes(async () => {
  let app = installed();
  const parts = { find: () => findT3([app]), quick, later() {}, tools: async () => {}, build: ({ into }) => { quick(app, PAGE, into); } };
  await setup(["--wait"], { install() {}, ui: async () => {}, parts });
  assert.equal(panelNow().full, true);
  app = installed("0.1.17");
  let first;
  await finish({ ...parts, tools: async () => { first = panelNow(); } });
  assert.deepEqual([first.version, first.full], ["0.1.17", false]);
  assert.deepEqual([panelNow().version, panelNow().full], ["0.1.17", true]);
}));

test("the user's steps are read from T3 Code, never written, and go away by themselves", () => inHomes(async (said) => {
  const dist = distOf(path.join(process.env.MNM_HOME, "t3code"));
  fs.mkdirSync(dist, { recursive: true });
  assert.deepEqual(stepsLeft().map((s) => s.name), ["panel", "workflows"]);
  assert.equal(await steps(), false);
  const waiting = steps({ wait: true, pause: 5 });
  setTimeout(() => chosen(fs.realpathSync(dist)), 20); setTimeout(switchOn, 60);
  assert.equal(await waiting, true);
  assert.ok(trusted(dist));
  const text = said.join("\n");
  assert.match(text, /Use Custom Frontend….*Trust and Use/s); assert.ok(text.indexOf("Done: The panel") < text.indexOf("Done: Workflows"));
  assert.match(said.at(-1), /All done/);
  assert.equal(shortPath(path.join(os.homedir(), ".mnm/x")), "~/.mnm/x");
  assert.equal(shortPath(path.resolve("/elsewhere/x")), path.resolve("/elsewhere/x"));
}));

test("one command sets up what fits, asks only a person, and says what is missing", () => inHomes(async (said) => {
  const run = async (io, m = {}) => {
    const did = [];
    said.length = 0;
    const ok = await everything({ cli: "mnm", agents: ["codex"], labels: (x) => x.join(), python: () => "Python 3.12.1", install: () => (did.push("skill"), ["trust the hooks"]), models: () => [],
      saveModels: (x) => did.push(`save ${x}`), ...m },
    { person: false, has: () => true, t3: async () => "0.1.16", node: "v22.1.0", team: (args) => did.push(args.join(" ")), get: () => null, ask: () => assert.fail("asked an agent"), ...io });
    return { ok: !!ok, did, text: said.join("\n") };
  };
  const all = await run({});
  assert.deepEqual(all.did, ["skill", "setup --no-steps", "steps"]);
  assert.match(all.text, /trust the hooks/); assert.doesNotMatch(all.text, /Still missing/); assert.match(all.text, /don't choose for them/);
  const bare = await run({ t3: async () => null });
  assert.deepEqual([bare.ok, bare.did], [true, ["skill"]]); assert.match(bare.text, /T3 Code, for .*https:\/\/t3\.codes/);
  const old = await run({ node: "v18.0.0", t3: () => assert.fail("needs Node 22") }, { python: () => "Python 3.8.1" });
  assert.deepEqual([old.ok, old.did], [false, []]); assert.match(old.text, /Node 22.*\n?/); assert.match(old.text, /Python 3\.9/);

  const answers = ["y", "2"], cmds = [];
  let here = false;
  const person = await run({ person: true, has: (p, c) => !["gemini", "opencode"].includes(c), get: (n) => `get ${n.name}`, ask: async () => answers.shift(), run: (c) => { cmds.push(c); here = true; }, t3: async () => (here ? "0.1.16" : null) });
  assert.deepEqual(cmds, ["get T3 Code"]);
  assert.deepEqual(person.did, ["skill", "setup --no-steps", "save codex:default, claude:default", "steps --wait"]);
  const no = await run({ person: true, get: () => "install it", ask: async () => "", run: () => assert.fail("installed without a yes"), t3: async () => null });
  assert.deepEqual(no.did, ["skill"], "Enter installs nothing and chooses no models");
}));

test("what a missing program costs and the one way to get it", () => {
  assert.equal(command(NEEDS.git, { win: true, has: () => true }), "winget install -e --id Git.Git");
  assert.equal(command(NEEDS.t3, { win: false, mac: true, has: () => true }), "brew install --cask t3-code");
  assert.equal(command(NEEDS.git, { win: true, has: () => false }), null);
  assert.deepEqual(["v22.0.0", "v21.9.1", "Python 3.10.2", null].map((v) => atLeast(v, 22, 0)), [true, false, false, false]);
  assert.deepEqual(reviewers(["claude", "codex"]).map((r) => r.models), ["claude:default, codex:default", "codex:default, claude:default"]);
});
