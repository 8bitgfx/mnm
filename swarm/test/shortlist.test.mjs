// Picking a model by what a job needs, without the network, and faster modes only where the user allows them.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSettings, DEFAULTS, merge, speedCap } from "../mnm/basics/config.mjs";
import { parseAA } from "../mnm/models/benchmarks.mjs";
import { speedsOf } from "../mnm/models/providers.mjs";
import { choose, rank, TOP, weighOf, weightsFor } from "../mnm/models/router.mjs";
import { benchmarks, loadBenchmarks } from "../mnm/models/scores.mjs";
import { parse } from "../mnm/models/shortlist.mjs";
import { folder, model } from "./helpers.mjs";

const NOW = Date.parse("2026-12-15T12:00:00Z"), DAY = 86400000;
const row = (name, m) => [name.toLowerCase().replace(/\W/g, ""), { name, m: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { "": v }])) }];
const aa = Object.fromEntries([
  row("Strong One", { eng: 60, intel: 60, arenaCode: 1600, legal: 20, tps: 40, costTask: 8 }),
  row("Cheap One", { eng: 45, intel: 45, arenaCode: 1480, legal: 60, tps: 250, costTask: 0.3 }),
  ...[1, 2, 3, 4, 5, 6].map((i) => row(`Filler ${i}`, { eng: 10 + i * 5, intel: 10 + i * 5, arenaCode: 1200 + i * 30, legal: i * 8, tps: 60, costTask: 2 })),
]);
const config = merge(DEFAULTS, { roles: { council: ["*one"], manager: ["*one"], worker: ["*one"] } });
const two = () => [model("a:strong-one", 90), model("b:cheap-one", 90)];
const first = (o) => rank({ role: "manager", need: "worker/medium", config, models: two(), aa, record: {}, ...o })[0].model;

test("what a job needs changes who is first, and saying nothing changes nothing", () => {
  assert.equal(first({ weigh: { smart: 5, fast: 1, cheap: 1 } }), "strong-one");
  assert.equal(first({ weigh: { smart: 1, fast: 5, cheap: 5 } }), "cheap-one");
  assert.equal(weighOf({ smart: 3, fast: 3, cheap: 3, focus: [] }), null);
  assert.deepEqual(weighOf({ smart: 99, fast: "x", focus: ["coding", "coding", "magic", "constructor"] }), { smart: 5, fast: 3, cheap: 3, focus: ["coding"] }, "an AI's odd answer can do no harm");
  const w = weightsFor("worker/easy", weighOf({ smart: 5, fast: 1, cheap: 1 }));
  assert.ok(Math.abs(w.quality + w.speed + w.cost - 1) < 1e-9);
});

test("the run's own weights count until a job has its own, and never make judging cheap", () => {
  const cheap = { ...config, weigh: { smart: 1, fast: 5, cheap: 5 } };
  assert.equal(first({ config: cheap }), "cheap-one");
  assert.equal(first({ config: cheap, weigh: { smart: 5, fast: 1, cheap: 1 } }), "strong-one");
  assert.equal(rank({ role: "council", config: cheap, models: two(), aa, record: {} })[0].model, "strong-one");
});

test("a focus brings in the scores the job hangs on, also for the council", () => {
  const of = (weigh) => rank({ role: "council", config, models: two(), aa, record: {}, weigh }).find((r) => r.model === "cheap-one");
  assert.ok(!of().evidence.some((e) => e.metric === "legal"));
  assert.ok(of({ focus: ["legal"] }).evidence.some((e) => e.metric === "legal"));
  assert.ok(of({ focus: ["legal"] }).parts.quality > of().parts.quality);
  const rows = parseAA({ data: [{ name: "X", evaluations: { artificial_analysis_legal_index: 41, artificial_analysis_economics_index: null } }] });
  assert.deepEqual(rows.x.m, { legal: { "": 41 } });
});

test("an AI may take any of the best five, and nobody after them", () => {
  const models = ["a", "b", "c", "d", "e", "f"].map((x) => model(`${x}:${x}-one`, 90)), rows = rank({ role: "worker", config, models, record: {} });
  assert.equal(choose(rows, rows[TOP - 1].id).honoured, true);
  assert.equal(choose(rows, rows[TOP].id).honoured, false);
});

test("scores are asked for once a day or on request, and a pick never waits for the network", async () => {
  process.env.MNM_HOME = folder({});
  let asked = 0;
  const body = { data: [{ name: "Model A", evaluations: { artificial_analysis_intelligence_index: 50 } }] };
  const fetcher = async (url) => (url.includes("artificialanalysis") ? (asked++, { ok: true, json: async () => body }) : { ok: false, status: 500 });
  const at = (now, more = {}) => loadBenchmarks({ key: "k", fetcher, now, ...more });
  await at(NOW); await at(NOW + DAY / 2);
  assert.equal(asked, 1);
  await at(NOW + DAY / 2, { fresh: true });
  assert.equal(asked, 2);
  await at(NOW + 2 * DAY);
  assert.equal(asked, 3);
  // A copy that an older MnM read in another way is no good, however new it is.
  const file = path.join(process.env.MNM_HOME, "benchmarks.json"), { sources } = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify({ sources: { ...sources, aa: { at: sources.aa.at, rows: sources.aa.rows } } }));
  await at(NOW + 2 * DAY);
  assert.equal(asked, 4);
  // Much too old, and the network hangs: the old copy is there at once.
  const rows = await benchmarks({ key: "k", now: NOW + 60 * DAY, fetcher: () => new Promise(() => {}) });
  assert.equal(rows.modela.m.intel[""], 50);
  assert.equal(await benchmarks({ key: "k", now: NOW + 60 * DAY, fetcher }), rows, "read and joined once, not for every pick");
});

const claude = [{ id: "effort", type: "select", options: [] }, { id: "fastMode", type: "boolean" }];
const codex = [{ id: "serviceTier", type: "select", options: [{ id: "default", label: "Standard" }, { id: "priority", label: "Fast" }, { id: "ultrafast", label: "Ultrafast" }] }];

test("faster modes are read as T3 Code offers them", () => {
  assert.deepEqual(speedsOf(claude), { speeds: [{ speed: "fast", option: { id: "fastMode", value: true } }], normal: null });
  const { speeds, normal } = speedsOf(codex);
  assert.deepEqual(speeds.map((s) => [s.speed, s.option.value]), [["fast", "priority"], ["ultrafast", "ultrafast"]]);
  assert.deepEqual(normal, { id: "serviceTier", value: "default" });
});

test("a faster mode is off until allowed, and the lower limit of provider and role counts", () => {
  const pick = (speed, { left = 90, ...o } = {}) => choose(rank({ role: "manager", config: merge(config, { speed }), models: [{ ...model("codex:strong-one", left), ...speedsOf(codex) }], aa, record: {}, ...o }));
  const tier = (c) => c.model.options.find((x) => x.id === "serviceTier").value;
  assert.equal(tier(pick({})), "default", "said out loud: Codex may have another default");
  assert.equal(tier(pick({ roles: { manager: "ultrafast" } })), "default", "a role alone allows nothing");
  assert.equal(tier(pick({ providers: { codex: "ultrafast" } })), "ultrafast");
  assert.equal(tier(pick({ providers: { codex: "fast" }, roles: { manager: "ultrafast" } })), "priority");
  assert.equal(tier(pick({ providers: { codex: "ultrafast" }, roles: { manager: "superfast" } })), "priority", "no superfast here, so the next lower");
  assert.equal(tier(pick({ providers: { codex: "ultrafast" }, roles: { manager: "off" } })), "default");
  assert.equal(tier(pick({ providers: { other: "ultrafast" } })), "default");
  assert.equal(tier(pick({ providers: { codex: "ultrafast" } }, { left: 25 })), "default", "little of the limit is left");
  // Whoever builds is a worker, also a manager's model.
  assert.equal(tier(pick({ providers: { codex: "ultrafast" }, roles: { worker: "off" } }, { need: "worker/hard" })), "default");
  assert.equal(speedCap(DEFAULTS, "codex", "council"), "off");
  assert.throws(() => checkSettings({ speed: { providers: { codex: "warp" } } }), /speed\.providers/);
  assert.throws(() => checkSettings({ speed: { roles: { boss: "fast" } } }), /Unknown setting/);
  checkSettings({ speed: { providers: { codex: "fast" }, roles: { worker: "off" } } });
});

test("kit models takes only what it knows", () => {
  assert.deepEqual(parse(["--for", "hard", "--smart", "5", "--focus", "coding,legal"]), { kind: "hard", weigh: { smart: 5, focus: ["coding", "legal"] } });
  for (const bad of [["--for", "boss"], ["--smart", "9"], ["--focus", "magic"], ["--smart"]]) assert.throws(() => parse(bad), /models --for/);
});
