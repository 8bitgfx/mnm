// P12: the panel shows where things stand before the question, and who asks, and gets both old and broken logs right.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { fresh, panel, source } from "./helper.mjs";

let P;
before(async () => { P = await panel(); });
const at = (n) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
const start = (more) => ({ at: at(0), type: "start", goal: "Make a page", project: "/p", mode: "plan", runId: "r", ...more });
const q = (more) => ({ at: at(2), type: "question", id: "question-1", wait: "question 1", title: "Calm or bold?", choices: ["Calm", "Bold", "In my own words", "You decide"], state: "open", ...more });
const context = "The page is nearly done. Its look is what people notice first.";
/** Through the same door as everything the server sends. */
const read = (...events) => { const ok = events.map((e) => P.tidy.tidy(e)); return { events: ok, run: P.reducer.reduceEvents(ok) }; };
const card = (e) => { const { events, run } = read(start(), e); return P.draw(P.Cards.News, { run, events, runId: "r", onIssues() {} }); };
const chat = (...more) => { const { events, run } = read(start(), ...more); return P.draw(P.Chat.Chat, { run, events, runId: "r", onClose() {} }); };

// "Cards.tsx displays q.context above q.title when present"
test("P12 the card says where things stand right above the question, and nothing when there is nothing to say", () => {
  const html = card(q({ who: "Lead", context }));
  assert.ok(html.includes(`<p class="m-context">${context}</p><p class="m-q">Calm or bold?</p>`), html);
  for (const none of [undefined, "", null, 7, { a: 1 }, ["x"]]) { const old = card(q({ context: none })); assert.doesNotMatch(old, /m-context/, JSON.stringify(none)); assert.match(old, /Calm or bold\?/); }
  assert.ok(!card(q({ context: `Look <img src=x onerror=alert(1)> here now.` })).includes("<img src=x"), "text stays text");
});

// "Chat.tsx displays e.who ?? 'Questioner' and includes e.context when present"
test("P12 the chat shows who asks and what it is about, and an old log as before", () => {
  const model = { at: at(1), type: "said", who: "Lead", model: "claude-opus-5-5", plain: "I have a plan." };
  const now = chat(model, q({ who: "Lead", context }));
  assert.match(now, /Lead to you/); assert.doesNotMatch(now, /Questioner to you/);
  assert.ok(now.includes(context) && now.indexOf(context) < now.indexOf("Calm or bold?"));
  assert.match(chat(q({ who: "Scout" })), /Scout to you/);
  for (const who of [undefined, 5, null, {}]) { const old = chat(q({ who, context: 5 })); assert.match(old, /Questioner to you/); assert.doesNotMatch(old, /undefined|null|\[object/); }
});

// "tidy.ts preserves string who/context and drops non-string values, reducer.ts stores context on Question" ("str(e.context) ?? old?.context ?? null")
test("P12 who and context are text or nothing, and the context outlives an event without one", () => {
  const good = P.tidy.tidy(q({ who: "Lead", context }));
  assert.deepEqual([good.who, good.context], ["Lead", context]);
  for (const bad of [1, 0, true, null, {}, ["Lead"], undefined]) { const e = P.tidy.tidy(q({ who: bad, context: bad })); assert.deepEqual([e.who, e.context], [undefined, undefined], JSON.stringify(bad)); assert.equal(e.title, "Calm or bold?"); }
  const of = (...events) => read(start(), ...events).run.questions.map((x) => [x.open, x.context]);
  assert.deepEqual(of(q({ context })), [[true, context]]);
  assert.deepEqual(of(q({ context }), q({ state: "answered", choice: "Calm" })), [[false, context]]);
  assert.deepEqual(of(q()), [[true, null]]);
});

// "milestones.ts completes cleanly when debate is off in plan mode"; "in build mode keep stage("plan", "Plan questioned", "questions")"
test("P12 a plan without a debate still gets to 100%, and one with it counts the Questioner", () => {
  const said = (n, who) => ({ at: at(n), type: "said", who, plain: "ok" }), phase = (n, p) => ({ at: at(n), type: "phase", phase: p });
  const end = { at: at(9), type: "end", ok: true, branch: "", summary: "Use A.", answer: { decision: "Use A.", why: "w", claims: [], rejected: [], unsure: [], next: [] } };
  const labels = (run) => P.milestones.milestones(run).map((m) => m.label), share = (run) => { const p = P.milestones.progress(run); return [p.done, p.total, p.plan, p.check]; };
  const off = read(start({ steps: ["plan", "review"] }), phase(1, "plan"), said(2, "Lead"), phase(3, "review"), said(4, "Referee"), phase(8, "done"), end).run;
  assert.ok(!labels(off).includes("Question examined"));
  assert.deepEqual(share(off), [3, 3, 1, 1]);
  const steps = ["plan", "questions", "review"], on = read(start({ steps }), phase(1, "plan"), said(2, "Lead"), said(3, "Questioner"), phase(3, "review"), said(4, "Referee"), phase(8, "done"), end).run;
  assert.ok(labels(on).includes("Question examined")); assert.deepEqual(share(on), [4, 4, 1, 1]);
  assert.ok(labels(read(start({ steps }), phase(1, "plan")).run).includes("Question examined"), "to come");
  assert.ok(labels(read(start()).run).includes("Question examined"), "a log that lists no steps");
  assert.ok(labels(read(start({ steps: ["plan", "review"] }), said(1, "Questioner")).run).includes("Question examined"), "he did speak, whatever was planned");
  const build = (s) => labels(read(start({ mode: "build", steps: s }), phase(1, "plan")).run);
  assert.ok(build(["plan", "questions", "build", "join", "test"]).includes("Plan questioned"));
  assert.ok(!build(["plan", "build", "join", "test"]).includes("Plan questioned"));
});

// "options.ts reflects vetted preference-only user questions and Socratic team debate", and "swarm/panel.html is freshly built from swarm/panel/src/"
test("P12 Settings say what really happens, and the page people open is built from these sources", async () => {
  const text = (name) => P.options.PARTS.find((p) => p.name === name).info.text;
  assert.match(text("Ask questions"), /\bonly\b/i); assert.match(text("Ask questions"), /prefer|taste|priorit|feedback/i);
  assert.doesNotMatch(text("Ask questions"), /then why about your answer|At most five/);
  assert.match(text("Plan debate"), /Questioner/); assert.match(text("Plan debate"), /Lead/); assert.match(text("Plan debate"), /Socrat/);
  const page = source("swarm/panel.html"), now = await fresh(), same = (s) => s.replace(/\r\n/g, "\n");
  assert.ok(now.css.includes("m-talk-line") && now.css.includes("m-context"), "the new styles are in it");
  assert.ok(page.includes(same(now.css)), "its styles are the ones in swarm/panel/src: run npm run build:panel");
  assert.ok(page.includes(same(now.js)), "its code is the one in swarm/panel/src: run npm run build:panel");
});
