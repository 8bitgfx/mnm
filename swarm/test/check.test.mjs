// `mnm swarm check`: who decides when, what counts as shown, what never leaves, where scripts run, and how the programs are started and read.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check, claimsIn, crew, quoted, run, say, verdictIn } from "../mnm/checks/check.mjs";
import { DEFAULTS } from "../mnm/basics/config.mjs";
import { askable, askDirect, onPath } from "../mnm/models/direct.mjs";
import { copy, gather, shown } from "../mnm/checks/material.mjs";
import { paused } from "../mnm/models/providers.mjs";
import { ability, runScript } from "../mnm/checks/sandbox.mjs";
import { dropKeys } from "../mnm/basics/scrub.mjs";
import { folder, withHome } from "./helpers.mjs";

const CLI = fileURLToPath(new URL("../cli.mjs", import.meta.url));
const git = (dir, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, encoding: "utf8" });
const project = (files) => { const d = folder(files); git(d, "init", "-q"); git(d, "add", "-A"); git(d, "commit", "-qm", "x"); return d; };
const cheap = { id: "claudeAgent:small", instanceId: "claudeAgent", model: "small" }, strong = { id: "claudeAgent:big", instanceId: "claudeAgent", model: "big" };
const team = { cheap: [cheap, cheap], strong };
const says = (verdict, more = {}) => ({ text: JSON.stringify({ verdict, answer: `it is ${verdict}`, quote: "", script: "", lang: "node", ...more }), in: 100, out: 10, usd: 0.5 });
/** Stand-ins: `first` and `second` answer the two looks of a checker (A or B), `judge` is the strong model. */
const stand = ({ first, second = first, judge }) => {
  const asked = [];
  return { asked, ask: async (m, prompt) => {
    asked.push({ m: m.model, prompt });
    const who = prompt.includes("Try hard to break it") ? "B" : "A";
    return m.model === "big" ? judge(prompt) : prompt.includes("# Your first view") ? second(who) : first(who);
  } };
};
const printed = (out, code = 0) => async () => ({ ran: true, code, out });

test("two that agree and ran something settle it; the strong one isn't asked", async () => {
  const root = project({ "a.js": "export const f = (x) => x * 2;\n" }), s = stand({ first: () => says("TRUE", { script: "console.log(1)" }) });
  const r = await check("f doubles", { root, paths: ["a.js"], team, ask: s.ask, run: printed("ok 1000 inputs"), langs: ["node"] });
  assert.equal(r.verdict, "TRUE");
  assert.ok(!s.asked.some((a) => a.m === "big"));
  assert.deepEqual(r.used["claudeAgent:small"], { calls: 4, in: 400, out: 40, usd: 2 });
  assert.match(say(r, "file"), /^TRUE: it is TRUE\n\[both agree/);
});

test("the strong one decides when they differ, when nobody ran anything, when a script failed, and when one breaks down", async () => {
  const root = project({ "a.js": "export const limit = 10;\n" }), judge = () => says("FALSE", { quote: "export const limit = 10;" }), code = { script: "x" };
  for (const [why, o, run = printed("fine")] of [
    ["differ", { first: (w) => says(w === "A" ? "TRUE" : "FALSE", code) }],
    ["words alone", { first: () => says("TRUE", { quote: "export const limit = 10;" }) }],
    ["a script that failed", { first: () => says("TRUE", code) }, printed("boom", 1)],
    ["a script that caught its own failure", { first: () => says("TRUE", code) }, printed("TypeError: f is not a function")],
    ["a script that printed nothing", { first: () => says("TRUE", code) }, printed("")],
    ["one gave no verdict", { first: (w) => (w === "A" ? { text: "I think so" } : says("TRUE", code)) }],
  ]) {
    const s = stand({ judge, ...o }), r = await check("the limit is 20", { root, paths: ["a.js"], team, ask: s.ask, run, langs: ["node"] });
    assert.equal(r.verdict, "FALSE", why);
    assert.equal(s.asked.filter((a) => a.m === "big").length, 1, why);
    assert.equal(r.quote, "export const limit = 10;", why);
  }
  const mute = stand({ first: (w) => says(w === "A" ? "TRUE" : "FALSE"), judge: () => says("TRUE") });
  assert.match((await check("the limit is 20", { root, paths: ["a.js"], team, ask: mute.ask, run: printed(""), langs: ["node"] })).by, /by reasoning alone/, "it says so when the strong one shows nothing either");
  const differ = stand({ first: (w) => says(w === "A" ? "TRUE" : "FALSE") });
  const alone = await check("the limit is 20", { root, paths: ["a.js"], team: { ...team, strong: null }, ask: differ.ask, langs: [] });
  assert.equal(alone.verdict, "UNCLEAR");
});

test("a claim nobody could judge is an error, not a verdict, and a limit is remembered", () => withHome({}, async () => {
  const root = project({ "a.js": "1\n" }), ask = async () => { throw new Error("You've hit your weekly limit"); };
  await assert.rejects(check("x", { root, paths: ["a.js"], team, ask, langs: [] }), /weekly limit/);
  assert.ok(paused().claudeAgent > Date.now());
}));

test("without a safe place for scripts nobody is asked for one", async () => {
  const root = project({ "a.js": "1\n" }), s = stand({ first: () => says("TRUE", { script: "x" }), judge: () => says("TRUE") });
  let ran = 0;
  await check("x", { root, paths: ["a.js"], team, ask: s.ask, run: async () => { ran++; }, langs: [] });
  assert.equal(ran, 0);
  assert.ok(s.asked.every((a) => !a.prompt.includes('"script": "<')));
});

test("a verdict is found between other words, with line breaks in its strings and braces in its script", () => {
  const v = verdictIn('Let me think {a: 1}.\n```json\n{"verdict": "false", "answer": "no,\nbecause", "script": "if (x) { y(\\"}\\"); }", "lang": "python"}\n```');
  assert.deepEqual(v, { verdict: "FALSE", answer: "no,\nbecause", quote: "", script: 'if (x) { y("}"); }', lang: "python" });
  assert.throws(() => verdictIn('{"answer": "yes"}'), /No verdict/);
});

test("a quote counts only when it is really there and isn't the claim itself", () => {
  assert.ok(quoted("limit  =\n10", ["const limit = 10;"]));
  assert.ok(!quoted("limit = 20", ["const limit = 10;"]));
  assert.ok(!quoted("the limit is 10", ["// the limit is 10"], "The limit is 10"));
  assert.ok(!quoted("= 10", ["const limit = 10;"]), "too short to say anything");
});

test("files that may hold a secret are left out, also behind a link, in a diff and in the copy", async (t) => {
  const root = project({ "src/a.js": "one\n", ".env": "KEY=1\n", "src/secrets.json": "{}", "deploy.pem": "x", "lib.js": "2\n" });
  try { fs.symlinkSync(path.join(root, ".env"), path.join(root, "notes.txt")); } catch { t.diagnostic("no links here"); }
  fs.writeFileSync(path.join(root, ".env"), "KEY=2\n");
  fs.writeFileSync(path.join(root, "src/a.js"), "two\n");
  const g = await gather(root, ["src", ...(fs.existsSync(path.join(root, "notes.txt")) ? ["notes.txt"] : [])], "HEAD");
  assert.deepEqual([...g.files.keys()], ["src/a.js"]);
  assert.ok(g.leftOut.includes(".env") && g.leftOut.includes("src/secrets.json"));
  assert.match(g.change, /\+two/);
  assert.doesNotMatch(g.change + shown(g), /KEY/);
  const to = folder({});
  await copy(g, to);
  assert.deepEqual(fs.readdirSync(to).sort(), ["lib.js", "src"]);
  await assert.rejects(gather(root, ["nope.js"]), /There is no/);
  await assert.rejects(gather(root, [], "--output=x"), /takes a commit/);
  const loose = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-loose-"));
  try { await assert.rejects(gather(loose, [], "HEAD"), /^Error: --diff needs a project in git/); } finally { fs.rmSync(loose, { recursive: true }); }
});

test("a change brings its new files along, and nothing of a submodule, an ignored file or a folder elsewhere", async (t) => {
  const inner = project({ "in.js": "1\n", ".env": "INNER=1\n" }), away = folder({ "note.js": "ELSEWHERE" });
  const root = project({ "a.js": "import './new.js';\n", ".gitignore": "local.js\n", "lib/note.js": "mine\n" });
  git(root, "-c", "protocol.file.allow=always", "submodule", "add", "-q", inner, "sub");
  git(root, "commit", "-qm", "sub");
  git(root, "config", "diff.submodule", "diff");
  for (const [f, text] of [["a.js", "import './new.js'; go();\n"], ["new.js", "NEW\n"], ["local.js", "OWN\n"], ["sub/.env", "INNER=2\n"], [".env.local", "MINE=1\n"]]) fs.writeFileSync(path.join(root, f), text);
  fs.rmSync(path.join(root, "lib"), { recursive: true });
  try { fs.symlinkSync(away, path.join(root, "lib"), "junction"); } catch { t.diagnostic("no links here"); }
  git(path.join(root, "sub"), "commit", "-q", "--allow-empty", "-m", "newer");
  const g = await gather(root, [], "HEAD"), text = shown(g), all = await gather(root, ["."]), to = folder({});
  assert.ok(g.files.has("a.js") && g.files.has("new.js"));
  assert.match(g.change, /New files, not in git yet: .*new\.js/);
  assert.match(g.change, /Changed too, but not shown[^\n]*sub/);
  await copy(g, to);
  for (const x of [text, shown(all)]) assert.doesNotMatch(x, /INNER|OWN|ELSEWHERE|MINE/);
  assert.ok(fs.existsSync(path.join(to, "new.js")));
  for (const f of ["local.js", "lib/note.js", "sub/.env", ".env.local"]) assert.ok(!fs.existsSync(path.join(to, f)), f);
});

test("names that may hold a secret", async () => {
  const bad = [".envrc", ".env-production", "prod.env", "auth.json", "app.keystore", "id_rsa", "db_password.txt"], good = ["env.js", "tokenizer.js", "author.json", "environment.ts", "monkey.js"];
  const g = await gather(folder(Object.fromEntries([...bad, ...good].map((f) => [f, "x"]))), ["."]);
  assert.deepEqual([...g.files.keys()].sort(), [...good].sort());
});

test("of a long file the part that the claim is about is shown, and what is missing is said", async () => {
  const lines = Array.from({ length: 4000 }, (_, i) => `const filler${i} = ${i};`);
  lines[2500] = "function evictOldest() { return 'here'; }";
  const root = project({ "long.js": lines.join("\n") }), text = shown(await gather(root, ["long.js"]), "evictOldest removes the oldest");
  assert.match(text, /2501: function evictOldest/);
  assert.match(text, /lines \d+ to \d+ not shown/);
  assert.ok(text.length < 40000);
});

test("keys go out of a prompt, code that only talks about tokens stays", () => {
  const code = "token = tokens.pop(); next_token: str", edge = (w) => `-----${w} RSA ${["PRIVATE", "KEY"].join(" ")}-----`;
  assert.equal(dropKeys(code), code);
  assert.equal(dropKeys(`a ${["ghp", "x1".repeat(12)].join("_")} b`), "a [removed] b");
  assert.equal(dropKeys(`k\n${edge("BEGIN")}\nabc\n${edge("END")}\nrest`), "k\n[removed]\nrest");
  assert.equal(dropKeys(`${edge("BEGIN").replace("KEY", "KEY BLOCK")}\n${"abcd".repeat(16)}\n${"abcd".repeat(16)}\nlast one`).includes("abcd"), false, "also one that was cut off");
  const reader = `if (text.startsWith("${edge("BEGIN")}")) read(text);\n# Next file\nmore`;
  assert.equal(dropKeys(reader), reader, "a program that reads keys isn't one");
});

test("a script reads the copy, and can't write, see the user's files or keys, or run for ever", async (t) => {
  if (!ability().langs.length) return t.skip("no sandbox here");
  process.env.MNM_TEST_MARK = "sesame";
  const dir = folder({ "a.mjs": "export const f = (x) => x * 2;" }), out = folder({ "mine.txt": "private" });
  const script = `import { f } from "./a.mjs"; import fs from "node:fs";
    const can = (g) => { try { g(); return true; } catch { return false; } };
    console.log(JSON.stringify({ f: f(4), write: can(() => fs.writeFileSync("x", "1")), other: can(() => fs.readFileSync(${JSON.stringify(path.join(out, "mine.txt"))})), mark: process.env.MNM_TEST_MARK ?? "none" }));`;
  const r = await runScript(script, dir, "node");
  delete process.env.MNM_TEST_MARK;
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(JSON.parse(r.out), { f: 8, write: false, other: false, mark: "none" });
  assert.ok(!fs.existsSync(path.join(dir, "x")));
  const slow = await runScript("for (;;);", dir, "node", { seconds: 1 });
  assert.equal(slow.code, null);
  assert.match(slow.out, /stopped after 1 s/);
});

/** Puts a stand-in for the program `name` in a folder: it prints `out` and keeps what it got. */
const program = (name, out, code = 0) => {
  const dir = folder({ "p.cjs": `const fs = require("fs"); fs.writeFileSync(__dirname + "/got.json", JSON.stringify({ args: process.argv.slice(2), cwd: fs.readdirSync("."), stdin: fs.readFileSync(0, "utf8") })); process.stdout.write(${JSON.stringify(out)}); process.exitCode = ${code};` });
  if (process.platform === "win32") fs.writeFileSync(path.join(dir, `${name}.cmd`), `@"${process.execPath}" "%~dp0p.cjs" %*\r\n`);
  else fs.writeFileSync(path.join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${dir}/p.cjs" "$@"\n`, { mode: 0o755 });
  return dir;
};
const withPath = async (dir, f) => {
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH"), old = process.env[key];
  process.env[key] = dir + path.delimiter + old;
  try { return await f(); } finally { process.env[key] = old; }
};

test("each program is started bare, and its answer, tokens and errors are read", async () => {
  const lines = (...xs) => xs.map((x) => JSON.stringify(x)).join("\n"), key = ["sk", "a".repeat(20)].join("-");
  for (const [instanceId, name, out, want] of [
    ["claudeAgent", "claude", JSON.stringify({ result: "hi", usage: { input_tokens: 2, cache_creation_input_tokens: 600, output_tokens: 5 }, total_cost_usd: 0.01 }), { text: "hi", in: 602, out: 5, usd: 0.01 }],
    ["codex", "codex", lines({ type: "item.completed", item: { type: "agent_message", text: "hi" } }, { type: "turn.completed", usage: { input_tokens: 9, output_tokens: 5 } }), { text: "hi", in: 9, out: 5, usd: 0 }],
    ["opencode", "opencode", lines({ type: "text", part: { text: "hi" } }, { type: "step_finish", part: { cost: 0.5, tokens: { input: 7, output: 3, reasoning: 2, cache: { read: 2, write: 0 } } } }), { text: "hi", in: 9, out: 5, usd: 0.5 }],
  ]) {
    const dir = program(name, out), m = { instanceId, model: "some/model-1", effort: "medium" };
    await withPath(dir, async () => {
      assert.ok(askable(m) && onPath(name).startsWith(dir));
      const { seconds, ...r } = await askDirect(m, `is "this" 100% so? ${key}`);
      assert.ok(seconds >= 0);
      assert.deepEqual(r, want, name);
      const got = JSON.parse(fs.readFileSync(path.join(dir, "got.json"), "utf8"));
      assert.equal(got.stdin, 'is "this" 100% so? [removed]');
      assert.deepEqual(got.cwd, [], "an empty folder");
      assert.ok(got.args.includes("some/model-1"));
      if (name === "claude") assert.equal(got.args[got.args.indexOf("--tools") + 1], "", "an empty argument arrives as one");
    });
  }
  await withPath(program("claude", JSON.stringify({ is_error: true, result: "You've hit your weekly limit" }), 1), () =>
    assert.rejects(askDirect({ instanceId: "claudeAgent", model: "m" }, "x"), /weekly limit/));
  assert.ok(!askable({ instanceId: "claude-work", model: "m" }), "a second account has its login elsewhere");
  assert.ok(!askable({ instanceId: "claudeAgent", model: 'm" & calc' }));
});

test("stopping the command ends the models it started and leaves no folder behind", { skip: process.platform === "win32" && "no signals there" }, async () => {
  const root = project({ "a.js": "1\n" }), tmp = folder({}), dir = folder({}), pids = path.join(dir, "pids");
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh\necho $$ >> "${pids}"\nexec sleep 60\n`, { mode: 0o755 });
  await withPath(dir, async () => {
    const p = spawn(process.execPath, [CLI, "check", "x", "a.js", "--project", root], { stdio: "ignore", env: { ...process.env, TMPDIR: tmp, MNM_HOME: folder({}), MNM_T3_CACHES: path.join(tmp, "none") } });
    const over = new Promise((r) => { p.on("close", r); }), started = () => (fs.existsSync(pids) ? fs.readFileSync(pids, "utf8").trim().split("\n") : []);
    // Two where scripts can run, one where they can't. A busy computer takes its time.
    for (let i = 0; i < 600 && started().length < (ability().langs.length ? 2 : 1); i++) await new Promise((r) => setTimeout(r, 50));
    const n = started().length;
    p.kill("SIGINT");
    assert.equal(await over, 130);
    assert.ok(n > 0, "it had started");
    await new Promise((r) => setTimeout(r, 200));
    for (const pid of started()) assert.throws(() => process.kill(Number(pid), 0), /ESRCH/);
    assert.deepEqual(fs.readdirSync(tmp).filter((f) => f.startsWith("mnm-")), []);
  });
});

test("a list of claims, each with files of its own", () => {
  assert.deepEqual(claimsIn('# mine\n1. A is so :: a.js "b c.js"\n\n- B is so\n'), [{ claim: "A is so", paths: ["a.js", "b c.js"] }, { claim: "B is so", paths: [] }]);
});

test("the command: a wrong file or option costs nothing, and a claim gets a verdict without T3 Code", async () => {
  const root = project({ "a.js": "export const limit = 10;\n" }), home = folder({});
  const answer = JSON.stringify({ result: JSON.stringify({ verdict: "TRUE", answer: "It is 10.", quote: "export const limit = 10;" }), usage: { input_tokens: 10, output_tokens: 5 }, total_cost_usd: 0 });
  await withPath(program("claude", answer), () => {
    const mnm = (...a) => spawnSync(process.execPath, [CLI, "check", ...a, "--project", root], { encoding: "utf8", env: { ...process.env, MNM_HOME: home, MNM_T3_CACHES: path.join(home, "none") } });
    assert.match(mnm("x", "nope.js").stderr, /There is no/);
    assert.match(mnm("x", "--dif").stderr, /no option --dif/);
    assert.match(mnm().stderr, /Say what to check/);
    const r = mnm("The limit is 10", "a.js");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^TRUE: It is 10\.\nRests on: export const limit = 10;\n\[decided by claude-sonnet; /);
    assert.equal(fs.readdirSync(path.join(home, "checks")).length, 1);
    fs.writeFileSync(path.join(root, "a.js"), "export const limit = 10; // new\n");
    const [d] = JSON.parse(mnm("The limit is 10", "--diff", "--json").stdout);
    assert.deepEqual([d.verdict, d.files], ["TRUE", ["a.js"]]);
  });
});

test("--models that matches nothing says so, and doesn't send the user to sign in", () => withHome({}, async () => {
  const bin = folder({ claude: "#!/bin/sh\n" });
  fs.chmodSync(path.join(bin, "claude"), 0o755);
  const before = { PATH: process.env.PATH, MNM_T3_CACHES: process.env.MNM_T3_CACHES };
  process.env.PATH = bin;
  process.env.MNM_T3_CACHES = folder({ "claudeAgent.json": { enabled: true, models: [{ slug: "claude-sonnet-5-5" }] } });
  try {
    await assert.rejects(crew({ ...DEFAULTS, only: ["sonet"] }), /none of your models matches "sonet".*claude-sonnet-5-5/);
    await assert.rejects(crew({ ...DEFAULTS, off: ["claude-*"] }), /switched off/);
  } finally { for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
}));

test("an empty claim is not sent to a model", () => withHome({}, async () => {
  for (const claim of ["", "  "]) await assert.rejects(run({ claims: [{ claim, paths: [] }], paths: [], root: folder({}), diff: null, notes: "", config: DEFAULTS }), /Say what to check/);
}));
