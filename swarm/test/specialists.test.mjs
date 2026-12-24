// Specialists and what a job is told about its surroundings: there when the job calls for it, gone when it doesn't.
import assert from "node:assert/strict";
import { test } from "node:test";
import { around, haves, named } from "../mnm/computer/around.mjs";
import { lens, METHODS, PATTERNS, retrievePatterns } from "../mnm/agents/patterns.mjs";
import { asOne, called, lookAs, recruit, weighAs } from "../mnm/agents/specialists.mjs";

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

const experts = [{ field: "Integer programming", eyes: "Is the relaxation tight, and is every bound valid?" }, { field: "browser layout", eyes: "Does it hold at 320 pixels?" }];

test("what the Dispatcher says is cut down to what code can use", () => {
  const c = called({ experts: [...experts, { field: "integer programming", eyes: "again" }, { field: " ", eyes: "x" }], methods: ["Murphys-Law", "tarot"], risks: ["None", "money sent twice", ...Array(5).fill(0).map((_, i) => `r${i}`)], uses: ["Docker", "warp drive"] }, ["computer", "docker"]);
  assert.deepEqual([c.experts.length, c.methods, c.risks, c.uses], [2, ["murphys-law"], ["money sent twice", "r0", "r1"], ["docker"]]);
  assert.deepEqual(called(null), { experts: [], methods: [], risks: [], uses: [] });
  for (const m of METHODS) assert.ok(PATTERNS.some((p) => p.id === m), m);
});

test("an expert gets the jobs that are about their field, whom the Lead names goes first, and what failed decides after that", () => {
  const layout = { files: ["src/page.js"], text: "Fix the layout of the page", experts }, race = "deadlock: a race condition, the lock is held by two writers at once";
  assert.equal(recruit(layout).id, "browser layout");
  assert.equal(recruit({ files: ["src/add.js"], text: "write add", experts }), null, "a job of another kind gets nobody");
  assert.equal(recruit({ files: [], text: "Write the programming guide for the application", experts }), null, "a word every field has says nothing");
  assert.match(asOne(recruit({ text: "write add", experts, named: "integer programming" })), /specialist for Integer programming\nIs the relaxation tight/);
  assert.match(asOne(recruit({ text: "write add", named: "Color science: Is it linear light?" })), /Color science\nIs it linear light\?/);
  assert.equal(recruit({ ...layout, was: "browser layout", problem: race }).id, "concurrency");
  assert.equal(recruit({ files: [], text: "write add", experts, problem: "the integer bound is violated" }).id, "Integer programming");
  assert.equal(recruit({ ...layout, was: "browser layout", problem: "expected 3, got 4" }), null, "it didn't help and the failure isn't about it");
});

test("the Checker looks with the experts' eyes and goes for the risks first, and picked methods are said once", () => {
  const text = lookAs({ text: "A SQL migration in one transaction", experts, risks: ["money sent twice"] });
  for (const x of [/relaxation tight/, /320 pixels/, /Worst if wrong here[^]*- money sent twice/]) assert.match(text, x);
  assert.doesNotMatch(text, /rows that exist/, "the fields code finds by words are for when nobody was named");
  assert.match(lens("plan", "Add a button", ["murphys-law"]), /Murphy's law: /);
  assert.equal(lens("tests", "retry the payment", ["murphys-law"]).match(/Murphy/g).length, 1);
});

test("the Dispatcher picks from what is here, and a job hears of it without naming it", async () => {
  process.env.MNM_PRESENCE = "here";
  const o = { has: (p) => p === "docker", found: () => [{ name: "meshy", kind: "mcp" }, { name: "drip@market", kind: "plugin" }, { name: "secret", kind: "mcp" }, { name: "t3-code", kind: "mcp" }], config: { context: { secret: false } }, machine: async () => "4 CPU threads, 8 GB memory. Nobody is using it now" };
  const h = await haves(o);
  assert.deepEqual(h, { names: ["computer", "docker", "meshy", "drip"], facts: ["To use here: docker, meshy, drip; computer: 4 CPU threads, 8 GB memory"] });
  const text = await around("write add", ".", { ...o, uses: ["computer", "docker", "meshy"], free: () => 1e12 });
  for (const x of [/4 CPU threads/, /Installed: docker/, /for it: meshy\./]) assert.match(text, x);
});
