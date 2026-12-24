// Models on the user's own computer: found in OpenCode's settings, used for the plain words when one is on, and for any role they are named for.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { after, test } from "node:test";
import { localProviders } from "../mnm/models/local.mjs";
import { priceOf } from "../mnm/reports/spend.mjs";
import { runOptions } from "../app/server.mjs";
import { swarm, write } from "./fake-swarm.mjs";
import { folder } from "./helpers.mjs";

const dir = folder({}), caches = process.env.MNM_T3_CACHES, server = http.createServer((q, r) => r.end("{}"));
after(() => { server.close(); process.env.MNM_T3_CACHES = caches; });
process.env.XDG_CONFIG_HOME = dir;
const set = (url) => write(dir, "opencode/opencode.jsonc", `{\n  // mine\n  "providers": { "llamacpp": { "settings": { "baseURL": "${url}" } }, "far": { "settings": { "baseURL": "https://example.com/v1" } }, },\n}`);

test("the local model writes the plain words when it is on, others do when it is off, and it works where the user named it", async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/v1`;
  set(url); assert.equal(localProviders().llamacpp, url); assert.equal(localProviders().far, undefined); assert.match(localProviders().ollama, /:11434/);
  // T3 Code's own list, with the model in it as OpenCode names it.
  const all = folder({}); fs.cpSync(caches, all, { recursive: true });
  write(all, "opencode.json", JSON.stringify({ instanceId: "opencode", driver: "opencode", enabled: true, status: "ready", models: [{ slug: "llamacpp/deepseek-mini", name: "Mini" }] }));
  process.env.MNM_T3_CACHES = all;
  const said = { answer: "It adds numbers.", why: [], sure: "Tested." }, run = (more) => swarm({ explain: () => said }, { "Round?": "You decide" }, { config: { simple: "always", freeModels: true, ...more } });
  const by = (t3, name) => t3.seen.filter((s) => s.name.startsWith("explain") === name).map((s) => s.model?.model);
  const on = await run();
  assert.deepEqual(by(on.t3, true), ["llamacpp/deepseek-mini"]);
  assert.ok(!by(on.t3, false).includes("llamacpp/deepseek-mini"), "not for work nobody named it for, though \"*deepseek*\" fits");
  // Named for a role, it does that role's work too, and costs nothing.
  const named = await run({ roles: { worker: ["llamacpp/deepseek-mini"], explainer: ["claude-sonnet-5-5"] } });
  assert.equal(named.out.ok, true, JSON.stringify(named.out));
  assert.equal(named.t3.seen.find((s) => s.name.startsWith("1-core")).model.model, "llamacpp/deepseek-mini");
  assert.deepEqual(by(named.t3, true), ["claude-sonnet-5-5"], "and the Explainer is who the user picked");
  assert.equal(priceOf("opencode:llamacpp/deepseek-mini").output_cost_per_token, 0);
  set("http://127.0.0.1:9/v1");
  await assert.rejects(runOptions({ mode: "build", roles: { worker: ["llamacpp/deepseek-mini"] } }), /Mini on your computer is switched off, and nobody else may do the work of the workers/);
  const off = await run();
  assert.equal(by(off.t3, true).length, 1); assert.notEqual(by(off.t3, true)[0], "llamacpp/deepseek-mini");
});
