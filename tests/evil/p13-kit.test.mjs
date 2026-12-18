import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { folder, fresh, hold, KEYS, load, node, ROOT, sleep, sleepers, slotsIn } from "./help.mjs";

const KIT = path.join(ROOT, "swarm", "mnm", "kit.mjs");
const env = { MNM_CHECKS: "1", MNM_SLOT_WAIT: "20", MNM_SLOT_COOLDOWN: "0", MNM_HEADROOM: "0" };
/** Writes what it sees to seen.json, prints one word and ends with the code it was given. */
const SHOW = `import fs from "node:fs"; import path from "node:path";
  const dir = path.join(process.env.MNM_HOME, "slots"); let owners = [];
  try { owners = fs.readdirSync(dir).map((f) => Number(fs.readFileSync(path.join(dir, f), "utf8"))); } catch {}
  fs.writeFileSync("seen.json", JSON.stringify({ owners, env: ${JSON.stringify(KEYS)}.map((k) => process.env[k]) }));
  console.log("hello"); process.exitCode = Number(process.argv[2] ?? 0);`;

// P13: "a builder command waits while MNM_CHECKS=1 and a slot is held, receives capped runner env vars ... without altering stdout formatting"
test("P13 kit run waits for its turn, caps the runners and prints what it always did", { timeout: 60000 }, () => fresh({ ...env, MNM_RUNNER_WORKERS: "3" }, async (home) => {
  const { inTurn } = await load("slots"), dir = folder({ "show.mjs": SHOW }), seen = path.join(dir, "seen.json");
  const release = await hold(inTurn), run = node([KIT, "run", "--", "node", "show.mjs"], { cwd: dir });
  await sleep(900);
  const early = fs.existsSync(seen);
  await release();
  const r = await run, saw = JSON.parse(fs.readFileSync(seen, "utf8"));
  assert.equal(early, false, "it ran while another job had the only place");
  assert.deepEqual([r.code, r.out], [0, "hello\n[exit 0]\n"]);
  assert.equal(saw.owners.length, 1);
  assert.notEqual(saw.owners[0], process.pid, "the place is its own");
  assert.deepEqual(saw.env, Array(8).fill("3"));
  const bad = await node([KIT, "run", "--", "node", "show.mjs", "7"], { cwd: dir });
  assert.deepEqual([bad.code, bad.out], [1, "hello\n[exit 7]\n"]);
  assert.deepEqual(slotsIn(home), []);
}));

// P13: "and caps direct node --test concurrency"
test("P13 kit run takes test files one by one with one worker", { timeout: 60000 }, () => fresh({ ...env, MNM_RUNNER_WORKERS: "1" }, async () => {
  const { dir, files, order } = sleepers();
  const r = await node([KIT, "run", "--", "node", "--test", ...files], { cwd: dir });
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(order(), "sesese");
}));

// P13: "the kit helper description, gate(), and worker rules instruct builders to run checks and installs through `kit run -- <command>`"
// Contract: the helper is "for checks, package installs, or commands that print a lot, and waits its turn"; HELP notes "that it waits its turn and caps runner workers".
test("P13 builders are told to run checks and installs that way", () => fresh({}, async () => {
  const B = await load("briefs"), RUN = /\bkit\b[^\n]*\brun -- /;
  const helper = B.kit("kit.mjs", [], "r1", "aaaaaa").split("\n").find((l) => l.includes("run -- <command>")) ?? "";
  assert.match(helper, /install/i); assert.match(helper, /check/i); assert.match(helper, /\bturn\b/i);
  const gate = B.gate([{ name: "test", cmd: "npm run test" }]);
  assert.match(gate, RUN); assert.match(gate, /npm run test/);
  assert.equal(B.gate([]), "");
  const worker = B.worker({ goal: "G", task: { instructions: "I", files: ["a.js"] }, contract: { text: "C", rest: [] } });
  assert.match(worker, RUN); assert.match(worker, /install/i);
  const help = (await node([KIT])).out;
  assert.match(help, /\bturn\b/i); assert.match(help, /worker/i);
}));

// P13: "without modifying the Questioner's section". The number is that of his words before this feature.
test("P13 the Questioner says exactly what he said before", async () => {
  await load("cap"); // new with this feature
  const B = await load("briefs");
  const words = [B.questioner("G", true), B.questioner("G", false), B.why({ answer: "A", taps: true }), B.why({ answer: "A", last: true }),
    B.examine({ goal: "G", draft: { a: 1 }, plan: true, fresh: true }), B.examine({ goal: "G", draft: { a: 1 }, open: true })];
  assert.equal(crypto.createHash("sha256").update(JSON.stringify(words).replaceAll("\\r\\n", "\\n")).digest("hex"), "41055754e4f5d1670b4c6476aa934720570fdad87d472547f3c37aee40ff5cd4");
});
