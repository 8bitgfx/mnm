// The user's own keys: names, saving, asking, and that a command gets one without anybody seeing it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { folder } from "./helpers.mjs";

const HOME = process.env.MNM_HOME = folder({}), CLI = path.join(import.meta.dirname, "../cli.mjs");
delete process.env.HF_TOKEN;
const K = await import("../mnm/basics/mykeys.mjs"), { secrets } = await import("../mnm/tasks/private.mjs"), { createServer } = await import("../app/server.mjs");
const KEY = "hf_abcDEF123/456+789xyzQQ";
const everything = () => fs.readdirSync(HOME, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.name.endsWith(".txt")).map((f) => fs.readFileSync(path.join(f.parentPath, f.name), "latin1")).join("\n");
/** The command as an agent runs it: without a terminal. */
const cli = (args, input = "") => new Promise((done) => {
  const p = spawn(process.execPath, [CLI, "keys", ...args], { env: process.env, windowsHide: true });
  let out = "";
  p.stdout.on("data", (b) => { out += b; }); p.stderr.on("data", (b) => { out += b; });
  p.on("close", (code) => done({ code, out }));
  p.stdin.end(input);
});

test("a person's words become a name that programs know, and none that breaks a command", () => {
  assert.deepEqual(["my hf key", "Hugging Face", "HF_TOKEN", "openai api key", "Shop login", "runpod", "shopApi"].map(K.nameOf), ["HF_TOKEN", "HF_TOKEN", "HF_TOKEN", "OPENAI_API_KEY", "SHOP_LOGIN", "RUNPOD_API_KEY", "SHOP_API"]);
  for (const bad of ["", "?", "PATH", "node options", "MNM_CHAT_x", "ld preload", null]) assert.throws(() => K.nameOf(bad), undefined, String(bad));
});

test("saved for good, listed without its value, used by a command that can't show it", async () => {
  assert.equal(K.keep({ name: "hf", value: ` ${KEY}\n`, about: "Downloads models" }), "HF_TOKEN");
  const [k, ...more] = K.keys();
  assert.deepEqual([k.name, k.about, k.used, more], ["HF_TOKEN", "Downloads models", null, []]);
  assert.ok(!everything().includes(KEY), "in no file as it is");
  assert.ok(!(await cli([])).out.includes(KEY));

  const js = "const k=process.env.HF_TOKEN;console.log(k.length,k,Buffer.from(k).toString('base64'));console.error(encodeURIComponent(k));for(const c of k)process.stdout.write(c);process.exit(3)";
  const r = await cli(["run", "HF_TOKEN", "--", process.execPath, "-e", js]);
  assert.equal(r.code, 3, r.out);
  assert.match(r.out, new RegExp(`${KEY.length} \\[key\\] \\[key\\]`));
  assert.ok(![KEY, encodeURIComponent(KEY), Buffer.from(KEY).toString("base64").slice(0, 20)].some((v) => r.out.includes(v)), r.out);
  assert.ok(K.keys()[0].used);
  assert.match((await cli(["run", "NOT_THERE", "--", "echo", "x"])).out, /no key called NOT_THERE.*keys ask/s);
  assert.ok((await secrets(HOME)).includes(KEY), "and work that goes to others is searched for it");
});

test("pieces of a key in pieces of output are caught, and everything else comes through", () => {
  const m = K.mask(["secret-value"]), out = ["a sec", "ret-va", "lue b secr", "et c sec"].map((s) => m.add(Buffer.from(s))).join("") + m.end();
  assert.equal(out, "a [key] b secret c sec");
});

test("an agent can't replace or remove one, only add a new one", async () => {
  assert.match((await cli(["set", "HF_TOKEN"], "something-else")).out, /only the user replaces it/);
  assert.match((await cli(["remove", "HF_TOKEN"])).out, /Only the user removes/);
  assert.match((await cli(["set", "shop", "--about=The shop"], "shop-key-1\n")).out, /SAVED: SHOP/);
  assert.deepEqual(K.keys().map((k) => k.name), ["HF_TOKEN", "SHOP"]);
  K.forget("SHOP");
  assert.deepEqual(K.keys().map((k) => k.name), ["HF_TOKEN"]);
  assert.throws(() => K.keep({ name: "x1", value: "a\nb" }), /one line/);
});

test("an agent asks, the panel's answer reaches it, and the server never gives a value back", async () => {
  const server = createServer(), heard = [];
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/api`, stop = new AbortController();
  const post = async (what, body) => { const r = await fetch(`${url}/keys${what}`, { method: "POST", headers: { "X-MnM": "1", "Content-Type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, text: await r.text() }; };
  try {
    fetch(`${url}/stream`, { signal: stop.signal }).then(async (r) => { for await (const b of r.body) heard.push(Buffer.from(b).toString()); }).catch(() => {});
    assert.throws(() => K.askFor({ name: "runpod" }), /what the key is for/);
    const since = Date.now(), name = K.askFor({ name: "runpod", why: "Rents a\nGPU", url: "https://runpod.io/keys" });
    assert.throws(() => K.askFor({ name: "runpod", why: "x", url: "http://runpod.io" }), /https/);
    const got = JSON.parse(await (await fetch(`${url}/keys`)).text());
    assert.deepEqual(got.asks.map(({ at, ...a }) => a), [{ name: "RUNPOD_API_KEY", why: "Rents a GPU", by: "Your agent", url: "https://runpod.io/keys", had: false }]);
    assert.equal(await K.answered(name, since, 0), "waiting");
    const waits = K.answered(name, since, 20000, 50), r = await post("", { name, value: "rp-key-99887766" });
    assert.equal(r.status, 200);
    assert.ok(!r.text.includes("rp-key"));
    assert.equal(await waits, "saved");
    assert.deepEqual([K.asks(), K.keys().find((k) => k.name === name).about], [[], "Rents a GPU"]);

    const again = Date.now() + 1;
    await new Promise((ok) => setTimeout(ok, 5));
    K.askFor({ name: "wandb", why: "Charts" });
    assert.equal((await post("/no", { name: "WANDB_API_KEY" })).status, 200);
    assert.equal(await K.answered("WANDB_API_KEY", again, 1000), "no");
    assert.equal((await post("/no", { name: "../keys" })).status, 200, "and nothing else can be deleted that way");
    assert.ok(fs.existsSync(path.join(HOME, "keys.json")));
    assert.equal((await post("", { name: "x", value: "" })).status, 400);
    assert.equal((await post("/remove", { name })).status, 200);
    assert.equal((await post("/remove", { name })).status, 404);
    for (let i = 0; i < 40 && !heard.join("").includes('"keys":true'); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.match(heard.join(""), /"keys":true/);
  } finally { stop.abort(); server.closeAllConnections(); server.close(); }
});
