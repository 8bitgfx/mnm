// The approver inside a run: a yes brings MnM's own command to the Lead, a no goes on without, and only what is the user's is asked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { project, sized, swarm } from "./fake-swarm.mjs";

const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
globalThis.fetch = async (url) => {
  const u = String(url), said = u.includes("osv.dev") ? {} : u.includes("/-/v1/search") ? { objects: [] } : u.includes("last-week/goodtool") ? { package: "goodtool", downloads: 50000 } : u.includes("last-week/") ? { x: null }
    : u.endsWith("registry.npmjs.org/goodtool") ? { name: "goodtool", time: { created: ago(900), "1.2.3": ago(60) }, versions: { "1.2.3": { license: "MIT", description: "Tests." } } } : null;
  if (!said) throw new TypeError("fetch failed");
  return new Response(JSON.stringify(said));
};
const tool = { name: "goodtool", url: "https://www.npmjs.com/package/goodtool", why: "It saves days.", registry: "npm", package: "goodtool", version: "1.2.3", as: "dev" };
const YES = { what: "A library that generates inputs for property tests.", adds: "It shrinks failing inputs, which nothing in this project does.", worst: "It could run code inside the test process here.", needs: [], fact: 2, reason: "It is used 50,000 times a week and no name is close.", verdict: "allow" };
const run = (approve, answers = {}, o = {}) => swarm({ ...sized("normal"), look: () => ({ found: [], tools: [tool] }), approve }, answers, o);
const settle = (r) => r.t3.seen.find((s) => s.name === "settle").brief;
const QUESTION = "goodtool 1.2.3 would really help here. It saves days. Can we download and use it? https://www.npmjs.com/package/goodtool";

test("a yes needs no person: the Lead gets MnM's own command, the log and the result say who allowed it, and it isn't judged twice", async () => {
  let looks = 0;
  const dir = project(), yes = () => { looks++; return YES; }, r = await run(yes, {}, { dir, replay: true });
  assert.equal(r.out.ok, true, JSON.stringify(r.out));
  assert.match(settle(r), /Use goodtool 1\.2\.3 .*exactly this command and no other: npm install --save-dev --save-exact --ignore-scripts goodtool@1\.2\.3/);
  assert.equal(r.events.some((e) => e.type === "question" && /^tool/.test(e.wait)), false);
  const e = r.events.filter((x) => x.type === "approval");
  assert.equal(e.length, 1); assert.match(e[0].plain, /^\S+ allowed goodtool 1\.2\.3: It is used 50,000/);
  assert.ok(r.out.notes.includes(e[0].plain));
  const seen = r.t3.seen.find((s) => s.name === "approve tool 1"), helper = r.t3.seen.find((s) => s.name === "look up");
  assert.equal(seen.title, "Approver"); assert.notEqual(seen.model.instanceId, helper.model.instanceId, "another company's than the one that asks");
  await run(yes, {}, { dir });
  assert.equal(looks, 1);
});

test("a no goes on without it, and the Lead hears why", async () => {
  const r = await run(() => ({ ...YES, verdict: "deny", reason: "The project can do this with node:test already." }));
  assert.equal(r.out.ok, true);
  assert.match(settle(r), /Not allowed: goodtool 1\.2\.3[^\n]*The project can do this with node:test/); assert.doesNotMatch(settle(r), /Use goodtool/);
  assert.equal(r.events.some((e) => e.type === "question" && /^tool/.test(e.wait)), false);
});

test("what is the user's to give is asked, as before", async () => {
  const account = () => ({ ...YES, needs: ["account"] }), yes = await run(account, { [QUESTION]: "Yes, use it" });
  assert.match(settle(yes), /Use goodtool .*The user allowed/);
  assert.match(yes.events.find((e) => e.type === "question" && e.wait === "tool 1").context, /account/);
  assert.doesNotMatch(settle(await run(account)), /Use goodtool/, "no answer is a no");
  const failed = await run(() => { throw new Error("limit reached"); }, { [QUESTION]: "Yes, use it" });
  assert.match(settle(failed), /Use goodtool .*The user allowed/);
});

test("a lazy answer is asked for again in the same thread", async () => {
  let n = 0;
  const r = await run(() => (n++ ? YES : { ...YES, worst: "None." }));
  const [a, b] = r.t3.seen.filter((s) => s.name.startsWith("approve tool 1"));
  assert.equal(a.thread, b.thread); assert.match(b.brief, /worst is not answered/); assert.match(settle(r), /Use goodtool/);
});
