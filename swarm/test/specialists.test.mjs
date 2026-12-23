// Specialists and what a job is told about its surroundings: there when the job calls for it, gone when it doesn't.
import assert from "node:assert/strict";
import { test } from "node:test";
import { around, named } from "../mnm/computer/around.mjs";
import { lens, PATTERNS, retrievePatterns } from "../mnm/agents/patterns.mjs";
import { asOne, lookAs, recruit, weighAs } from "../mnm/agents/specialists.mjs";

test("the failure decides who comes next, and nobody comes without a reason", () => {
  const job = { files: ["src/login.ts"], text: "Check the password on the server, tokens expire" };
  assert.equal(recruit(job).id, "security");
  assert.equal(recruit({ ...job, was: "security", problem: "deadlock: two writers at once, the lock is never released, race condition" }).id, "concurrency");
  assert.equal(recruit({ ...job, was: "security", problem: "expected 3, got 4" }), null, "dismissed: it didn't help and the failure isn't about it");
  assert.equal(recruit({ ...job, was: "security", problem: "the password check allows injection" }).id, "security");
  assert.equal(recruit({ files: ["src/add.js"], text: "write add" }), null);
  assert.equal(asOne(null) + lookAs({ text: "write add" }), "");
  assert.match(lookAs({ text: "A SQL migration in one transaction, and a password reset with a jwt" }), /database and security|security and database/);
});

test("a specialist brings a fitting model, unless somebody chose what the job hangs on", () => {
  const f = recruit({ files: ["solver.py"], text: "a solver with an objective" });
  assert.deepEqual(weighAs(undefined, f), { smart: 3, fast: 3, cheap: 3, focus: ["reasoning"] });
  assert.deepEqual(weighAs({ smart: 5, focus: ["finance"] }, f), { smart: 5, focus: ["finance"] });
  assert.equal(weighAs(undefined, null), undefined);
});

test("surroundings: nothing for a plain job, and only what a job is about otherwise", async () => {
  const o = { has: (p) => p === "docker", found: () => [{ name: "roblox-studio", kind: "mcp" }, { name: "meshy", kind: "mcp" }, { name: "cubism-paint", kind: "skill" }], free: () => 1e12, machine: async () => "4 CPU threads" };
  process.env.MNM_PRESENCE = "here";
  assert.equal(await around("write add", ".", o), "");
  const text = await around("Train the model in docker, keep it in postgres, and show it in Roblox", ".", o);
  for (const x of [/4 CPU threads/, /Installed: docker\./, /Not installed: .*psql/, /roblox-studio/]) assert.match(text, x);
  assert.doesNotMatch(text, /meshy|cubism/);
  assert.equal(await around("show it in roblox", ".", { ...o, has: () => true, config: { context: { "roblox-studio": false } } }).then((t) => /roblox-studio/.test(t)), false);
  assert.match(await around("write add", ".", { ...o, free: () => 1e9 }), /0\.9 GB of disk/);
  assert.deepEqual(named(["claude-code-tools", "code"], "write code with tools"), []);
});

test("ways of thinking come only where they fit, and the Questioner's list isn't filled up", () => {
  assert.equal(lens("plan", "Add a button") + lens("judge", "expected 3, got 4") + lens("tests", "adds two numbers"), "");
  assert.match(lens("judge", "it fails sometimes"), /Bayes/); assert.match(lens("tests", "retry the payment"), /Murphy/); assert.match(lens("plan", "make it faster"), /Pareto/);
  assert.deepEqual(retrievePatterns("zzz"), []);
  assert.ok(!retrievePatterns("the domain is maintained").some((p) => p.id === "impossibility-bound"), "a tag inside another word is no match");
  assert.equal(new Set(PATTERNS.map((p) => p.id)).size, PATTERNS.length);
});
