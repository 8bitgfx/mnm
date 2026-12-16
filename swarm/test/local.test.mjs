// A model on the user's own computer: found in OpenCode's settings, used for the plain words when it is on, and for nothing else.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { after, test } from "node:test";
import { localProviders } from "../mnm/local.mjs";
import { swarm, write } from "./fake-swarm.mjs";
import { folder } from "./helpers.mjs";

const dir = folder({}), caches = process.env.MNM_T3_CACHES, server = http.createServer((q, r) => r.end("{}"));
after(() => { server.close(); process.env.MNM_T3_CACHES = caches; });
process.env.XDG_CONFIG_HOME = dir;
const set = (url) => write(dir, "opencode/opencode.jsonc", `{\n  // mine\n  "providers": { "llamacpp": { "settings": { "baseURL": "${url}" } }, "far": { "settings": { "baseURL": "https://example.com/v1" } }, },\n}`);

test("the local model writes the plain words when it is on, others do when it is off, and it never gets real work", async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/v1`;
  set(url); assert.deepEqual(localProviders(), { llamacpp: url });
  // T3 Code's own list, with the model in it as OpenCode names it.
  const all = folder({}); fs.cpSync(caches, all, { recursive: true });
  write(all, "opencode.json", JSON.stringify({ instanceId: "opencode", driver: "opencode", enabled: true, status: "ready", models: [{ slug: "llamacpp/deepseek-mini", name: "Mini" }] }));
  process.env.MNM_T3_CACHES = all;
  const said = { answer: "It adds numbers.", why: [], sure: "Tested." }, run = () => swarm({ explain: () => said }, { "Round?": "You decide" }, { config: { simple: true, freeModels: true } });
  const by = (t3, name) => t3.seen.filter((s) => s.name.startsWith("explain") === name).map((s) => s.model?.model);
  const on = await run();
  assert.deepEqual(by(on.t3, true), ["llamacpp/deepseek-mini"]);
  assert.ok(!by(on.t3, false).includes("llamacpp/deepseek-mini"), "only for the plain words, though the name fits the workers' list");
  set("http://127.0.0.1:9/v1");
  const off = await run();
  assert.equal(by(off.t3, true).length, 1); assert.notEqual(by(off.t3, true)[0], "llamacpp/deepseek-mini");
});
