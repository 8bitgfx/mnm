// One command over many cases: side by side, each result as it comes, and no result never looks like a pass.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { forCase, parse } from "../mnm/kit/each.mjs";
import { KIT } from "../mnm/kit/kit.mjs";
import { folder } from "./helpers.mjs";

const dir = folder({ "one.mjs": "const n = Number(process.argv[2]); console.log('score', n * 2); setTimeout(() => process.exit(n % 5 ? 0 : 3), Number(process.argv[3] ?? 0));\n", "a.json": "", "b.json": "" });
const env = { ...process.env, MNM_HOME: folder({}), MNM_CHECKS: "9", MNM_HEADROOM: "0", MNM_SLOT_COOLDOWN: "0", MNM_RUNNER_WORKERS: "4" };
const kit = (...a) => { const t = Date.now(), r = spawnSync(process.execPath, [KIT, ...a], { cwd: dir, env, encoding: "utf8", timeout: 60000 }); return { code: r.status, out: r.stdout + r.stderr, s: (Date.now() - t) / 1000 }; };

test("cases are words, a range or files, and stand where the command says", () => {
  assert.deepEqual(parse(["3..5", "x", "*.json", "--", "node", "a"], dir).cases, ["3", "4", "5", "x", "a.json", "b.json"]);
  assert.deepEqual(forCase(["node", "x", "--seed=CASE", "{}"], "$&"), ["node", "x", "--seed=$&", "$&"]);
  assert.deepEqual(forCase(["node", "x"], "7"), ["node", "x", "7"]);
  for (const bad of [["1..3"], ["--", "node"], ["*.nope", "--", "node"], ["--job", "2", "1", "--", "node"], ["1..9999", "--", "node"]]) assert.throws(() => parse(bad, dir), undefined, bad.join(" "));
});

test("side by side it takes a part of the time, and --alone goes one by one", (t) => {
  const all = kit("each", "1..4", "--", "node", "one.mjs", "CASE", "1500"), alone = kit("each", "--alone", "1..4", "--", "node", "one.mjs", "CASE", "1500");
  assert.equal(all.code, 0, all.out); assert.match(all.out, /ok +[\d.]+s 3: score 6/); assert.match(all.out, /4 of 4 ok, 0 failed[^]*\[exit 0/);
  assert.equal(alone.code, 0); assert.ok(alone.s > 6 && all.s < alone.s - 2, `${alone.s}s one by one, ${all.s}s side by side`);
  t.diagnostic(`4 cases of 1.5 s: ${alone.s}s one by one, ${all.s}s now`);
});

test("failures come in full, and what had no turn is named, not passed", () => {
  const bad = kit("each", "4", "5", "6", "--", "node", "one.mjs");
  assert.equal(bad.code, 1); assert.match(bad.out, /FAILED [\d.]+s 5[^]*--- 5 \(exit 3\)\nscore 10[^]*2 of 3 ok, 1 failed/);
  assert.match(kit("log", /kit log (\w+)/.exec(bad.out)[1], "6").out, /##### 6: exit 0/);
  const stopped = kit("each", "--jobs", "1", "--stop-after", "1", "5", "6", "7", "--", "node", "one.mjs");
  assert.equal(stopped.code, 1); assert.match(stopped.out, /NO RESULT, stopped after 1 failures: 6 7/);
  const late = kit("each", "--for", "0.05", "1", "2", "--jobs", "1", "--", "node", "one.mjs", "CASE", "20000");
  assert.equal(late.code, 1); assert.match(late.out, /CUT[^]*NO RESULT, the 0\.05 minutes were up: 1 2[^]*0 of 2 ok/);
});

test("kit long takes it too", () => { const r = kit("long", "each", "1..3", "--", "node", "one.mjs"); assert.equal(r.code, 0, r.out); assert.match(r.out, /3 of 3 ok/); });
