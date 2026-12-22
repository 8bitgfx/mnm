// Who a run says will come, so the panel can seat them early, and questions to the user: only theirs to decide, and standing on their own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, LEVELS, merge } from "../mnm/config.mjs";
import { notComing, expected } from "../mnm/team.mjs";
import { mayAsk } from "../mnm/userask.mjs";
import { sized, swarm } from "./fake-swarm.mjs";

const as = (o) => merge(DEFAULTS, o);

test("the team a run expects follows its settings, and a small job lets some of them go", () => {
  assert.deepEqual(expected(as({ mode: "plan" })), ["Questioner", "Aristotle", "Dispatcher", "Lead", "Wildcard", "Scout", "Librarian", "Referee"]);
  assert.deepEqual(expected(as({ mode: "build" })), ["Questioner", "Dispatcher", "Lead", "Wildcard", "Scout", "Librarian", "Harsh test writer", "Reviewer", "Referee"]);
  assert.deepEqual(expected(as({ mode: "build", straight: true })), ["Lead", "Harsh test writer", "Reviewer"]);
  assert.deepEqual(expected(as({ mode: "build", harshTests: false, review: false })), ["Questioner", "Dispatcher", "Lead", "Wildcard", "Scout", "Librarian"]);
  assert.deepEqual(expected(as({ mode: "build", wildcard: false })), ["Questioner", "Dispatcher", "Lead", "Scout", "Librarian", "Harsh test writer", "Reviewer", "Referee"]);
  assert.deepEqual(expected(as({ mode: "build", size: "small", ask: false })), ["Questioner", "Dispatcher", "Lead", "Wildcard", "Reviewer"], "a small job set by hand still has the Dispatcher pick how hard to think, when that is on Auto");
  assert.deepEqual(expected(as({ mode: "build", size: "small", ask: false, effort: LEVELS.high })), ["Questioner", "Lead", "Wildcard", "Reviewer"], "a small job with size and level set by hand: no Dispatcher, no Scout, one reviewer");
  assert.ok(expected(as({ mode: "build", size: "small", smallTests: true })).includes("Harsh test writer"), "smallTests brings the hidden tests back on a small job");
  assert.deepEqual(expected(as({ mode: "build", ask: true, council: { debate: false } })), ["Dispatcher", "Lead", "Wildcard", "Scout", "Librarian", "Harsh test writer", "Reviewer", "Referee"], "the Questioner questions only the team, so without a debate he doesn't come");
  assert.deepEqual(notComing(as({ mode: "plan" }), { size: "small", search: false }), ["Scout", "Librarian"]);
  assert.deepEqual(notComing(as({ mode: "build" }), { size: "large", search: false }), ["Scout"]);
  assert.deepEqual(notComing(as({ mode: "build" }), { size: "large", search: true }), []);
  assert.deepEqual(notComing(as({ mode: "build" }), { size: "normal", search: true }), ["Referee"], "one reviewer reads a build once, unless it is large");
  assert.deepEqual(notComing(as({ mode: "plan" }), { size: "normal", search: true }), []);
});

test("a run names its team at the start, and who drops out when it is sized", async () => {
  const { events, names } = await swarm({}, { "Round?": "No" });
  const start = events.find((e) => e.type === "start"), plan = events.find((e) => e.type === "phase" && e.phase === "plan");
  assert.deepEqual(start.team, ["Questioner", "Dispatcher", "Lead", "Wildcard", "Scout", "Librarian", "Harsh test writer", "Reviewer", "Referee"]);
  assert.deepEqual(plan.skip, ["Scout", "Librarian", "Referee"]);
  // Everyone it still expects did come.
  const came = new Set(events.flatMap((e) => (e.type === "thinking" || e.type === "said" ? [e.who] : [])));
  assert.deepEqual(start.team.filter((w) => !plan.skip.includes(w) && !came.has(w)), [], JSON.stringify([...came, ...names]));
});

test("a question for the user says where things stand before it asks", async () => {
  const scout = () => ({ found: [], dealbreaker: "The project already adds numbers in src/a.js." });
  const { events } = await swarm({ ...sized("normal"), scout }, { "Round?": "No", "The project already adds numbers in src/a.js. Build it anyway?": "Build it anyway" });
  const asked = events.find((e) => e.type === "question" && e.wait === "go anyway" && e.state === "open");
  assert.ok(asked, JSON.stringify(events.filter((e) => e.type === "question")));
  assert.match(asked.context, /looked for work that already exists/);
  assert.doesNotMatch(`${asked.context} ${asked.title}`, /Scout/, "no name the user never saw");
});

test("only what the user alone can decide goes to them; the team answers the rest itself", () => {
  assert.equal(mayAsk({ question: "Build it anyway?", only: "priority" }), null);
  assert.equal(mayAsk({ question: "Can we download it?", only: "permission" }), null);
  assert.match(mayAsk({ question: "Is the cache key the user id?" }), /team answers it/);
  assert.match(mayAsk({ question: "Which file holds the cache?", only: "because" }), /team answers it/);
});
