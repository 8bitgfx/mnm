// The outcome in plain words: at the end of a run, later for one that had none, and never a reason for a run to fail.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { carried } from "../mnm/contact/carry.mjs";
import { explain } from "../mnm/agents/brief-library.mjs";
import { answer as entryAnswer } from "../mnm/memory/entries.mjs";
import { result } from "../mnm/contact/follow.mjs";
import { jsonLines, readText } from "../mnm/basics/files.mjs";
import { finalizeSimple, needsLeadHeadline, outcomeOf, withLead } from "../mnm/reports/outcome.mjs";
import { runFile } from "../mnm/run/runs.mjs";
import { outcome as wakeOutcome } from "../mnm/contact/wake.mjs";
import { isPlain } from "../mnm/reports/explain.mjs";
import { startServer } from "../app/server.mjs";
import { localFetch, swarm } from "./fake-swarm.mjs";

const lead = ({ dir }) => ({ decision: "Adopt option (d) at conf 0.35", why: "w", claims: [{ text: "A", how: "h", basis: "argued" }], rejected: [], unsure: [], next: [], worktree: dir });
const check = () => ({ verdicts: [] }), answers = { "Round?": "You decide" };
const simple = { answer: "Save your money for now.", why: ["It already works."], sure: "Nobody double-checked it.", next: "Look at the pictures." };
const of = (run) => jsonLines(readText(runFile(run))).filter((e) => e.type === "simple");

test("the Explainer gets the outcome and how far it was checked, and the plain version comes first in the result", async () => {
  const { t3, out, events } = await swarm({ lead, check, explain: () => simple }, answers, { config: { mode: "plan", simple: true } });
  const brief = t3.seen.find((s) => s.name === "explain").brief;
  assert.match(brief, /knows nothing about the subject/); assert.match(brief, /only argued, not tested/);
  assert.equal(out.answer.decision, "Adopt option (d) at conf 0.35"); // the full answer stays as it was
  assert.match(events.findLast((e) => e.type === "end").plain, /Save your money for now/);
  const run = events.find((e) => e.type === "start").runId;
  assert.match(result(run), /IN PLAIN WORDS[\s\S]*Save your money[\s\S]*Nobody double-checked[\s\S]*Adopt option \(d\)/);
});

test("a build says it too, and when no AI can, the run still ends well", async () => {
  const ok = await swarm({ explain: () => simple }, answers, { config: { simple: "always" } });
  assert.equal(ok.out.ok, true, JSON.stringify(ok.out)); assert.match(ok.events.at(-1).plain, /Save your money/);
  const no = await swarm({ lead, check, explain: () => { throw new Error("gone"); } }, answers, { config: { mode: "plan", simple: true } });
  assert.equal(no.out.ok, true);
  assert.deepEqual(no.names.filter((n) => n.startsWith("explain")), ["explain", "explain again"]);
  assert.equal(no.events.filter((e) => e.type === "simple" && e.failed).length, 1);
});

test("a run that ended before can be explained from the panel, into its own log", async () => {
  const first = await swarm({ lead, check }, answers, { config: { mode: "plan" } }), run = first.events.find((e) => e.type === "start").runId;
  assert.equal(of(run).length, 0);
  let input;
  const server = await startServer(0, { t3: async (a) => { if (a[1] === "start") input = JSON.parse(a.at(-1)); return '{"runId":"x"}'; } });
  const post = (id) => localFetch(`http://127.0.0.1:${server.address().port}/api/runs/${id}/explain`, { method: "POST", headers: { "X-MnM": "1" }, body: "{}" });
  try { assert.equal((await post(run)).status, 202); assert.equal((await post("no-such")).status, 404); } finally { server.closeAllConnections(); server.close(); }
  assert.equal(input.explain, run);
  // What the server sent to T3 Code is what the workflow then gets.
  const later = await swarm({ explain: () => simple }, {}, { dir: first.dir, payload: input }).catch((e) => e);
  assert.deepEqual(of(run).map((e) => e.answer), [simple.answer], String(later));
});

test("an outcome that is plain already gets no Explainer, and can still be explained when somebody asks", async () => {
  const first = await swarm({ explain: () => simple }, answers, { config: { simple: true, showAndTell: true }, replay: true }), run = first.events.find((e) => e.type === "start").runId;
  assert.equal(first.out.ok, true, JSON.stringify(first.out));
  assert.ok(!first.names.some((n) => n.startsWith("explain")), first.names.join());
  assert.match(first.events.at(-1).plain, /Adds numbers/);
  assert.ok(first.events.some((e) => e.type === "report" && e.final), "the report needs no AI");
  await swarm({ explain: () => simple }, {}, { dir: first.dir, payload: { project: first.dir, goal: "g", explain: run } }).catch((e) => e);
  assert.deepEqual(of(run).map((e) => e.answer), [simple.answer]);
  assert.match(result(run), /IN PLAIN WORDS/);
});

test("plain means short, without words of the trade, and nothing went wrong", () => {
  const said = (summary, more) => isPlain({ ok: true, summary, ...more });
  for (const s of ["Adds numbers.", "Settings shows five levels under \"Quality and cost\". Each says how much it costs, e.g. 3 dollars.", "The page opens at once, also on a phone. Nothing else changed."]) assert.equal(said(s), true, s);
  for (const s of ["", "Fix add.js.", "Uses `a + b`.", "See src/app for it.", "Calls runLater twice.", "Sets time_limit.", "Start it with --fast.", "Waits for free CPU.", "Loads 1.8 times faster.", `It ${"really ".repeat(30)}works.`, "It works well now. ".repeat(20)]) assert.equal(said(s), false, s);
  for (const more of [{ ok: false }, { unfinished: ["a part"] }, { openFindings: ["a bug"] }, { askedStatus: "mixed" }, { score: { before: 1, after: 2, tries: 1 } }]) assert.equal(said("Adds numbers.", more), false, JSON.stringify(more));
  const answer = { decision: "Keep the old one.", why: "It is cheaper and does the same." };
  assert.deepEqual([isPlain({ ok: true, answer }), isPlain({ ok: true, answer: { ...answer, why: "p95 fell to 40.5 ms." } })], [true, false]);
});

test("the Explainer is told what turned out false, so that it isn't said again as true", () => {
  const answer = { decision: "d", why: "w", claims: [], rejected: [], unsure: [], next: [] }, out = outcomeOf({ answer, unproven: [], openFindings: ["Only 1 of 38 (it is 8)"] });
  assert.deepEqual(out.turnedOutFalse, ["Only 1 of 38 (it is 8)"]); assert.match(explain("g", out), /What turnedOutFalse lists is false/);
  assert.ok(!("turnedOutFalse" in outcomeOf({ answer, unproven: [], openFindings: [] })));
});

test("workOf takes the last plan's parts and up to 20 finished or failed jobs with clipped text, and outcomeOf skips it in plan mode", async () => {
  const { install } = await import("./fake-t3.mjs");
  install({ agents: () => ({}) });
  const { outcomeOf, workOf } = await import("../mnm/reports/explain.mjs");
  const long = "x".repeat(700);
  const events = [
    { type: "plan", lanes: [{ id: "1-old", title: "Old", goal: "g0" }] },
    { type: "plan", lanes: [{ id: "1-a", title: "Part A", goal: "Build A" }, { id: "2-b", title: "Part B", goal: "Build B" }] },
    { type: "job", job: "j0", label: "Still working", state: "working", text: "busy" },
    { type: "job", job: "j1", label: "Job 1", state: "working", text: "" },
    { type: "job", job: "j1", label: "Job 1", state: "done", text: long },
    ...Array.from({ length: 22 }, (_, i) => ({ type: "job", job: `k${i}`, label: `K${i}`, state: i % 2 ? "failed" : "done", text: `text ${i}` })),
  ];
  const work = workOf(events);
  assert.deepEqual(work.parts, [{ title: "Part A", goal: "Build A" }, { title: "Part B", goal: "Build B" }]);
  assert.equal(work.jobs.length, 20);
  assert.deepEqual(work.jobs[0], { label: "Job 1", ok: true, said: "x".repeat(600) });
  assert.ok(!work.jobs.some((j) => j.label === "Still working"));
  assert.equal(outcomeOf({ summary: "s", ok: true, checks: [], unfinished: [], openFindings: [], unproven: [] }, work).work, work);
  assert.equal(outcomeOf({ answer: { decision: "d", why: "w", claims: [], rejected: [], unsure: [], next: [] }, unproven: [] }, work).work, undefined);
});

test("workOf and outcomeOf import cleanly without T3 globals", () => {
  const url = new URL("../mnm/reports/explain.mjs", import.meta.url).href;
  const out = execFileSync(process.execPath, [
    "--input-type=module",
    "-e",
    `import { workOf, outcomeOf } from ${JSON.stringify(url)}; console.log(JSON.stringify({ w: workOf([]), o: outcomeOf({ summary: "ok", ok: true, checks: [], unfinished: [], openFindings: [], unproven: [] }) }));`,
  ], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(out), {
    w: { parts: [], jobs: [] },
    o: { summary: "ok", finished: true, checks: [], notDone: [], problems: [], notChecked: [], notes: [] },
  });
});

test("withLead and finalizeSimple enforce non-spin two-part headlines and handle edge cases", () => {
  const lead1 = {
    finding: "batching cut latency by 18.5% on small payloads",
    scope: "small payloads",
    effect: "latency dropped 18.5%",
    strength: "suggestive",
    verifyNext: "run a 24h soak test on production traffic",
  };
  assert.equal(needsLeadHeadline("failed", lead1), true);
  assert.equal(needsLeadHeadline("mixed", lead1), true);
  assert.equal(needsLeadHeadline("supported", lead1), false);
  assert.equal(needsLeadHeadline("failed", { ...lead1, strength: "thin" }), false);
  assert.equal(needsLeadHeadline("failed", undefined), false);

  // Omitted lead / supported / thin strength leave text unchanged.
  assert.equal(withLead("Main idea failed.", "failed", undefined), "Main idea failed.");
  assert.equal(withLead("Main idea works.", "supported", lead1), "Main idea works.");
  assert.equal(withLead("Main idea failed.", "failed", { ...lead1, strength: "thin" }), "Main idea failed.");

  // Spun lead-first phrasing is rewritten with primary failure first, preserving decimal numbers in one first sentence.
  const spun = "A suggestive lead shows batching cut latency by 18.5% on small payloads; next check: run a 24h soak test on production traffic, although the main rewrite failed. Extra details follow.";
  const fixed = withLead(spun, "failed", lead1, "The main rewrite failed.");
  const firstEnd = fixed.search(/[.!?](?=\s|$)/);
  const firstSentence = fixed.slice(0, firstEnd + 1);
  assert.match(firstSentence, /^The main rewrite failed; however, a suggestive lead shows batching cut latency by 18\.5% on small payloads/);
  assert.match(firstSentence, /next check: run a 24h soak test on production traffic\.$/);
  assert.match(fixed, /Extra details follow\.$/);

  // Already compliant non-spin two-part sentence is kept verbatim.
  const good = "The main rewrite failed, though a suggestive lead shows batching cut latency by 18.5% on small payloads; next check: run a 24h soak test on production traffic.";
  assert.equal(withLead(good, "failed", lead1), good);

  // Non-Latin leads are recognized as compliant on repeat passes.
  for (const l of [
    { finding: "кэш первой страницы вдвое сокращает ожидание", scope: "", effect: "", strength: "suggestive", verifyNext: "повторить проверку на телефонах" },
    { finding: "המטמון מקצר את ההמתנה", scope: "", effect: "", strength: "suggestive", verifyNext: "לחזור על הבדיקה בטלפונים" },
    { finding: "缓存", scope: "", effect: "", strength: "suggestive", verifyNext: "手机测试" },
  ]) {
    const once = withLead("The new index failed. Keep the old one.", "failed", l);
    assert.equal(withLead(once, "failed", l), once);
  }

  // Non-spun heads sharing one finding word, a lone digit, or a digit substring keep their own wording.
  assert.match(withLead("The caching plan failed.", "failed", { ...lead1, finding: "Caching the first page halves the wait" }), /^The caching plan failed; however, /);
  assert.match(withLead("Version 12 was slower.", "failed", { ...lead1, finding: "2 workers cut latency" }), /^Version 12 was slower; however, /);
  assert.match(withLead("The plan number 1 broke at 1.1.", "failed", { ...lead1, finding: "finding 缓存; $1 0.35 v2.1" }), /^The plan number 1 broke at 1\.1; however, /);

  // finalizeSimple resolves askedStatus/bestLead from outcome and enforces withLead.
  const fin = finalizeSimple(
    { answer: "The main idea did not work.", why: ["w"], sure: "low" },
    { decision: "The main idea failed.", askedStatus: "mixed", bestLead: { ...lead1, strength: "established" } },
  );
  assert.equal(fin.askedStatus, "mixed");
  assert.equal(fin.bestLead.strength, "established");
  assert.match(fin.answer, /^The main idea did not work; however, an established lead shows/);
});

test("withLead and finalizeSimple require failure/mixed before the lead, allow shared words when negated, handle abbreviations, and use 'an established'", () => {
  const bestLead = {
    finding: "Pages load faster on phones",
    scope: "slow networks",
    effect: "30% quicker",
    strength: "suggestive",
    verifyNext: "repeat the test with 100 phones",
  };

  // 1. First sentence without failure/mixed outcome before the lead must not be accepted as compliant.
  const noFail = finalizeSimple(
    { answer: "On phones, a suggestive lead shows pages load faster; next, repeat the test with 100 phones.", why: [], sure: "s" },
    { decision: "The cache did not help overall.", askedStatus: "failed", bestLead },
  );
  assert.match(noFail.answer, /^The cache did not help overall; however, a suggestive lead shows pages load faster on phones/);
  const goodNews = withLead("Good news: it works, with a suggestive lead that the new cache speeds up phones; next, repeat it with 100 phones.", "failed", bestLead);
  assert.match(goodNews, /^The main idea failed; however, a suggestive lead shows/);

  // 2. Action-only head ("Keep the setup...", "Do not...", "Keep what you have, with no changes.") does not state the failure, so it falls back while keeping the advice.
  const keepOnly = finalizeSimple(
    { answer: "Keep the setup you have.", why: [], sure: "s" },
    { decision: "Keep the setup you have.", askedStatus: "failed", bestLead },
  );
  assert.match(keepOnly.answer, /^The main idea failed; however, a suggestive lead shows pages load faster on phones.*Keep the setup you have\.$/);
  const keepFirst = withLead("Keep the current setup. The test failed.", "failed", bestLead);
  assert.match(keepFirst, /^The main idea failed; however, a suggestive lead shows .*\. Keep the current setup\. The test failed\.$/);
  for (const advice of ["Do not switch to the new cache.", "Keep what you have, with no changes.", "Do not ship schema v2.", "Drop the global rewrite."]) {
    const res = finalizeSimple({ answer: advice, why: [], sure: "s" }, { decision: advice, askedStatus: "failed", bestLead });
    assert.match(res.answer, new RegExp(`^The main idea failed; however, a suggestive lead shows .*${advice.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), advice);
  }

  // 1b. Prepositional modifiers with listed negative words ("On slower phones", "With no extra cost") do not count as stating the failure.
  for (const leadFirst of [
    "On slower phones, a suggestive lead shows pages load faster; next, repeat the test with 100 phones.",
    "With no extra cost on phones, a suggestive lead shows pages load faster; next, repeat the test with 100 phones.",
    "With no extra cost on phones, it works, though a suggestive lead shows pages load faster; next, repeat the test with 100 phones.",
  ]) {
    const repaired = finalizeSimple({ answer: leadFirst, why: [], sure: "s" }, { decision: "The cache did not help overall.", askedStatus: "failed", bestLead });
    assert.match(repaired.answer, /^The cache did not help overall; however, a suggestive lead shows pages load faster on phones/, leadFirst);
  }

  // 3. Failure sentence sharing finding words or using non-listed failure wording ("stayed flat") is kept intact.
  const sharedWords = "The cache did not make pages load faster overall, but a suggestive lead shows 30% quicker pages on phones; next, repeat the test with 100 phones. Keep the old one.";
  assert.equal(
    finalizeSimple({ answer: sharedWords, why: [], sure: "s" }, { decision: "The cache did not make pages load faster overall. Keep the old one.", askedStatus: "failed", bestLead }).answer,
    sharedWords,
  );
  const flatBoth = "Sales stayed flat overall, but a suggestive lead shows pages load faster; next, repeat the test with 100 phones.";
  assert.equal(
    finalizeSimple({ answer: flatBoth, why: [], sure: "s" }, { decision: "Sales stayed flat.", askedStatus: "failed", bestLead }).answer,
    flatBoth,
  );
  assert.match(
    finalizeSimple({ answer: "Sales stayed flat.", why: [], sure: "s" }, { decision: "Sales stayed flat.", askedStatus: "failed", bestLead }).answer,
    /^Sales stayed flat; however, a suggestive lead shows pages load faster on phones/,
  );

  // 5. Abbreviations like vs., e.g., Jan. 5, and no. 5 do not split the sentence, while sentence-final "no." does.
  const vsRes = finalizeSimple({ answer: "The new plan vs. the old one made no difference. Keep the old one.", why: [], sure: "s" }, { decision: "No difference.", askedStatus: "failed", bestLead });
  assert.match(vsRes.answer, /^The new plan vs\. the old one made no difference; however, a suggestive lead shows .*\. Keep the old one\.$/);
  const egRes = finalizeSimple({ answer: "Storing pages, e.g. in memory, did not help.", why: [], sure: "s" }, { decision: "Did not help.", askedStatus: "failed", bestLead });
  assert.match(egRes.answer, /^Storing pages, e\.g\. in memory, did not help; however, a suggestive lead shows .*\.$/);
  const janRes = finalizeSimple({ answer: "Sales did not rise after Jan. 5 at all.", why: [], sure: "s" }, { decision: "Sales did not rise.", askedStatus: "failed", bestLead });
  assert.match(janRes.answer, /^Sales did not rise after Jan\. 5 at all; however, a suggestive lead shows .*\.$/);
  const noEndRes = finalizeSimple({ answer: "The answer is no. Keep the old setup.", why: [], sure: "s" }, { decision: "The answer is no.", askedStatus: "failed", bestLead });
  assert.match(noEndRes.answer, /^The answer is no; however, a suggestive lead shows .*\. Keep the old setup\.$/);
  const noNumRes = finalizeSimple({ answer: "Option no. 5 did not work. Keep the old one.", why: [], sure: "s" }, { decision: "Option no. 5 did not work.", askedStatus: "failed", bestLead });
  assert.match(noNumRes.answer, /^Option no\. 5 did not work; however, a suggestive lead shows .*\. Keep the old one\.$/);

  // 7. Established lead uses "an established lead" and keeps negated "could not be established" heads.
  const est = withLead("It could not be established that storing pages helps. Keep the old way.", "failed", { ...bestLead, strength: "established" });
  assert.match(est, /^It could not be established that storing pages helps; however, an established lead shows .*\. Keep the old way\.$/);
});

test("live mixed-evidence plan run preserves askedStatus, bestLead, notes, and non-spin headline end-to-end", async () => {
  const bestLead = {
    finding: "cold-start cache cut p95 by 22%",
    scope: "read endpoints",
    effect: "22% lower p95",
    strength: "suggestive",
    verifyNext: "measure memory overhead under 10k req/s",
  };
  const mixedLead = ({ dir }) => ({
    decision: "Global rewrite broke consistency; however, a suggestive lead shows cold-start cache cut p95 by 22%.",
    why: "Global rewrite broke consistency.",
    askedStatus: "failed",
    bestLead,
    claims: [{ text: "Global rewrite failed consistency check", how: "ran suite", basis: "measured", check: "node -e \"process.exit(1)\"" }],
    rejected: [{ option: "Global rewrite", why: "failed" }],
    unsure: ["Memory overhead at 10k req/s"],
    next: ["Measure memory overhead under 10k req/s"],
    worktree: dir,
  });
  // Explainer returns a spun sentence; finalizeSimple must rewrite it to non-spin order.
  const spunExplain = () => ({
    answer: "A suggestive lead shows cold-start cache cut p95 by 22%; next check: measure memory overhead under 10k req/s, even though the global rewrite failed.",
    why: ["Global rewrite failed."],
    sure: "Partial.",
    next: "Measure memory overhead under 10k req/s.",
  });
  const { t3, out, events } = await swarm({ lead: mixedLead, check, explain: spunExplain }, answers, { config: { mode: "plan", simple: true } });
  const run = events.find((e) => e.type === "start").runId;

  assert.equal(out.answer.askedStatus, "failed");
  assert.deepEqual(out.answer.bestLead, bestLead);
  const brief = t3.seen.find((s) => s.name === "explain").brief;
  assert.match(brief, /"askedStatus":"failed"/);
  assert.match(brief, /"bestLead":/);
  assert.match(brief, /"notes":\[/);

  const simpleEv = of(run).at(-1);
  assert.equal(simpleEv.askedStatus, "failed");
  assert.match(simpleEv.answer, /^Global rewrite broke consistency; however, a suggestive lead shows cold-start cache cut p95 by 22%.*next check: measure memory overhead under 10k req\/s\./);

  const endEv = events.findLast((e) => e.type === "end");
  assert.match(endEv.plain, /^Global rewrite broke consistency; however, a suggestive lead shows/);
  assert.match(result(run), /Promising lead \(suggestive\):/);
  assert.match(wakeOutcome(run), /^Global rewrite broke consistency; however, a suggestive lead shows/);

  const c = carried(run, { start: events.find((e) => e.type === "start"), end: endEv });
  assert.match(c, /Promising lead \(suggestive\):/);
  const ent = entryAnswer({ goal: "g", answer: out.answer, unproven: out.unproven, ok: out.ok, sure: false });
  assert.match(ent.full, /Outcome status: failed/);
  assert.match(ent.full, /Promising lead \(suggestive\):/);
});

test("replay via explainLater preserves askedStatus, bestLead, notes, and score for plan and build runs", async () => {
  const bestLead = {
    finding: "index hint halved query time",
    scope: "reporting queries",
    effect: "2x faster",
    strength: "established",
    verifyNext: "check write amplification on bulk inserts",
  };
  const mixedLead = ({ dir }) => ({
    decision: "Schema v2 broke migrations; however, an established lead shows index hint halved query time.",
    why: "Schema v2 broke migrations.",
    askedStatus: "mixed",
    bestLead,
    claims: [{ text: "Migration failed", how: "ran migrate", basis: "argued" }],
    rejected: [],
    unsure: [],
    next: ["Check write amplification"],
    worktree: dir,
  });

  // Plan replay
  const planFirst = await swarm({ lead: mixedLead, check }, answers, { config: { mode: "plan" } });
  const planRun = planFirst.events.find((e) => e.type === "start").runId;
  let planBrief = "";
  await swarm({
    explain: ({ brief }) => { planBrief = brief; return { answer: "Schema v2 broke migrations.", why: ["Migrations failed."], sure: "Checked." }; },
  }, {}, { dir: planFirst.dir, payload: { project: planFirst.dir, goal: "g", explain: planRun } }).catch((e) => e);
  assert.match(planBrief, /"askedStatus":"mixed"/);
  const planSimple = of(planRun).at(-1);
  assert.equal(planSimple.askedStatus, "mixed");
  assert.match(planSimple.answer, /^Schema v2 broke migrations; however, an established lead shows index hint halved query time.*next check: check write amplification on bulk inserts\./);

  // Build replay
  const buildFirst = await swarm({}, answers, { config: { simple: false } });
  const buildRun = buildFirst.events.find((e) => e.type === "start").runId;
  const buildEnd = buildFirst.events.findLast((e) => e.type === "end");
  const buildOut = outcomeOf({ ...buildEnd, notes: ["Kept partial benchmark"], score: { before: 5, after: 10, tries: 2, archive: [{ name: "try 1.2", model: "m", angle: "a", idea: "runner up", score: 9.8, spread: 0.1 }] } });
  assert.deepEqual(buildOut.notes, ["Kept partial benchmark"]);
  assert.equal(buildOut.score.archive.length, 1);

  let buildBrief = "";
  await swarm({
    explain: ({ brief }) => { buildBrief = brief; return { answer: "Built and checked.", why: ["All tests passed."], sure: "Confirmed." }; },
  }, {}, { dir: buildFirst.dir, payload: { project: buildFirst.dir, goal: "g", explain: buildRun } }).catch((e) => e);
  assert.match(buildBrief, /"finished":true/);
  assert.equal(of(buildRun).at(-1).answer, "Built and checked.");
});
