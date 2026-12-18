// P13: the Wildcard on the command line and in what the panel's server tells. T3 Code is a stand-in, and nothing goes over the network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { project, tmp } from "../../swarm/test/fake-swarm.mjs"; // gives this test a home and AIs of its own
import { read, ROOT } from "./help.mjs";

const sent = path.join(tmp, "sent.jsonl"), t3 = path.join(tmp, "t3.mjs"), quiet = path.join(tmp, "quiet.mjs");
fs.writeFileSync(t3, `import fs from "node:fs"; fs.appendFileSync(${JSON.stringify(sent)}, JSON.stringify(process.argv.slice(2)) + "\\n"); console.log('{"runId":"0123456789abcdef"}');\n`);
fs.writeFileSync(quiet, "globalThis.fetch = async () => { throw new Error('no network in tests'); };\n");
const cli = (...a) => spawnSync(process.execPath, ["--import", pathToFileURL(quiet).href, path.join(ROOT, "swarm/cli.mjs"), ...a], { encoding: "utf8", input: "", env: { ...process.env, MNM_T3: t3 } });
const settings = (o) => { fs.mkdirSync(process.env.MNM_HOME, { recursive: true }); fs.writeFileSync(path.join(process.env.MNM_HOME, "swarm.json"), JSON.stringify(o)); };

test("P13 --off wildcard and --off bold start a run without it, next to others, and change no setting", () => {
  // "supports --off wildcard and --off bold (both setting wildcard: false for one run)"
  settings({ workers: 3 });
  const dir = project();
  for (const [how, off, want] of [
    ["build", "wildcard", { wildcard: false }], ["build", "bold", { wildcard: false }], ["ask", "bold", { wildcard: false }],
    ["ask", "debate, bold,wildcard", { council: { debate: false }, wildcard: false }], ["build", "tests", { harshTests: false }],
  ]) {
    fs.rmSync(sent, { force: true });
    const r = cli(how, "Add numbers", "--project", dir, "--off", off);
    assert.equal(r.status, 0, `${how} --off ${off}: ${r.stderr}`);
    const start = fs.readFileSync(sent, "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((a) => a[0] === "workflow" && a[1] === "start");
    const { mode, ...options } = JSON.parse(start[start.indexOf("--input") + 1]).options;
    assert.deepEqual([mode, options], [how === "ask" ? "plan" : "build", want], off);
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(process.env.MNM_HOME, "swarm.json"), "utf8")), { workers: 3 });
  // "AGENTS.md: include `wildcard` in the `--off` options list"
  assert.match(read("AGENTS.md"), /--off [a-z,]*\bwildcard\b/);
});

test("P13 the list of models says who the Wildcard would be, at medium, and never somebody who isn't there", () => {
  // "lists Wildcard (thinks: medium) in mnm swarm models"
  const list = () => { const r = cli("models"); assert.equal(r.status, 0, r.stderr); return r.stdout.replace(/\r/g, "").split("\n\n").find((b) => /^\n*Wildcard\b/.test(b))?.trim().split("\n"); };
  settings({});
  const [title, first] = list() ?? [];
  assert.equal(title, "Wildcard (thinks: medium)"); assert.match(first, /^- google:gemini-4-neon: /);
  settings({ off: ["gemini-4-neon"] });
  const rest = list();
  assert.equal(rest[0], "Wildcard (thinks: medium)"); assert.match(rest[1], /^- claude:/); assert.doesNotMatch(rest.join("\n"), /neon/i);
});

test("P13 the panel's server says it too", async (t) => {
  // "swarm/server.mjs returns picks.wildcard from /api/models", "and medium effort (config.council?.effort?.wildcard ?? "medium")"
  const { startServer } = await import("../../swarm/server.mjs"), server = await startServer(0, { pollMs: 50 });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const picks = () => new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: server.address().port, path: "/api/models", headers: { "X-MnM": "1" } }, (res) => {
      let text = ""; res.on("data", (c) => (text += c)).on("end", () => { try { resolve(JSON.parse(text).picks); } catch (e) { reject(e); } });
    }).on("error", reject);
  });
  settings({});
  const all = await picks();
  assert.ok(all.council.length && all.hard, "the others are still there");
  assert.ok(all.wildcard?.some((m) => m.id === "google:gemini-4-neon"), JSON.stringify(all.wildcard));
  assert.ok(all.wildcard.every((m) => m.effort === "medium" && typeof m.score === "number" && m.why), JSON.stringify(all.wildcard));
  settings({ roles: { wildcard: ["claude-sonnet-5-5"] }, council: { effort: { wildcard: "high" } } });
  assert.deepEqual((await picks()).wildcard.map((m) => [m.id, m.effort]), [["claude:claude-sonnet-5-5", "high"]]);
});
