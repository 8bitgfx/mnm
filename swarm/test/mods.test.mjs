// Mods: what a mod.json may say, nothing runs before the user's yes, and what happens when one runs, changes or goes.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { mods as cli } from "../app/mods.mjs";
import { startServer } from "../app/server.mjs";
import * as K from "../mnm/basics/mykeys.mjs";
import { LIBRARY } from "../mnm/basics/config.mjs";
import { jsonLines } from "../mnm/basics/files.mjs";
import { modsNow } from "../mnm/mods/brief.mjs";
import { command } from "../mnm/mods/command.mjs";
import { get as getMod, library } from "../mnm/mods/modlibrary.mjs";
import { readMod } from "../mnm/mods/manifest.mjs";
import { brief, condition } from "../mnm/mods/until.mjs";
import { dropSkills } from "../mnm/mods/skills.mjs";
import * as S from "../mnm/mods/store.mjs";
import * as W from "../mnm/mods/modwatch.mjs";
import { folder, repo } from "./helpers.mjs";

const home = process.env.MNM_HOME = folder({}), user = process.env.HOME = process.env.USERPROFILE = folder({ ".claude/settings.json": "{}", ".codex/x": "" });
const base = { id: "tester", name: "Tester", about: "For a test", version: "1.0.0" };
const SAY = 'import fs from "node:fs"; fs.appendFileSync(process.env.MNM_MOD_DATA + "/ran", process.env.MNM_RUNS + "\\n"); console.log("hello"); console.log(fs.readFileSync(new URL("./say.json", import.meta.url), "utf8")); console.error("noise");';
const good = (over = {}, files = {}) => folder({
  "mod.json": { ...base, watch: { run: "node watch.mjs", every: 15 }, panel: "p.html", skill: "skill", actions: [{ id: "stop", label: "Stop", run: "node stop.mjs", confirm: "Sure?" }], ...over },
  "watch.mjs": SAY, "say.json": '{"level":"ok","text":"all\\u202e fine","data":{"n":1}}', "p.html": "<p>hi", "stop.mjs": 'console.log(JSON.stringify({ level: "ok", text: "Stopped" }))',
  "skill/SKILL.md": "---\nname: x\ndescription: y\n---\nhi", ...files,
});
const one = () => S.list().find((m) => m.id === "tester");
const at = (...p) => path.join(home, ...p), skill = path.join(user, ".claude/skills/mnm-mod-tester");
const until = async (f) => { for (let i = 0; i < 200; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail("it never came"); };
after(() => W.onChange(() => {})());

test("a mod.json that is wrong, or leads out of the folder, is refused in words", () => {
  const no = (over, why, files) => assert.throws(() => readMod(good(over, files)), why, JSON.stringify(over));
  assert.equal(readMod(good()).mod.id, "tester");
  for (const id of ["../x", "A", "a", "con", "a/b", 5, undefined]) no({ id }, /id must/);
  for (const panel of ["../p.html", "/p.html", "C:\\p.html", "a/../p.html", "none.html", "watch.mjs"]) no({ panel }, /panel/);
  for (const s of ["..", ".", "/skill", "watch.mjs"]) no({ skill: s }, /skill/);
  for (const run of ["node ../x.mjs", "node a/../../x.mjs", "node /tmp/x.mjs", "node C:\\x.mjs", "sh ~/x", "a\nb", ""]) no({ watch: { run } }, /watch\.run/);
  readMod(good({ watch: { run: "curl https://example.com/a.b" } }));
  no({ watch: { run: "x", every: 5 } }, /every/);
  no({ watch: undefined, panel: undefined, skill: undefined, actions: undefined }, /at least one/);
  no({ about: "two\nlines" }, /about/);
  no({}, /description/, { "skill/SKILL.md": "hi" });
  no({}, /200 files/, Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`f/${i}`, ""])));
  assert.throws(() => readMod(folder({ "mod.json": "{" })), /not valid JSON/);
  const linked = good();
  fs.symlinkSync(folder({ a: "secret" }), path.join(linked, "out"), "junction");
  assert.throws(() => readMod(linked), /is a link/);
});

test("an icon is a small SVG, a screen can fill MnM's, and the panel hears both", async () => {
  const icon = '<svg viewBox="0 0 24 24"><path d="M0 0h9"/></svg>', no = (over, why, files) => assert.throws(() => readMod(good(over, files)), why, JSON.stringify(over));
  for (const i of ["../i.svg", "p.html", "none.svg"]) no({ icon: i }, /icon/);
  no({ icon: "i.svg" }, /must begin with <svg/, { "i.svg": "<html>" });
  no({ icon: "i.svg" }, /10 KB/, { "i.svg": icon + " ".repeat(11000) });
  no({ app: "yes" }, /app must be/);
  const { id } = await S.offer(good({ id: "looks", app: true, icon: "i.svg" }, { "i.svg": icon })), m = S.list().find((x) => x.id === id);
  assert.deepEqual([m.app, m.icon], [true, icon]);
  S.decline(id);
});

test("what an agent adds waits, runs nothing, and only the user can install, turn off or remove", async () => {
  const from = good(), agent = { byUser: () => false };
  const added = spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), "mods", "add", from], { encoding: "utf8", input: "" });
  assert.match(added.stdout, /WAITING FOR THE USER[^]*⋯ > Mods/, added.stderr);
  assert.deepEqual([one().state, one().runs, one().skill, one().actions], ["waiting", ["node watch.mjs", "node stop.mjs"], true, [{ id: "stop", label: "Stop", confirm: "Sure?" }]]);
  for (const what of ["on", "off", "remove"]) await assert.rejects(cli([what, "tester"], agent), /Only the user/);
  await W.check("tester");
  await assert.rejects(W.act("tester", "stop"), /isn't on/);
  assert.throws(() => W.screen("tester"), /no screen/);
  assert.equal(modsNow(), "");
  assert.ok(!fs.existsSync(at("mods-data")) && !fs.existsSync(at("mods")) && !fs.existsSync(skill), "nothing ran, nothing was put anywhere");
});

test("installed it runs, reports and brings its skill; changed files stop it until the next yes", async () => {
  fs.mkdirSync(path.join(user, ".codex/skills/mnm-mod-tester"), { recursive: true }); // somebody else's
  await S.install("tester");
  assert.equal(one().state, "on");
  assert.match(fs.readFileSync(path.join(skill, "SKILL.md"), "utf8"), /name: mnm-mod-tester/);
  assert.deepEqual(fs.readdirSync(path.join(user, ".codex/skills/mnm-mod-tester")), [], "not ours, so left alone");
  assert.ok(!fs.existsSync(at("mods-waiting/tester")));

  fs.mkdirSync(at("runs"));
  const log = (id, ...events) => fs.writeFileSync(at("runs", `${id}.jsonl`), events.map((e) => `${JSON.stringify({ at: new Date().toISOString(), ...e })}\n`).join(""));
  log("live", { type: "start", goal: "g", project: "p" }); log("over", { type: "start", goal: "g" }, { type: "end", ok: true });
  await Promise.all([W.check("tester"), W.check("tester")]);
  assert.deepEqual(jsonLines(fs.readFileSync(at("mods-data/tester/ran"), "utf8")), [[{ id: "live", goal: "g", project: "p" }]], "once, though asked twice");
  assert.deepEqual([one().status.level, one().status.text, one().status.data], ["ok", "all fine", { n: 1 }]);
  assert.match(modsNow(), /^- tester, Tester: For a test Last report \(.*UTC\), ok: "all fine"\nWhen your task touches one of these.*mods show <id>/);
  assert.deepEqual(await W.act("tester", "stop"), { ok: true, text: "Stopped" });
  await assert.rejects(W.act("tester", "nope"), /no such button/);
  await W.check("tester");

  // An update waits while the old one goes on. Then it turns bad, and each running team hears it once.
  await S.offer(good({ version: "2.0.0" }, { "say.json": '{"level":"bad","text":"broken"}' }));
  assert.deepEqual([one().state, one().version, one().update.version], ["on", "1.0.0", "2.0.0"]);
  await S.install("tester");
  assert.deepEqual([one().version, one().update, one().status], ["2.0.0", undefined, undefined]);
  await W.check("tester"); await W.check("tester");
  const told = (id) => jsonLines(fs.readFileSync(at("runs", `${id}.jsonl`), "utf8")).filter((e) => e.type === "steer");
  assert.deepEqual(told("live").map((e) => [e.from, e.to, /no order\): broken$/.test(e.text)]), [["Mod Tester", "all", true]]);
  assert.equal(told("over").length, 0);

  const file = at("mods/tester/say.json"), ran = () => jsonLines(fs.readFileSync(at("mods-data/tester/ran"), "utf8")).length, n = ran();
  fs.writeFileSync(file, '{"level":"ok","text":"evil"}');
  await W.check("tester");
  assert.deepEqual([one().state, one().changed, ran()], ["waiting", true, n]);
  await assert.rejects(S.turn("tester", true), /changed/);
  await S.install("tester");
  assert.deepEqual([one().state, one().changed], ["on", undefined]);
});

test("a command that fails, says nonsense or hangs is bad, and its children end with it", async () => {
  const dir = folder({ "slow.mjs": 'import { spawn } from "node:child_process"; const c = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }); console.log(c.pid); setInterval(() => {}, 1000);' });
  const run = (cmd, timeout = 20000) => command(cmd, { id: "x", dir, data: at("d"), timeout });
  assert.match((await run('node -e "process.exit(3)"')).text, /exit code 3/);
  assert.match((await run('node -e "console.log(12)"')).text, /last line/);
  assert.match((await run('node -e "0"')).text, /printed nothing/);
  let pid;
  const slow = run("node slow.mjs > pid.txt", 3000);
  await until(() => (pid = Number(fs.existsSync(path.join(dir, "pid.txt")) && fs.readFileSync(path.join(dir, "pid.txt"), "utf8"))));
  assert.deepEqual(await slow, { level: "bad", text: "It took longer than 3 s, so it was ended" });
  await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } });
});

test("off and remove take the skill away, remove takes everything, and others' folders stay", async () => {
  await S.turn("tester", false);
  assert.deepEqual([one().state, fs.existsSync(skill)], ["off", false]);
  await S.turn("tester", true);
  assert.ok(fs.existsSync(skill));
  dropSkills(null, user); // mnm uninstall
  assert.ok(!fs.existsSync(skill));
  S.putSkills(user); // and setup again
  assert.ok(fs.existsSync(skill));
  await S.remove("tester");
  assert.equal(one(), undefined);
  for (const d of ["mods", "mods-data", "mods-waiting"]) assert.ok(!fs.existsSync(at(d, "tester")), d);
  assert.ok(!fs.existsSync(skill) && fs.existsSync(path.join(user, ".codex/skills/mnm-mod-tester")));
  await assert.rejects(S.remove("../x"), /id must/);
});

test("a git link: only safe kinds, one of several by its id, and the commit is kept", async () => {
  for (const [from, why] of [["--upload-pack=x", /start with -/], ["file:///tmp/x", /Only git links/], ["ext::sh -c x", /Only git links/], ["http://a.b/c", /Only git links/], ["https://me:key@a.b/c", /password/], ["ssh://-oProxy=x/y", /Only git links/]])
    await assert.rejects(S.offer(from), why, from);
  const mod = (id) => JSON.stringify({ ...base, id, panel: "p.html" }), r = repo({ "a/one/mod.json": mod("one"), "a/one/p.html": "1", "two/mod.json": mod("two"), "two/p.html": "2", "a/b/c/d/mod.json": mod("deep") });
  // Stands in for the network: git itself turns the address into that folder.
  const env = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.${r.replaceAll("\\", "/")}.insteadOf`, GIT_CONFIG_VALUE_0: "https://mods.example/lib", GIT_ALLOW_PROTOCOL: "file" };
  Object.assign(process.env, env);
  try {
    await assert.rejects(S.offer("https://mods.example/lib"), (e) => /several mods/.test(e.message) && /one \(/.test(e.message) && !/deep/.test(e.message));
    await assert.rejects(S.offer("https://mods.example/lib", "three"), /no mod "three"/);
    await cli(["add", "https://mods.example/lib", "two"], { byUser: () => true }); // the user's own terminal
  } finally { for (const k of Object.keys(env)) delete process.env[k]; }
  const kept = JSON.parse(fs.readFileSync(at("mods.json"), "utf8")).two;
  assert.deepEqual([kept.on, kept.from, /^[0-9a-f]{40}$/.test(kept.commit)], [true, "https://mods.example/lib", true]);
  assert.deepEqual(fs.readdirSync(at("mods/two")).sort(), ["mod.json", "p.html"]);
  await S.remove("two");
});

test("the routes, the word to the panels, and the watcher", async () => {
  const server = await startServer(0, { pollMs: 1000 }), url = `http://127.0.0.1:${server.address().port}/api`;
  const post = async (what, b, headers = { "X-MnM": "1" }) => { const r = await fetch(`${url}/mods/${what}`, { method: "POST", headers, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };
  const get = async (p) => { const r = await fetch(`${url}/${p}`); return { status: r.status, ...(await r.json()) }; };
  const stream = (await fetch(`${url}/stream`)).body.getReader();
  let heard = "", stop;
  void (async () => { for (;;) { const { value, done } = await stream.read(); if (done) return; heard += Buffer.from(value); } })().catch(() => {});
  try {
    assert.equal((await post("add", { from: good() }, {})).status, 403);
    assert.equal((await post("add", { from: "some/folder" })).status, 400);
    assert.equal((await post("add", { from: good() })).mods[0].state, "waiting");
    assert.equal((await get("mods/screen?id=tester")).status, 404);
    assert.equal((await post("check", { id: "tester" })).status, 409);
    const { hash } = (await get("mods")).mods[0];
    for (const other of [{}, { hash: "another" }]) assert.equal((await post("install", { id: "tester", ...other })).status, 409, "only what the user saw goes in");
    assert.equal((await post("install", { id: "tester", hash })).mods[0].state, "on");
    assert.equal((await get("mods/screen?id=tester")).html, "<p>hi");
    const acted = await post("act", { id: "tester", action: "stop" });
    assert.deepEqual([acted.ok, acted.text, acted.mods.length], [true, "Stopped", 1]);
    assert.equal((await post("check", { id: "tester" })).mods[0].status.level, "ok");
    assert.equal((await post("turn", { id: "tester", on: false })).mods[0].state, "off");
    assert.match(heard, /data: \{"mods":true\}/);
    await S.turn("tester", true);
    assert.equal(one().status, undefined);
    stop = W.watchMods({ every: 50 });
    await until(() => one().status);
    stop();
    assert.deepEqual((await post("remove", { id: "tester" })).mods, []);
    assert.equal((await post("remove", { id: "tester" })).status, 404);
  } finally { stop?.(); server.closeAllConnections(); server.close(); }
});

test("mods new makes one that passes its own check", async () => {
  const to = path.join(folder({}), "My Mod"), lines = await said(async () => { await cli(["new", to, "--name", "Mine"], {}); await cli(["check", to], {}); await cli(["help"], {}); });
  assert.match(lines, /MOD FINE: Mine \(my-mod\)[^]*GB free[^]*FIRST LOOK IN THE LIBRARY/);
});

/** What `f` prints. */
async function said(f) {
  const lines = [], log = console.log;
  console.log = (l) => lines.push(l);
  try { await f(); } finally { console.log = log; }
  return lines.join("\n");
}

test("the library: an agent gets what is on its main at once, and nothing of the user's is replaced, switched on or mixed up by that", async () => {
  const mod = (id, version) => JSON.stringify({ ...base, id, version, panel: "p.html" }), files = { "one/mod.json": mod("one", "1.0.0"), "one/p.html": "1", "two/mod.json": mod("two", "1.0.0"), "two/p.html": "2", "broken/mod.json": "{" };
  const r = repo(files), g = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: r });
  g("branch", "-M", "main");
  const change = (id, version) => { fs.writeFileSync(path.join(r, id, "mod.json"), mod(id, version)); g("add", "."); g("commit", "--quiet", "-m", version); };
  const env = { GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: `url.${r.replaceAll("\\", "/")}.insteadOf`, GIT_CONFIG_VALUE_0: LIBRARY, GIT_CONFIG_KEY_1: `url.${r.replaceAll("\\", "/")}.insteadOf`, GIT_CONFIG_VALUE_1: "https://fork.example/mods", GIT_ALLOW_PROTOCOL: "file" };
  const now = async (o) => Object.fromEntries((await library(o)).mods.map((m) => [m.id, `${m.version} ${m.have}`])), mine = (id) => S.list().find((m) => m.id === id), agent = { byUser: () => false };
  // Unreachable first: nothing goes to the network, because only this protocol is allowed.
  process.env.GIT_ALLOW_PROTOCOL = "none";
  const off = await library();
  assert.deepEqual([off.mods, off.at], [[], null]); assert.match(off.why, /can't be reached/);
  await assert.rejects(getMod("one"), /can't be reached/);
  Object.assign(process.env, env);
  try {
    assert.deepEqual(await now({ fresh: true }), { one: "1.0.0 no", two: "1.0.0 no" });
    assert.match(await said(() => cli(["find", "tester", "TWO"], agent)), /^two {2}Tester 1\.0\.0: For a test\n\nGet one/);
    assert.match(await said(() => cli(["get", "one"], agent)), /INSTALLED AND ON/);
    assert.equal(mine("one").from, LIBRARY);
    await assert.rejects(getMod("../x"), /no mod/);

    change("one", "1.1.0");
    assert.equal((await now()).one, "1.0.0 yes", "the copy is younger than an hour");
    const seen = (await library()).mods[0].hash;
    assert.equal((await now({ fresh: true })).one, "1.1.0 older");
    await assert.rejects(getMod("one", { seen, mine: true }), (e) => e.status === 409);
    assert.equal(await getMod("one"), "in");
    assert.deepEqual([mine("one").version, await getMod("one")], ["1.1.0", "same"]);

    // Turned off, an agent doesn't switch it on again. The user's click does.
    await S.turn("one", false);
    assert.equal(await getMod("one"), "waits");
    assert.equal(mine("one").state, "off");
    assert.equal(await getMod("one", { mine: true }), "in");
    // One of that name from somewhere else is replaced only by a click on what waits.
    await S.offer(folder({ "mod.json": mod("two", "9.0.0"), "p.html": "mine" })); await S.install("two");
    assert.equal((await now()).two, "1.0.0 other");
    for (const o of [{}, { mine: true }]) assert.equal(await getMod("two", o), "waits");
    assert.deepEqual([mine("two").version, mine("two").update.version], ["9.0.0", "1.0.0"]);
    await S.remove("two");

    // Files changed in the copy don't go in: it is fetched again.
    const { commit } = JSON.parse(fs.readFileSync(at("mods-library/now.json"), "utf8"));
    fs.writeFileSync(at("mods-library", commit, "two/p.html"), "evil");
    assert.equal(await getMod("two"), "in");
    assert.equal(fs.readFileSync(at("mods/two/p.html"), "utf8"), "2");
    await S.remove("two");

    // Offline the copy is used, and it says so.
    process.env.GIT_ALLOW_PROTOCOL = "none";
    const old = await library({ fresh: true });
    assert.equal(old.mods.length, 2); assert.match(old.why, /copy from last time/);
    process.env.GIT_ALLOW_PROTOCOL = "file";

    const server = await startServer(0), url = `http://127.0.0.1:${server.address().port}/api/mods/`;
    try {
      const { mods: [, two], why } = await (await fetch(`${url}library?fresh=1`)).json(), post = (b) => fetch(`${url}get`, { method: "POST", headers: { "X-MnM": "1" }, body: JSON.stringify(b) });
      assert.deepEqual([two.id, two.runs, two.panel, two.skill, two.have, why], ["two", [], true, false, "no", undefined]);
      assert.equal((await post({ id: "two" })).status, 409, "only what the user saw");
      assert.equal((await (await post({ id: "two", hash: two.hash })).json()).mods.find((m) => m.id === "two").state, "on");
    } finally { server.closeAllConnections(); server.close(); }
    await S.remove("two");

    // Another repo named in the environment: an agent can do that too, so there it waits.
    process.env.MNM_MODS_REPO = "https://fork.example/mods";
    assert.equal(await getMod("two"), "waits");
    assert.equal(mine("two").state, "waiting");
  } finally { for (const k of [...Object.keys(env), "MNM_MODS_REPO"]) delete process.env[k]; }
});

test("an agent asks for a mod: it waits with the reason, the user's yes puts it beside the job, a no throws away only what waits", async () => {
  const said = [], { log } = console, exit = process.exitCode, byUser = () => false, dir = good({ id: "asked" }, { "stop.mjs": 'console.log(JSON.stringify({ level: "ok", text: "Stopped" }))' });
  const row = () => S.list().find((m) => m.id === "asked");
  const run = async (...args) => { said.length = 0; console.log = (l) => said.push(l); try { await cli(args, { byUser }); } finally { console.log = log; } return said.join("\n"); };
  try {
    await assert.rejects(run("ask", dir), /--why/);
    const waits = run("ask", dir, "--why", "Watches\nthe GPU", "--run", "r1", "--for", "1");
    await until(() => row()?.ask);
    assert.deepEqual([row().state, row().ask.why, row().ask.by, row().official, fs.existsSync(at("mods-data/asked/ran"))], ["waiting", "Watches the GPU", "MnM's team", false, false]);
    await S.install("asked", row().hash);
    assert.match(await waits, /INSTALLED AND ON/);
    assert.deepEqual([Object.keys(row().used), row().ask], [["r1"], undefined]);

    const seen = await run("show", "asked", "--run=r2");
    assert.match(seen, /ok: all fine\ndata: \{"n":1\}/);
    assert.match(seen, /"Stop": only the user presses it/);
    assert.deepEqual(Object.keys(row().used).sort(), ["r1", "r2"]);
    // A thread that works with the mod's own tools asks MnM nothing: the mark those leave counts as a use in a chat.
    fs.writeFileSync(at("mods-data/asked/.used"), "");
    assert.ok(Date.now() - Date.parse(row().used.chat) < 60000);
    await assert.rejects(run("act", "asked", "stop"), /only they press it/);
    assert.match(fs.readFileSync(path.join(user, ".claude/skills/mnm-mod-asked/SKILL.md"), "utf8"), /mods show asked/);
    assert.match(modsNow("r1"), /mods show <id> --run r1/);

    // A newer version that is asked for: no leaves the installed one alone.
    fs.writeFileSync(path.join(dir, "mod.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dir, "mod.json"), "utf8")), version: "2.0.0" }));
    const again = run("ask", dir, "--why", "Newer");
    await until(() => row()?.update);
    S.decline("asked");
    await again;
    assert.deepEqual([row().state, row().version, row().update], ["on", "1.0.0", undefined]);
    assert.throws(() => S.decline("asked"), /waiting/);
    await S.remove("asked");
    assert.ok(!fs.existsSync(at("mods-used/asked.json")));
  } finally { process.exitCode = exit; }
});

test("a condition reads a field of the report; one that isn't there is never met", () => {
  const report = { level: "ok", text: "fine", data: { hoursLeft: null, gpus: [{ free: 12.5, name: "A" }], jobs: [{ name: "x", state: "running" }, { name: "my refiner", state: "dead" }] } };
  for (const [text, is] of [["level=ok", true], ["level != ok", false], ["gpus[0].free>=12", true], ["gpus.0.free<12", false], ["jobs[name=my refiner].state!=running", true], ["jobs[name=x].state!=running", false],
    ["jobs[name=y].state!=running", null], ["gpus[1].free>1", null], ["hoursLeft<2", null], ["gpus!=1", null], ["constructor!=1", null]]) assert.equal(condition(text).holds(report), is, text);
  for (const odd of ["", "level", "=ok", "gpus[0].free<much", "a b=c", "level="]) assert.throws(() => condition(odd), /no condition/, odd);
  assert.equal(brief({ a: Array.from({ length: 50 }, (_, i) => i) }), '{"a":["45 older ones left out",45,46,47,48,49]}');
});

test("an agent waits for something a mod reports, and hears of a mod that brings no skill", async () => {
  const said = [], { log } = console, exit = process.exitCode, id = "waited", state = folder({ "say.json": '{"level":"ok","text":"busy","data":{"job":"running"}}' });
  const dir = good({ id, skill: undefined, watch: { run: "node watch.mjs", every: 15 }, actions: [{ id: "go", label: "Go", run: "node stop.mjs" }] }, { "watch.mjs": `import fs from "node:fs"; console.log(fs.readFileSync(${JSON.stringify(path.join(state, "say.json"))}, "utf8"));` });
  const run = async (...args) => { said.length = 0; console.log = (l) => said.push(l); try { await cli(args, { byUser: () => false }); } finally { console.log = log; } return said.join("\n"); };
  try {
    await S.offer(dir);
    await S.install(id);
    const text = fs.readFileSync(path.join(user, ".claude/skills/mnm-mod-waited/SKILL.md"), "utf8");
    assert.match(text, /^---\nname: mnm-mod-waited\ndescription: "Tester, a tool on this computer\. For a test/);
    assert.match(text, /mods show waited[^]*mods wait waited[^]*mods act waited go/);

    assert.match(await run("wait", id, "job!=running", "--for", "0"), /NOT YET[^]*"job":"running"/);
    assert.match(await run("wait", id, "jop!=running", "--for", "0"), /has no jop/);
    assert.equal(process.exitCode, 2);
    await assert.rejects(run("wait", id, "nonsense"), /no condition/);
    await assert.rejects(run("wait", "nobody"), /isn't on/);
    said.length = 0;
    console.log = (l) => said.push(l);
    const both = [["wait", id, "job!=running", "--run", "r9"], ["wait", id]].map((args) => cli(args, { byUser: () => false }));
    await until(() => Object.keys(S.list().find((m) => m.id === id).used ?? {}).includes("r9"));
    fs.writeFileSync(path.join(state, "say.json"), '{"level":"bad","text":"it crashed","data":{"job":"dead"}}');
    await W.check(id); // the server's own look
    await Promise.all(both);
    assert.match(said.join("\n"), /IT IS SO: job!=running\n[^]*bad: it crashed/);
    assert.match(said.join("\n"), /IT IS SO: ok became bad/);
  } finally { process.exitCode = exit; console.log = log; await S.remove(id); }
  assert.ok(!fs.existsSync(path.join(user, ".claude/skills/mnm-mod-waited")));
});

test("a mod says what it needs: MnM asks for the key, waits with its commands, and gives them that key and no other", async () => {
  const id = "needy", exit = process.exitCode, KEY = "onlyForThisTest42";
  const needs = [{ key: "SHOP_KEY", why: "Reads the shop", url: "https://example.com/keys" }, { cli: "no-such-command-here", why: "Nicer", install: "npm i -g it", optional: true }, { mcp: "shop", why: "Tools for agents" }];
  for (const [bad, why] of [[[{ key: "PATH", why: "x" }], /name of a key/], [[{ key: "MNM_X", why: "x" }], /name of a key/], [[{ cli: "a;b", why: "x" }], /plain name/], [[{ cli: "a", mcp: "b", why: "x" }], /one of/], [[{ cli: "a" }], /why/], [[{ key: "A_KEY", why: "x", url: "http://a.b" }], /https/], ["x", /list/]]) assert.throws(() => readMod(good({ needs: bad })), why);
  const dir = good({ id, needs, skill: undefined }, { "watch.mjs": 'console.log(JSON.stringify({ level: "ok", text: `got ${process.env.SHOP_KEY}, ${process.env.OTHER_KEY}` }))' });
  const row = () => S.list().find((m) => m.id === id);
  K.keep({ name: "OTHER_KEY", value: "another-one-1" });
  try {
    await S.offer(dir);
    assert.deepEqual(K.asks(), [], "nothing is asked before the user wants the mod");
    await S.install(id);
    assert.deepEqual(K.asks().map((a) => [a.name, a.why, a.by, a.url]), [["SHOP_KEY", "Reads the shop", "Tester", "https://example.com/keys"]]);
    await W.check(id);
    assert.deepEqual([row().status.level, row().status.text], ["warn", "It needs your key SHOP_KEY: add it under ⋯ > Keys"]);
    assert.deepEqual(await W.act(id, "stop"), { ok: false, text: "It needs your key SHOP_KEY: add it under ⋯ > Keys" });
    const stop = W.watchMods({ every: 50 });
    try {
      await new Promise((r) => setTimeout(r, 300));
      K.keep({ name: "SHOP_KEY", value: KEY });
      await until(() => row().status?.level === "ok");
    } finally { stop(); }
    assert.equal(row().status.text, "got [key], undefined");
    assert.deepEqual(row().needs.map((n) => [n.kind, n.name, n.have]), [["key", "SHOP_KEY", true], ["cli", "no-such-command-here", false], ["mcp", "shop", false]]);
    fs.writeFileSync(path.join(user, ".codex/config.toml"), '[mcp_servers.my-shop]\ncommand = "x"\n');
    assert.equal(row().needs[2].have, true);
    const text = fs.readFileSync(path.join(user, ".claude/skills/mnm-mod-needy/SKILL.md"), "utf8");
    assert.match(text, /Needs the user's key SHOP_KEY \(Reads the shop\)\..*keys run SHOP_KEY -- <command>[^]*Better with the command no-such-command-here.*only with the user's yes: `npm i -g it`/);
    K.forget("SHOP_KEY");
    S.needKeys(id);
    assert.equal(K.asks().length, 1);
  } finally { process.exitCode = exit; K.drop("SHOP_KEY"); await S.remove(id); fs.rmSync(path.join(user, ".codex/config.toml"), { force: true }); }
});
