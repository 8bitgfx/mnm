// Whole runs: questions, the debate and the plan.
import assert from "node:assert/strict";
import { test } from "node:test";
import { git, project, script, sized, swarm, write } from "./fake-swarm.mjs";

test("open questions don't block planning, and only a different answer costs a second plan", async () => {
  let drafted; const draft = new Promise((r) => (drafted = r));
  const questioner = sized("small", [{ question: "Round?", choices: ["No", "Yes"] }, { question: "Big?", choices: ["No", "Yes"] }]);
  const lead = () => { drafted(); return script()({ name: "lead" }); };
  const settle = () => ({ ...script()({ name: "lead" }), rulings: [] });
  // This answer only comes once the plan is drafted. The other question is never answered.
  const { out, t3 } = await swarm({ questioner, lead, settle }, { "Round?": async () => { await draft; return "Yes"; } }, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  const s = t3.seen.find((x) => x.name === "settle");
  assert.equal(s.thread, "lead");
  assert.match(s.brief, /Round\? Yes/); assert.doesNotMatch(s.brief, /Big\?/);
});

test("a dispute is settled by the Lead with a reason, and the settled plan is what gets built", async () => {
  const plan = script()({ name: "lead" });
  const over = {
    questioner: sized("normal"),
    "stance Scout": () => ({ stances: [{ about: "add", stance: "dispute", text: "it must take strings" }, { about: "file", stance: "agree", text: "fine" }] }),
    settle: () => ({ ...plan, contract: "SETTLED", rulings: [{ n: 1, stance: "agree", text: "true, changed" }] }),
  };
  const { out, t3, events } = await swarm(over);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(t3.seen.find((s) => s.name === "stance Questioner").brief, /like Socrates/);
  assert.deepEqual(events.filter((e) => e.type === "debate").map((e) => [e.from, e.to, e.stance]), [["Scout", "Lead", "dispute"], ["Scout", "Lead", "agree"], ["Lead", "Scout", "agree"]]);
  assert.match(t3.seen.find((s) => s.name === "1-core add 0").brief, /SETTLED/);
  // Without a dispute the Lead isn't asked again, and an improvement joins the contract.
  const calm = await swarm({ ...over, "stance Scout": () => ({ stances: [{ about: "add", stance: "refine", text: "round to cents" }] }) });
  assert.ok(!calm.names.includes("settle"));
  // Whatever the Questioner calls it, his question goes to the Lead for an answer and never to the builders as an order.
  const asked = await swarm({ ...over, "stance Scout": () => ({ stances: [] }), "stance Questioner": () => ({ stances: [{ about: "add", stance: "refine", text: "What should happen with letters?" }] }) });
  assert.match(asked.t3.seen.find((s) => s.name === "settle").brief, /Questioner \(dispute\) on add: What should happen with letters\?/);
  assert.match(calm.t3.seen.find((s) => s.name === "breaker").brief, /round to cents/);
});

test("the Scout's find is downloaded only when the user says yes, and builders are told what already exists", async () => {
  const tool = (name) => ({ name, url: `https://example.com/${name}`, install: `npm i ${name}@1.0.0`, why: "It saves days." });
  const ask = (name) => `${name} would really help here. It saves days. Can we download and use it? https://example.com/${name}`;
  const over = { questioner: sized("normal"), scout: () => ({ found: [], tools: [tool("good"), tool("other")] }), settle: () => { const p = script()({ name: "lead" }); p.lanes[0].tasks[0].instructions = "write the sum of two numbers"; return { ...p, rulings: [] }; } };
  const dir = project();
  write(dir, "src/sum.js", "// Adds a list of numbers\nexport function sumList(xs) {\n  return xs.reduce((a, b) => a + b, 0);\n}\n");
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "sum");
  const { t3 } = await swarm(over, { [ask("good")]: "Yes, use it", [ask("other")]: "No, do without" }, { dir });
  const brief = (x) => t3.seen.find((s) => s.name === x).brief;
  assert.match(brief("settle"), /Use good .*npm i good@1\.0\.0/); assert.doesNotMatch(brief("settle"), /Use other/);
  assert.match(brief("1-core add 0"), /Already in the project[\s\S]*src\/sum\.js:2 export function sumList/);
  assert.match(brief("1-core add 0"), /kit\.mjs"[\s\S]*- run -- <command>/);
});
