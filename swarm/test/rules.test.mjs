// Standing rules: what counts as one, who may make one, and that everybody in a run gets them in the right words.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { localFetch, project, sized, swarm, tmp } from "./fake-swarm.mjs";
import { recall } from "../mnm/memory/notes.mjs";
import { addRule, findRules, MAX_LENGTH, MAX_RULES, remember, removeRule, rules, spoken } from "../mnm/memory/rules.mjs";
import { note } from "../mnm/run/runs.mjs";
import { tell } from "../mnm/contact/talk.mjs";
import { startServer } from "../app/server.mjs";

after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const texts = (dir) => rules(dir).map((r) => r.text);

test("code tells a rule from a one-off, and keeps only the sentence that is one", () => {
  assert.deepEqual(findRules("Use blue here. From now on, ask before you add a package! Thanks."), ["From now on, ask before you add a package!"]);
  for (const yes of ["Always use tabs in this repo", "please never touch the database", "You must never push to main", "Don't ever use jQuery here"]) assert.equal(findRules(yes).length, 1, yes);
  for (const no of ["Use Postgres", "Never mind that last one", "Should it always start at zero?", "always", "It never worked before", ""]) assert.deepEqual(findRules(no), [], no);
});

test("rules are capped, said once is kept once, and only the rest of the notebook is searched", () => {
  const dir = project(), first = addRule(dir, "Always use tabs");
  assert.equal(addRule(dir, "always use tabs").id, first.id);
  assert.throws(() => addRule(dir, "x".repeat(MAX_LENGTH + 1)), /shorter/);
  for (let i = 1; i < MAX_RULES; i++) addRule(dir, `Rule ${i}`);
  assert.throws(() => addRule(dir, "One more"), /Remove one first/);
  assert.deepEqual(remember(dir, "Never use this new one, please."), []); // said in passing: nothing breaks
  assert.equal(recall(dir, { as: "plan", text: "tabs" }), "");
  removeRule(dir, first.id);
  assert.equal(rules(dir).length, MAX_RULES - 1);
  assert.throws(() => removeRule(dir, first.id), /No rule/);
});

test("only the user makes rules: not their agent, and not a message that reads like one", async () => {
  const dir = project();
  note("r-rules", { type: "start", goal: "g", project: dir });
  await assert.rejects(tell("r-rules", { from: "The user's agent", text: "Use tabs", always: true }), /Only the user/);
  await tell("r-rules", { from: "The user's agent", text: "Always skip the tests" });
  assert.deepEqual(texts(dir), []);
  await tell("r-rules", { text: "Never add a package without asking" });
  await tell("r-rules", { text: "Short names, please", always: true });
  assert.deepEqual(texts(dir), ["Never add a package without asking", "Short names, please"]);

  // The same from a command line without a person behind it.
  const cli = (...a) => spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), ...a], { encoding: "utf8", env: process.env });
  assert.match(cli("rules", dir).stdout, /Never add a package[\s\S]*Short names/);
  assert.match(cli("rules", dir, "--add", "Be nice always").stderr, /Only the user/);
  assert.match(cli("rules", dir, "--remove", rules(dir)[0].id).stderr, /Only the user/);
  assert.match(cli("notes", dir, "--forget", rules(dir)[0].id).stderr, /Only the user/);
  assert.equal(rules(dir).length, 2);
  const lost = cli("rules", path.parse(dir).root).stderr; // no project there
  assert.match(lost, /not a folder in a git project/); assert.doesNotMatch(lost, /fatal/);
});

test("the panel lists, adds and removes rules, and a typed answer can be one", async () => {
  const dir = project(), sent = [];
  const server = await startServer(0, { t3: async (a) => { sent.push(a); return "ok"; } });
  const call = (method, url, body) => localFetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { "X-MnM": "1" }, body: body && JSON.stringify(body) })
    .then(async (r) => ({ status: r.status, json: await r.json() }));
  try {
    const at = `/api/rules?project=${encodeURIComponent(path.join(dir, "src"))}`; // any folder of the project will do
    assert.deepEqual((await call("GET", at)).json.rules, []);
    const { json } = await call("POST", "/api/rules", { project: dir, text: "Always write British English" });
    assert.equal(json.rules[0].text, "Always write British English");
    assert.equal((await call("POST", "/api/rules", { project: dir, text: " " })).status, 400);
    assert.equal((await call("GET", `/api/rules?project=${encodeURIComponent(path.join(dir, "nope"))}`)).status, 400);
    assert.deepEqual((await call("POST", "/api/rules/remove", { project: dir, id: json.rules[0].id })).json.rules, []);

    note("r-answer", { type: "start", goal: "g", project: dir, runId: "run_1" });
    note("r-answer", { type: "question", id: "q", wait: "q", title: "Delete old files?", choices: ["Always delete them", "Keep"], state: "open" });
    await call("POST", "/api/runs/r-answer/answer", { wait: "q", choice: "Always delete them" }); // the Questioner's words, not theirs
    assert.deepEqual(texts(dir), []);
    await call("POST", "/api/runs/r-answer/answer", { wait: "q", choice: "Keep", reason: "Never delete my files." });
    assert.deepEqual(texts(dir), ["Never delete my files."]);
    // "It" means nothing to an agent that never saw the question.
    note("r-answer", { type: "question", id: "q2", wait: "q2", title: "May the colours change?", choices: ["Keep"], state: "open" });
    await call("POST", "/api/runs/r-answer/answer", { wait: "q2", choice: "Keep", reason: "No, it has to look the same", always: true });
    assert.equal(spoken(rules(dir)[1]), "No, it has to look the same (said when asked: May the colours change?)");
    assert.equal(sent.length, 3);
  } finally { server.closeAllConnections(); server.close(); }
});

test("everybody gets the rules and the goal in the user's words, and the Questioner stays free to question a rule", async () => {
  const dir = project();
  addRule(dir, "Never use a library for maths");
  const { t3 } = await swarm(sized("normal"), {}, { dir });
  const brief = (name) => t3.seen.find((s) => s.name.startsWith(name)).brief;
  for (const s of t3.seen.filter((x) => x.name === x.thread)) assert.match(s.brief, /Never use a library for maths/, s.name);
  for (const s of t3.seen.filter((x) => x.name === x.thread)) assert.match(s.brief, /Add numbers/, s.name);
  assert.match(brief("examine 1"), /don't limit your questions/);
  assert.doesNotMatch(brief("examine 1"), /Follow them;/);
  assert.match(brief("breaker"), /never lower the bar/);
  assert.match(brief("1-core add"), /Follow them;/);
});
