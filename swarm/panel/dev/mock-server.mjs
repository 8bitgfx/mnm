// Development fixture: speaks the SWARM-API.md contract on 127.0.0.1:47821 with canned data.
// FRESH=1 is a computer where nobody has used MnM: the first-run screen shows. Workflows goes on after WORKFLOWS ms.
// Run: PORT=47822 SCENE=ask node swarm/panel/dev/mock-server.mjs   (SCENE: idle, plan, build, ask, done, proof, failed, asking, deciding, decided)
// CROWD=25 STAGE=build|late|over is a run with that many AIs. PORT=0 takes any free port.
// REPORT=off|late: no Show & Tell report, or the final one only comes while the one so far is read.
// VERSION: current (the default), newer, unknown or mixed is what Settings finds. REFUSE="text" refuses every new job with that text.
// CONTRIBUTE=ask|off: what happens with problems in MnM itself (auto is the default). PROBLEMS=none: there are none. BLOCKED=1: GitHub isn't signed in.
// STORY=ml: another job, on a hard question about two models, from story.mjs, with its own mods (MODASK=1) and keys (ASKS=1). SCENE=ask, build or done.
// CHAT=none: no Discord or Slack is connected.
// LIBRARY=slow|none|offline|gone|old: the library of mods takes 3 s, is empty, shows its last copy, was never reached, or this MnM is from before it.
// MODS=none: no mods. MODS=old: an MnM from before mods.
// MNM_WAITING=1: an update left a new panel waiting.
import fs from "node:fs";
import http from "node:http";
import { DEFAULTS, merge } from "../../mnm/basics/config.mjs";
import { crowd } from "./crowd.mjs";
import * as story from "./story.mjs";

const PORT = Number(process.env.PORT ?? 47821);
let waiting = process.env.MNM_WAITING === "1";
const ML = process.env.STORY === "ml", RUN = ML ? story.RUN : "2026-12-15T09-00-00-login";
// The run started a few minutes ago, so the panel never counts days.
const START = Date.now() - 6 * 60000;
const t = (s) => new Date(START + s * 1000).toISOString();
const O = "claudeAgent:claude-opus-5-5", G = "antigravity:gemini-4-neon", S5 = "claudeAgent:claude-sonnet-5-5", D = "opencode:opencode/deepseek-v4.1-flash-free", A = "codex:gpt-5.6-sol", K = "opencode:opencode/kimi-k3";
const lanes = [
  { id: "api", title: "API", goal: "Login routes", tasks: [{ id: "a1", title: "Login route" }, { id: "a2", title: "Reset route" }, { id: "a3", title: "Log out" }] },
  { id: "ui", title: "Screens", goal: "Login screens", tasks: [{ id: "u1", title: "Login form" }, { id: "u2", title: "Reset form" }] },
  { id: "mail", title: "Email", goal: "Reset email", tasks: [{ id: "m1", title: "Email text" }, { id: "m2", title: "Send email" }] },
];
const job = (at, job, lane, label, model, state, plain, seconds) => ({
  ...(state === "done" && { checks: [{ name: "types", ok: true }, { name: "test", ok: true, cached: at % 2 === 0 }] }), ...(state === "failed" && { text: "test failed: expected 1 mail, got 0" }),
  step: `${job} 0`, at: t(at), type: "job", job, lane, label, model, state, plain, seconds, why: "Best score for this kind of job: 74 coding, 74% quota left" });
const ask = { type: "question", id: "q1", wait: "ask-q1", title: "You want logging in to be easier. Easier for whom?", choices: ["People who forget passwords", "New visitors", "In my own words", "You decide"], timeout: "10 minutes" };
const script = [
  ["plan", { at: t(0), type: "start", goal: "Add email login with a reset flow", project: "C:\\code\\shop", branch: "mnm/email-login", runId: "wf_8f3a", plain: "Started." }],
  ["plan", { at: t(2), type: "phase", phase: "questions", plain: "Thinking about what to ask you." }],
  ["plan", { at: t(8), type: "said", who: "Questioner", role: "council", model: G, ok: true, plain: "I need to know how people should log in before we start." }],
  ["plan", { at: t(20), type: "phase", phase: "plan", plain: "Planning." }],
  ["plan", { at: t(21), type: "thinking", who: "Lead", model: O }],
  ["plan", { at: t(24), type: "said", who: "Helper", role: "council", model: A, ok: true, plain: "Your project already has a user table, so we can reuse it." }],
  ["ask", { at: t(25), ...ask, state: "open", plain: "Question for you." }],
  ["build", { at: t(26), ...ask, state: "answered", choice: "People who forget passwords" }],
  ["build", { at: t(27), ...ask, id: "q2", wait: "ask-q2", title: "Why do they forget them here, and not elsewhere?", state: "answered", choice: "You decide", unanswered: true }],
  ["build", { at: t(30), type: "said", who: "Lead", role: "council", model: O, ok: true, plain: "We split the work into three parts." }],
  ["build", { at: t(34), type: "plan", summary: "Three parts.", lanes, plain: "The plan is ready." }],
  ["build", { at: t(36), type: "phase", phase: "build", plain: "Building." }],
  ["build", { at: t(38), type: "thinking", who: "Checker", model: A }],
  ["build", job(40, "a1", "api", "Login route", D, "done", "The login page now works.", 92)],
  ["build", job(41, "a2", "api", "Reset route", S5, "working", "Started on password reset.")],
  ["build", job(42, "m1", "mail", "Email text", K, "done", "The reset email is written.", 41)],
  ["build", job(43, "m2", "mail", "Send email", D, "failed", "The email did not send.", 60)],
  ["build", job(44, "u1", "ui", "Login form", A, "working", "Drawing the login form.")],
  ["done", job(90, "a2", "api", "Reset route", S5, "done", "Password reset works.", 120)],
  ["done", job(91, "u1", "ui", "Login form", A, "done", "The login form is ready.", 70)],
  ["done", job(92, "u2", "ui", "Reset form", D, "done", "The reset form is ready.", 50)],
  ["done", job(93, "a3", "api", "Log out", D, "done", "Log out works.", 30)],
  ["done", job(94, "m2", "mail", "Send email", S5, "done", "The email now sends.", 80)],
  ["done", { at: t(120), type: "phase", phase: "review" }],
  ["done", { at: t(130), type: "said", who: "Checker", role: "council", model: A, ok: true, plain: "I could not break it." }],
  ["done", { at: t(140), type: "said", who: "Checker", role: "council", model: O, ok: true, plain: "No real bugs found." }],
  ["done", { at: t(150), type: "said", who: "Checker", role: "council", model: G, ok: true, plain: "It does what you asked." }],
  ["done", { at: t(160), type: "gate", name: "final", ok: true, results: ["types", "lint", "tests", "harsh tests"].map((name) => ({ name, ok: true })) }],
  ["done", { at: t(311), type: "phase", phase: "done" }],
  ["done", { at: t(312), type: "end", ok: true, branch: "mnm/email-login", summary: "People can now log in with email and reset a forgotten password.", unfinished: [], openFindings: [], plain: "All done." }],
];
const said = (at, who, role, model, plain) => ({ at: t(at), type: "said", who, role, model, ok: true, plain });
const planMode = [
  { at: t(0), type: "start", mode: "plan", steps: ["questions", "plan", "review"], goal: "Which cache should the trainer use, and is it really faster?", project: "C:\\code\\trainer", runId: "wf_8f3a" },
  { at: t(1), type: "phase", phase: "questions" }, { at: t(2), type: "phase", phase: "plan" },
  said(8, "Questioner", "council", G, "What would show that the cache, and not the disk, is the slow part?"),
  said(20, "Helper", "manager", A, "The loader already keeps the last file open."),
  said(60, "Lead", "council", O, "Keep whole batches in memory. I timed it."),
  { at: t(61), type: "recall", who: "The council", notes: ["- [decision, 2 runs] The training box has 8 GB of memory 2026-12-01", "- [deadend] A bigger disk cache was no faster 2026-12-09"], found: ["src/loader.py:41 def last_file(path)"] },
  { at: t(61), type: "saved", what: "pytest -q", from: 182000, to: 900 }, { at: t(61), type: "saved", what: "rg", from: 61000, to: 12000 },
  { at: t(62), type: "phase", phase: "review" },
  { at: t(62), type: "gate", name: "claims first", ok: false, results: [{ name: "128 batches fit in 8 GB", ok: false, cmd: "python mnm-proof/memory.py 128", said: "peak 10.2 GB" }, { name: "Steps take 4 times less time", ok: true, cmd: "python mnm-proof/steps.py", said: "20 runs each: 0.41s, 0.10s" }], plain: "A claim failed its own test." },
  { at: t(62), type: "debate", from: "Checker", to: "Lead", stance: "dispute", about: "memory", text: "128 batches take 10 GB. The box has 8." },
  { at: t(63), type: "steer", from: "Main agent", to: "Checker", text: "Memory is capped at 8 GB on the training box." },
  { at: t(64), type: "thinking", who: "Checker", model: A },
];
const decided = [
  { at: t(88), type: "debate", from: "Lead", to: "Checker", stance: "agree", about: "memory", text: "Right. 64 batches peak at 5.1 GB, so I changed it." },
  said(90, "Checker", "council", A, "One of the three claims did not hold."),
  { at: t(91), type: "reply", who: "Checker", model: A, text: "Then the big cache is out. I'll test the small one at 8 GB." },
  { at: t(119), type: "phase", phase: "done" },
  { at: t(120), type: "end", ok: true, branch: null, summary: "Decided", plain: "Decided.", unproven: ["Speed on the real training box"], answer: {
    decision: "Keep the last 64 batches in memory, and drop the disk cache.", why: "Reading from disk was three quarters of each step. Keeping batches in memory removes it.",
    claims: [{ text: "64 batches fit in 8 GB", state: "checked", how: "Measured: 5.1 GB at the peak" }, { text: "Steps take 4 times less time", state: "checked", how: "Timed 20 runs of each" }, { text: "It also helps on the real box", state: "unsure", how: "Nobody could run it there" }],
    rejected: [{ option: "a bigger disk cache", why: "It was no faster than no cache at all" }], unsure: ["Speed on the real training box"], next: ["Add the 64-batch cache to the loader", "Time one epoch on the training box"],
  } },
];
// SIMPLE=off: nobody has put it in plain words yet.
const simple = { at: t(119), type: "simple", who: "Explainer", answer: "Keep the last 64 batches in memory, and stop saving them to disk.", why: ["Waiting for the disk took most of the time.", "64 fit in memory with room to spare."], sure: "Two of three reasons were double-checked.", next: "Add the memory cache to the loader." };
if (process.env.SIMPLE !== "off") decided.splice(-1, 0, simple);
// SCENE=proof: a finished build whose checks took three rounds, with a part that failed once and a hidden test the Checker dropped.
const LOG = "> shop@1.0.0 test\n> node --test\n\n✔ login works (12ms)\n✖ reset link expires after use (8ms)\nℹ tests 48\nℹ pass 46\nℹ fail 2";
const rounds = [
  { at: t(150), type: "job", job: "m2", lane: "mail", label: "Retry mailer on 5xx", model: D, state: "retrying", step: "m2 0", checks: [{ name: "lint", ok: true }, { name: "test", ok: false }],
    text: "### test failed\nThese are new since this work started:\ntest_mail_is_sent_again (tests.test_mail.TestMail.test_mail_is_sent_again)\n\n" + LOG },
  { at: t(170), type: "job", job: "m2", lane: "mail", label: "Retry mailer on 5xx", model: S5, state: "done", step: "m2 1", seconds: 80, checks: [{ name: "lint", ok: true }, { name: "test", ok: true }],
    text: "The mailer now tries again **twice** when the mail server is busy, and gives up after that.\n\n- Added `retry()` to src/mail.ts\n- Two new tests" },
  { at: t(200), type: "gate", name: "build", ok: false, plain: "Not passing yet: test, harsh tests.", results: [
    { name: "lint", ok: true, cmd: "npm run lint" }, { name: "types", ok: true, cmd: "npm run typecheck" }, { name: "build", ok: true, cmd: "npm run build" },
    { name: "test", ok: false, cmd: "npm test", failing: ["tests.test_reset.TestReset.test_link_expires_after_use", "reset form shows an error for an unknown email"], counts: { passed: 46, failed: 2 } },
    { name: "harsh tests", ok: false, cmd: "node --test tests/evil", failing: ["tests/evil/p3-reset-link-reused.test.mjs", "tests/evil/p7-login-locks-after-five.test.mjs"], counts: { passed: 8, failed: 2 } }],
    problem: "### test failed (npm test)\nThese are new since this work started:\ntest_link_expires_after_use (tests.test_reset.TestReset.test_link_expires_after_use)\n\n" + LOG + "\n\n### harsh tests failed (node --test tests/evil)\n✖ tests/evil/p3-reset-link-reused.test.mjs" },
  { at: t(230), type: "job", job: "repair build1", lane: "council", label: "Fix failing checks", model: S5, state: "done", step: "repair build1 0", seconds: 120, text: "A used reset link is now refused, and the form names an unknown email." },
  { at: t(250), type: "gate", name: "build1", ok: false, plain: "Not passing yet: harsh tests.", results: [
    { name: "lint", ok: true, cmd: "npm run lint", reused: true }, { name: "types", ok: true, cmd: "npm run typecheck", reused: true }, { name: "build", ok: true, cmd: "npm run build" },
    { name: "test", ok: true, cmd: "npm test", counts: { passed: 50, failed: 0 } },
    { name: "harsh tests", ok: false, cmd: "node --test tests/evil", failing: ["tests/evil/p7-login-locks-after-five.test.mjs"], counts: { passed: 9, failed: 1 } }],
    problem: "### harsh tests failed (node --test tests/evil)\n✖ tests/evil/p7-login-locks-after-five.test.mjs\nExpected status 423, got 401" },
  { at: t(280), type: "gate", name: "build2", ok: true, plain: "All automatic checks passed.", results: [
    { name: "lint", ok: true, cmd: "npm run lint", reused: true }, { name: "types", ok: true, cmd: "npm run typecheck", reused: true }, { name: "build", ok: true, cmd: "npm run build", reused: true },
    { name: "test", ok: true, cmd: "npm test", counts: { passed: 50, failed: 0 }, reused: true },
    { name: "harsh tests", ok: true, cmd: "node --test tests/evil", excused: ["tests/evil/p7-login-locks-after-five.test.mjs"], counts: { passed: 9, failed: 0 } }] },
];
if (process.env.SCENE === "proof") {
  const i = script.findIndex(([, e]) => e.type === "gate");
  script.splice(i, 1, ...rounds.map((e) => ["done", e]));
  script.push(["done", { at: t(313), type: "end", ok: true, branch: "mnm/email-login", summary: "People can now log in with email and reset a forgotten password.", unfinished: [], openFindings: [], droppedTests: ["tests/evil/p7-login-locks-after-five.test.mjs: it expects a lock after five tries, and the goal says ten"], plain: "All done." }]);
  script.splice(script.findIndex(([, e]) => e.type === "end"), 1);
}
const SCENES = ["idle", "plan", "ask", "build", "done"];
const scene = SCENES.indexOf(process.env.SCENE === "proof" ? "done" : (process.env.SCENE ?? "build"));
const fresh = !!process.env.FRESH, began = Date.now(), set = new Set();
let scoresKey = false;
const events = ML ? story.upTo({ ask: "ask", build: "build" }[process.env.SCENE] ?? "end").map((e, i) => ({ ...e, at: t(i * 6) })) : process.env.CROWD ? crowd(Number(process.env.CROWD), process.env.STAGE) : fresh ? [] : process.env.SCENE === "asking" ? [...planMode.slice(0, 5), { at: t(62), type: "thinking", who: "Lead", model: O, step: "answer 1" }] : process.env.SCENE === "deciding" ? planMode : process.env.SCENE === "decided" ? [...planMode, ...decided] : process.env.SCENE === "failed" ? [...planMode.slice(0, 5), { at: t(70), type: "end", ok: false, outcome: "failed", branch: "", summary: "No answer: Claude and Codex both stopped halfway, and nobody else may lead." }] : script.filter(([s]) => SCENES.indexOf(s) <= scene).map(([, e]) => e);
// The real defaults, with lists that fit the models above.
const problem = (id, text, more = {}) => ({ id, state: "ready", text, url: null, why: [], stopped: false, title: `[from MnM] ${text}`, body: `**What happened:** ${text}\n\nMnM 0.3.21, win32, Node 22`, print: id, ...more });
const problems = {
  blocked: process.env.BLOCKED ? "Sending needs GitHub's own tool, signed in: install it from https://cli.github.com, then run gh auth login." : null,
  items: process.env.PROBLEMS === "none" ? [] : [
    problem("r1", "kit find crashed on a folder with very deep nesting", { diff: "+export const one = 2;" }),
    problem("r2", "The panel stopped for Globotron while a job was running", { why: ['MnM doesn\'t know the word "globotron"'], seen: 2 }),
    problem("r3", "A run lost all its work when one turn took too long. The Lead was stopped after thirty minutes, and nothing it had by then was kept.", { seen: 3, minutes: 106, also: ["A large question ended with no answer at all"], fixable: true }),
    problem("r4", "Repairs of the joined work went in circles", { state: "sent", url: "https://github.com", sentAt: t(-90000) }),
    problem("r5", "The Checker ended without an answer", { state: "known", url: "https://github.com" }),
    problem("r6", "kit map failed on pricing_rules.py", { stopped: true, why: ["it names a file of a project"] }),
  ],
  held: [{ key: "a", state: "held", text: "A repair of failed checks was thrown away whole, although it had solved a part of them." }, { key: "b", state: "too early", text: "The hidden tests were sent back because they quote no promise." }],
  learned: { using: ["judge"], did: [{ at: t(-200000), text: "The Judge works with better instructions.", more: "They got 2 of your earlier cases right that the old ones got wrong, and lost none. That was confirmed on cases kept apart for it. Only on this computer. If a later run shows that they do worse, \"improve learn\" brings the old ones back. Off brings them back now." }] },
};
let config = merge(DEFAULTS, {
  roles: { council: ["claude-opus-*", "gemini-*"], reviewer: ["claude-opus-*", "gemini-*"], manager: ["claude-sonnet-*", "gemini-*"], worker: ["*deepseek*", "*kimi*", "claude-sonnet-*", "gpt-*"] },
  providers: fresh ? {} : { codex: true },
  contribute: process.env.CONTRIBUTE ?? "auto",
});
// Show & Tell: a build has a report so far and, once done, the final one; a decided question has a final one. REPORT=off: none. REPORT=late: the final one comes 5 s after the page asks for a report.
const DIR = `C:\\Users\\you\\.mnm\\runs\\${RUN}\\`;
const flow = (title, nodes, edges) => ({ kind: "flow", title, nodes: nodes.map(([id, label, state = "plain"]) => ({ id, label, state })), edges: edges.map(([from, to, label]) => ({ from, to, ...(label && { label }) })) });
const details = { kind: "details", title: "Technical details", items: [{ title: "Outcome", lines: [`Run: ${RUN}`, "Branch: mnm/email-login", "Size: 14 files, 612 lines added, 48 removed"] }, { title: "Files changed", lines: Array.from({ length: 14 }, (_, i) => `src/login/part-${i + 1}.ts`) }, { title: "Checks", lines: ["test: npm test, 50 passed, 0 failed", "harsh tests: node --test tests/evil, 9 passed, 0 failed"] }] };
const parts = [["api", "API", "ok"], ["ui", "Screens", "ok"], ["mail", "Email", "bad"]];
const team = flow("How the team worked", [["goal", "Email login with a reset flow"], ...parts, ["join", "Put together", "ok"], ["checks", "Automatic checks: passed in round 3", "ok"], ["review", "Double-check by another AI", "ok"], ["out", "Done, but not everything could be checked", "unsure"]], [...parts.flatMap(([id]) => [["goal", id], [id, "join"]]), ["join", "checks"], ["checks", "review"], ["review", "out"]]);
const tasks = flow("How the parts fit together", [["a1", "Login route"], ["a2", "Reset route"], ["a3", "Log out"], ["u1", "Login form"], ["u2", "Reset form"], ["m1", "Email text"], ["m2", "Send email"]], [["a1", "a2"], ["a1", "a3"], ["a1", "u1"], ["a2", "u2"], ["u1", "u2"], ["m1", "m2"]]);
const minutes = (title, ...items) => ({ kind: "bars", title, unit: "minutes", items: items.map(([label, value]) => ({ label, value, say: value < 1 ? "under a minute" : `${value} min` })) });
const cost = { kind: "bars", title: "What it cost", unit: "dollars", items: [{ label: "gpt-5.6-sol", value: 2.05, say: "$2.05" }, { label: "claude-opus-5-5", value: 0.97, say: "$0.97" }, { label: "kimi-k3", value: 0, say: "price unknown" }], note: "These are API prices, at least. With a subscription it is no extra bill." };
const REPORTS = {
  "step-1-build": { final: false, step: "build", ok: null, title: "So far: Building is done", verdict: "Still working", blocks: [
    { kind: "text", title: "What just happened", text: "Building is done. It took 24.5 minutes.", items: ["The login page now works.", "Password reset works."] },
    flow("What is done so far", [["asked", "Asked for: Add email login with a reset flow"], ["n1", "Now: The login page works.", "unsure"], ["n2", "Now: The reset email is written.", "unsure"]], [["asked", "n1", "People need a way in that they can't forget."], ["asked", "n2", "Without the email nobody can reset anything."]]),
    tasks, minutes("Where the time went", ["Asking", 0.4], ["Planning", 3.2], ["Building", 24.5]), { kind: "text", title: "What comes next", text: "Putting it together" }, details] },
  report: { final: true, step: null, ok: true, title: "Email login with a reset flow", verdict: "Done, but not everything could be checked", blocks: [
    { kind: "text", title: "What came out", text: "People can log in with their email now, and get back in when they forget the password.", items: ["Most people who left had forgotten their password.", "The old page had no way back in."] },
    flow("What is different now, and why", [["b1", "Before: Who forgot the password was locked out for good"], ["n1", "Now: A link by email lets them pick a new one", "unsure"], ["b2", "Before: A reset link worked again and again"], ["n2", "Now: Each link works once, for one hour", "unsure"], ["b3", "Before: The mailer gave up when the mail server was busy"], ["n3", "Now: It tries again twice", "unsure"]], [["b1", "n1", "Four in ten people who stopped using the shop had only lost their password."], ["b2", "n2", "Anybody who found an old email could have taken over the account."], ["b3", "n3", "A reset email that never comes is the same as no reset at all."]]),
    { kind: "table", title: "Checks, before and after", head: ["Check", "First try", "At the end"], rows: [["Code style", "✅ passed", "✅ passed"], ["The project's own tests", "❌ failed", "✅ passed"], ["Hidden tests", "❌ failed", "✅ passed"], ["Types", "⚠️ failed before this work too", "⚠️ failed before this work too"]] },
    { kind: "bars", title: "Tests passed in each round", unit: "tests", items: [["Round 1", 54, 58], ["Round 2", 59, 60], ["Round 3", 59, 59]].map(([label, value, of]) => ({ label, value, of, say: `${value} of ${of}` })) },
    { kind: "text", title: "What is left or uncertain", items: ["Nobody sent a real email yet.", "1 thing could not be checked", "The work waits on its own branch. Nothing was merged."] },
    { kind: "text", title: "How it was done", text: "Three teams built the routes, the screens and the email side by side. Another AI wrote tests they never saw." },
    team, tasks, minutes("Where the time went", ["Asking", 0.4], ["Planning", 3.2], ["Building", 24.5], ["Testing", 6.1]), cost, details] },
};
const DECIDED = { final: true, step: null, ok: true, title: "Which cache the trainer should use", verdict: "Answered, and it held when tested", blocks: [
  { kind: "text", title: "What came out", text: "Keep the last 64 batches in memory, and stop saving them to disk." },
  flow("What was decided, and why", [["r1", "Waiting for the disk took most of the time.", "ok"], ["r2", "64 batches fit in memory with room to spare.", "ok"], ["r3", "It also helps on the real box.", "unsure"], ["d", "Decided: Keep the last 64 batches in memory.", "ok"]], [["r1", "d"], ["r2", "d"], ["r3", "d"]]),
  { kind: "table", title: "What was chosen", head: ["Option", "Chosen", "Why"], rows: [["Keep 64 batches in memory", "✅ yes", "Reading from disk was three quarters of each step."], ["A bigger disk cache", "no", "It was no faster than no cache at all."]] }, details] };
if (process.env.SCENE === "decided") REPORTS.report = DECIDED;
const reported = (file, at) => ({ at, type: "report", file, path: `${DIR}${file}.md`, title: REPORTS[file].title, final: REPORTS[file].final, ...(REPORTS[file].step && { step: REPORTS[file].step }), plain: REPORTS[file].final ? "The report is ready." : "A report on the work so far is ready." });
if (ML) REPORTS.report = story.report;
else if (process.env.REPORT !== "off" && !process.env.CROWD) {
  if (events.some((e) => e.type === "phase" && e.phase === "build")) events.splice(events.findLastIndex((e) => e.type === "job") + 1, 0, reported("step-1-build", t(95)));
  const end = events.findIndex((e) => e.type === "end" && !e.outcome);
  if (end > 0 && process.env.REPORT !== "late") events.splice(end, 0, reported("report", events[end].at));
}
const row = (id, free = false) => ({ id, provider: id.split(":")[0], free });
const pick = (id) => ({ id, score: 0.8, why: "Best score" });
const models = () => ({
  providers: [
    { id: "claudeAgent", name: "Claude", quota: { left: 82 }, speeds: ["fast"] },
    { id: "codex", name: "Codex", quota: { left: 12 }, speeds: ["fast", "ultrafast"] },
    { id: "antigravity", name: "Antigravity", quota: { left: 35 } },
    { id: "opencode", name: "OpenCode", quota: null },
  ].map((p) => ({ ...p, enabled: config.providers[p.id] !== false })),
  models: [row(O), row(S5), row(G), row(A), row(D, true), row(K), { ...row("opencode:llamacpp/qwen3.5-9b"), local: "off" }],
  picks: { council: [pick(O), pick(G)], manager: [pick(S5), pick(G)], easy: [pick(D), pick(K)], medium: [pick(D)], hard: [pick(S5), pick(A)] },
});

const OLD = "1f3a9c27d0".padEnd(40, "0"), NEW = "9b21e07f44".padEnd(40, "0"), VERSION = process.env.VERSION ?? "current";
let update = { commit: VERSION === "unknown" ? null : OLD, installedAt: t(0), clean: VERSION !== "mixed", installing: false, current: false, newer: null, why: null, failed: false, ...(VERSION === "unknown" && { fix: "npx -y github:8bitgfx/mnm swarm setup" }) };
// One mod waits, one is on with a screen, one warns, one has an update, one is off. Long names and commands on purpose.
const SCREEN = `<!doctype html><html><head><title>GPU</title><style>
  b { font-size: 28px; } .bar { height: 8px; border-radius: 4px; background: rgb(128 128 128 / .25); } .bar i { display: block; height: 100%; border-radius: 4px; background: #0a84ff; }
  p { margin: 8px 0; } button { font: inherit; padding: 8px 14px; border: 0; border-radius: 99px; } ul { padding-left: 18px; }
</style></head><body><b id="left">Waiting</b><p id="said"></p><div class="bar"><i id="bar" style="width:0"></i></div><ul id="runs"></ul><button id="stop">Stop the GPU</button>
<script>
  const at = (id) => document.getElementById(id), size = () => parent.postMessage({ type: "mnm-height", px: document.body.scrollHeight + 24 }, "*");
  addEventListener("message", ({ data: d }) => {
    if (d?.type !== "mnm-state") return;
    at("left").textContent = (d.status?.data?.hours ?? "?") + " hours left"; at("said").textContent = "Theme " + d.theme + ". " + (d.status?.text ?? "");
    at("bar").style.width = (d.status?.data?.used ?? 0) + "%"; at("runs").replaceChildren(...d.runs.map((r) => Object.assign(document.createElement("li"), { textContent: r.goal }))); size();
  });
  at("stop").onclick = () => parent.postMessage({ type: "mnm-act", action: "stop" }, "*");
  parent.postMessage({ type: "mnm-ready" }, "*");
</script></body></html>`;
// ASKS=1: an agent asks for a key.
let myKeys = [{ name: "HF_TOKEN", about: "Downloads models and data from Hugging Face", at: new Date().toISOString(), used: new Date(Date.now() - 7200000).toISOString(), safe: true }, { name: "RUNPOD_API_KEY", about: "", at: new Date().toISOString(), used: null, safe: true }];
let keyAsks = process.env.ASKS ? [{ name: "WANDB_API_KEY", why: "Draws the training curves of the refiner while it runs", by: "Your agent", url: "https://wandb.ai/authorize", at: new Date().toISOString(), had: false }] : [];
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
let mods = process.env.MODS === "none" ? [] : [
  { id: "colab-gpu", name: "Colab GPU", about: "Shows how long your Colab GPU still runs, and stops it.", version: "1.0.0", state: "on", from: "https://github.com/someone/mnm-colab", runs: ["node watch.mjs", "node stop.mjs", "node longer.mjs"], panel: true, skill: true,
    actions: [{ id: "stop", label: "Stop it", confirm: "Stop the GPU? What runs on it is lost." }, { id: "longer", label: "Keep it two hours longer" }], status: { level: "ok", text: "Runs since 09:12, 3 hours left", at: ago(2), data: { hours: 3, used: 62 } } },
  { id: "spend-watch", name: "Spending watchdog for every cloud account that this computer knows about", about: "Warns you before a cloud bill grows past the limit that you set for it.", version: "0.9.4", state: "on", from: "C:\\code\\my-mods\\spend-watch", runs: ["node watch.mjs --limit 25"], panel: false, skill: false,
    actions: [], status: { level: "warn", text: "RunPod is at $21.40 of the $25.00 you allowed this month, and two machines named training-long-context-experiment-0007 still run", at: ago(4) } },
  { id: "disk-guard", name: "Disk guard", about: "Says when the disk is nearly full.", version: "1.1.0", state: "on", from: "C:\\code\\my-mods\\disk-guard", runs: ["node watch.mjs"], panel: false, skill: false, actions: [], status: { level: "bad", text: "It didn't answer within 60 seconds", at: ago(1) },
    update: { version: "1.2.0", hash: "h2", runs: ["node watch.mjs --all-drives"] } },
  { id: "release-notes", name: "Release notes", about: "", version: "2.0.1", state: "off", runs: [], panel: false, skill: true, actions: [] },
  { id: "runpod", name: "RunPod-tracker-with-automatic-shutdown-and-a-very-long-unbreakable-name", about: "Shows each RunPod machine, what it costs per hour, and turns off the ones that nobody has used for a while.", version: "1.0.0", state: "waiting", hash: "h1",
    from: "https://github.com/a-rather-long-organisation-name/mnm-runpod-tracker-with-automatic-shutdown.git#3f9c1b7a4d2e", panel: true, skill: true, actions: [{ id: "off", label: "Turn all off", confirm: "Turn off every machine?" }],
    runs: ["node watch.mjs --every-machine --idle-minutes 30 --token-file C:\\Users\\you\\.runpod\\a-folder-with-a-long-name\\token.txt --report=json --include-stopped", 'powershell -NoProfile -Command "Get-Content machines.json | ConvertFrom-Json | ForEach-Object { runpodctl stop pod $_.id }"'] },
];
if (ML) { ({ keys: myKeys } = story.keys()); keyAsks = process.env.ASKS ? story.keys().asks : []; mods = story.mods().filter((m) => !m.ask || process.env.MODASK); }
const NEEDS = [{ kind: "key", name: "RUNPOD_API_KEY", why: "Reads your pods and balance, and stops pods when you press the button", url: "https://console.runpod.io/user/credentials", have: false }, { kind: "cli", name: "runpodctl", why: "Lets your agents start and use pods", install: "conda install conda-forge::runpodctl", url: "https://docs.runpod.io/runpodctl/overview", optional: true, have: false }];
// MODASK=1: an agent asks for a mod. MODASK=needs: one that needs a key. USED=1: the job uses two mods.
if (process.env.MODASK && !ML) mods = [...mods, { id: "gpu-watch", name: "This computer's GPU", about: "Shows how full, hot and busy your graphics card is. It only looks.", version: "1.0.0", state: "waiting", hash: "h9", from: "https://github.com/8bitgfx/mnm-mods", official: process.env.MODASK !== "other", runs: ["node watch.mjs"], panel: true, skill: true, actions: [], ...(process.env.MODASK === "needs" && { name: "RunPod", id: "runpod2", about: "Shows which pods are on, what they cost and how long your money lasts.", needs: NEEDS }),
  ask: { why: "Checks that the card has room before the refiner starts training", by: "MnM's team", at: new Date().toISOString() } }];
if (process.env.USED) mods = mods.map((m) => (["colab-gpu", "spend-watch"].includes(m.id) ? { ...m, used: { chat: new Date().toISOString() } } : m));
const LIBRARY = process.env.LIBRARY;
const shop = LIBRARY === "none" || LIBRARY === "gone" ? [] : [
  { id: "colab-gpu", name: "Colab GPU", about: "Shows how long your Colab GPU still runs, and stops it.", version: "1.0.0", runs: ["node watch.mjs", "node stop.mjs"], hash: "l1", panel: true, skill: true },
  { id: "disk-guard", name: "Disk guard", about: "Says when the disk is nearly full.", version: "1.1.0", runs: ["node watch.mjs"], hash: "l2", panel: false, skill: false, have: "other" },
  { id: "release-notes", name: "Release notes", about: "Writes what changed since the last release, in words that people who use it understand.", version: "2.1.0", runs: [], hash: "l3", panel: false, skill: true },
  { id: "train-watch", name: "Training-run-watchdog-with-loss-curves-and-early-stopping", about: "Follows a training run, draws its loss, and tells you when it stops learning, so you don't pay for a night in which nothing happens.", version: "0.4.0", runs: ["node watch.mjs --every 60 --logs C:\\Users\\you\\projects\\a-training-project-with-a-long-name\\logs\\latest.jsonl --patience 12"], hash: "l4", panel: true, skill: false },
  { id: "moved-on", name: "Build queue", about: "Shows which builds wait. Getting it fails once: it was changed meanwhile.", version: "1.0.0", runs: ["node queue.mjs"], hash: "l5", panel: true, skill: false },
];
const haveOf = (m) => { const mine = mods.find((x) => x.id === m.id && x.state !== "waiting"); return m.have ?? (!mine ? "no" : mine.version === m.version ? "yes" : "older"); };
let sharing = { on: false, there: 3 };
let rules = [{ id: "n_1", text: "Always ask before you add a package" }];
// CHECKS=1: code runs the checks right now.
if (process.env.CHECKS) events.push({ at: t(98), type: "checks", name: "build", checks: [{ name: "types", state: "ok" }, { name: "test", state: "now", percent: 40 }, { name: "lint", state: "wait" }] });
// SCENE=build with STILL=limit or STILL="gave up" shows a run that stands still.
if (process.env.STILL === "limit") events.push({ at: t(99), type: "wait", state: "waiting", why: "limit", until: t(999), plain: "Waiting for Claude's limit, continues at 14:00." });
if (process.env.STILL === "gave up") events.push({ at: t(99), type: "wait", state: "gave up", plain: "MnM tried to go on 3 times and it didn't help, so this run stands still. The reason: the provider cache is missing" });
const clients = new Set();
const push = (event) => { events.push(event); for (const c of clients) c.write(`data: ${JSON.stringify({ run: RUN, event })}\n\n`); };
const summary = () => ({ id: RUN, runId: "wf_8f3a", goal: events[0].goal, project: events[0].project, startedAt: events[0].at, endedAt: events.find((e) => e.type === "end")?.at ?? null, phase: [...events].reverse().find((e) => e.type === "phase")?.phase ?? null, ok: events.find((e) => e.type === "end")?.ok ?? null });

const day = (n) => new Date(Date.parse("2026-12-15T09:00:00Z") - n * 864e5).toISOString();
const library = [
  { id: "n_1", kind: "result", end: "works", text: "Login and password reset work, with 14 tests", by: "the Lead", model: O, run: RUN, at: day(0), files: [], from: ["n_2"] },
  { id: "n_3", kind: "experiment", end: "less", text: "Does caching the view projection matrix per frame save a third of the time?", why: "It saved 12%, not 33%", by: "a helper of the council", model: A, run: RUN, at: day(1), files: ["src/camera.ts"], from: ["n_4"] },
  { id: "n_2", kind: "plan", end: "works", text: "Build the login in three parts: API, screens and email", by: "the Lead", model: O, run: RUN, at: day(1), files: [], from: [] },
  { id: "n_5", kind: "mistake", end: "open", text: "src/reset.ts: a reset link still works after it was used", by: "the Checker", model: G, run: RUN, at: day(1), files: ["src/reset.ts"], from: [] },
  { id: "n_6", kind: "deadend", text: "Sending the mail inside the request: it timed out under load", by: "a builder", model: S5, run: RUN, at: day(2), files: ["src/mail.ts"], from: ["n_2"] },
  { id: "n_7", kind: "source", text: "Reversed depth keeps more precision far away from the camera", by: "a Helper", model: D, run: RUN, at: day(9), files: [], from: [] },
  { id: "n_4", kind: "decision", end: "thin", text: "Keep one camera matrix for each frame, and share it with the shadow pass", by: "the Lead", model: O, run: RUN, at: day(9), files: [], from: ["n_7"] },
  { id: "n_8", kind: "gotcha", text: "The tests need a free port 5432", by: "a builder", model: K, run: RUN, at: day(20), files: [], from: [] },
  { id: "n_9", kind: "goal", text: "Add a login with email and password", by: "", model: null, run: RUN, at: day(21), files: [], from: [] },
];
const FULL = "\n\nSteps\n- Draw 10,000 boxes for 600 frames with and without the cache\n- Compare the median frame time\n\nFound: 4.1 ms without, 3.6 ms with the cache, so 12% less. Four runs each, and the spread was 0.1 ms.\n\nIt tested this answer: keep one camera matrix for each frame";

let chats = {
  bots: process.env.CHAT === "none" ? [] : [{ id: "discord:1", chat: "discord", name: "Discord", serverName: "The workshop", me: { id: "1", name: "Ann" }, people: [{ id: "2", name: "Ben" }], state: "up", why: "", projects: [{ project: "C:\\code\\shop", url: "https://discord.com", note: "", ...(process.env.CHAT === "moved" && { trouble: "This project's tasks are in Slack already, in The club. Connect your bot to that one.", moved: { chat: "slack", name: "Slack", serverName: "The club" } }) }] }], // CHAT=moved: somebody moved the project
  setups: [],
  chats: [["discord", "Discord", "Bot token"], ["slack", "Slack", "App configuration token"]].map(([chat, name, key]) => ({ chat, name, key, page: "https://example.com", steps: ["Give the bot a name and create it.", "Copy its token.", "Paste it here."] })),
};
http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-MnM" }); return res.end(); }
  const p = new URL(req.url, "http://x").pathname;
  const json = (d, s = 200) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const data = body ? JSON.parse(body) : {};
    if (p === "/") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(fs.readFileSync(new URL("../../panel.html", import.meta.url))); }
    if (p === "/api/update/check") return json((update = { ...update, current: VERSION === "current", newer: VERSION === "newer" ? NEW : null }));
    if (p === "/api/update" && req.method === "POST") { update = { ...update, installing: true }; setTimeout(() => (update = { ...update, installing: false, commit: NEW, newer: null }), 4000); return json(update, 202); }
    if (p === "/api/update") return json(update);
    if (p === "/api/library") {
      const one = library.find((e) => e.id === new URL(req.url, "http://x").searchParams.get("id"));
      return json(one ? { id: one.id, full: one.text + (one.kind === "experiment" ? FULL : ""), opened: 0 } : { entries: library });
    }
    if (p.startsWith("/api/chat")) {
      if (p.endsWith("/key")) chats.setups = [{ chat: data.chat, name: "Discord", project: data.project, step: "server", url: "https://discord.com/oauth2/authorize?client_id=1", servers: [], error: "" }];
      if (p.endsWith("/off")) chats = { ...chats, bots: chats.bots.filter((b) => b.id !== data.id), setups: chats.setups };
      if (p.endsWith("/cancel")) chats = { ...chats, setups: chats.setups.filter((x) => x.chat !== data.chat) };
      if (p.endsWith("/people")) chats.bots[0].people = data.allow ? [...chats.bots[0].people, { id: data.user, name: data.name || data.user }] : chats.bots[0].people.filter((x) => x.id !== data.user);
      return json(p.endsWith("/start") ? { need: "key" } : chats);
    }
    if (p.startsWith("/api/keys")) {
      const name = String(data?.name ?? "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
      if (p.endsWith("/remove")) myKeys = myKeys.filter((k) => k.name !== data.name);
      else if (p.endsWith("/no")) keyAsks = keyAsks.filter((a) => a.name !== data.name);
      else if (req.method === "POST") { myKeys = [...myKeys.filter((k) => k.name !== name), { name, about: data.about, at: ago(0), used: null, safe: true }]; keyAsks = keyAsks.filter((a) => a.name !== name); }
      return json({ keys: myKeys, asks: keyAsks, ...(req.method === "POST" && { saved: name }) });
    }
    if (p.startsWith("/api/mods") && process.env.MODS !== "old") {
      const what = p.slice("/api/mods/".length), of = mods.find((m) => m.id === data.id), put = (more) => (mods = mods.map((m) => (m === of ? { ...m, ...more } : m)));
      if (what === "library") {
        if (LIBRARY === "old") return json({ error: "Not found" }, 404);
        const why = LIBRARY === "offline" ? "The library can't be reached. This is what was there at 09:12." : LIBRARY === "gone" ? "The library can't be reached. Are you online?" : undefined;
        return void setTimeout(() => json({ mods: shop.map((m) => ({ ...m, have: haveOf(m) })), at: ago(3), why }), LIBRARY === "slow" ? 3000 : 150);
      }
      if (what === "get") {
        const m = shop.find((x) => x.id === data.id);
        if (data.hash === "l5") { m.hash = "l6"; m.version = "1.0.1"; m.runs = ["node queue.mjs --all"]; return json({ error: "It changed since you looked. Look at it again" }, 409); }
        mods = [...mods.filter((x) => x.id !== m.id), { ...m, state: "on", from: "https://github.com/8bitgfx/mnm-mods", actions: [], hash: undefined, status: { level: "ok", text: "Just installed", at: ago(0) } }];
        return void setTimeout(() => json({ mods }), 400);
      }
      if (what.startsWith("screen")) return json({ html: SCREEN });
      if (what === "add" && !/[\\/]/.test(data.from)) return json({ error: "There is no mod.json in that folder" }, 400);
      if (what === "add") mods = [...mods, { id: `new-${mods.length}`, name: data.from.split(/[\\/]/).at(-1), about: "Added by hand.", version: "1.0.0", state: "waiting", hash: "h1", from: data.from, runs: ["node watch.mjs"], panel: false, skill: false, actions: [] }];
      if (what === "install") put({ state: "on", changed: false, ...(of.update && { version: of.update.version, runs: of.update.runs, update: undefined }), status: { level: "ok", text: "Just installed", at: ago(0) }, ...(ML && story.installed()) });
      if (what === "no") mods = mods.filter((m) => m !== of || m.update);
      if (what === "turn") put({ state: data.on ? "on" : "off" });
      if (what === "remove") mods = mods.filter((m) => m !== of);
      if (what === "check") put({ status: { ...of.status, at: ago(0) } });
      if (what === "act") { put({ status: { level: "ok", text: `Did "${data.action}"`, at: ago(0), data: { hours: 0, used: 100 } } }); return json({ ok: true, text: `Done: ${data.action}`, mods }); }
      return json({ mods });
    }
    if (p === "/api/share") return json(req.method === "PUT" ? (sharing = { ...sharing, on: data.on }) : sharing);
    if (p === "/api/pick-folder") return json({ path: "C:\\code\\picked" });
    // CONTRIBUTE=ask|off: what happens with problems in MnM itself (auto is the default). PROBLEMS=none: there are none. BLOCKED=1: GitHub isn't signed in.
// MNM_WAITING=1: a new panel waits, as after an update. It "goes in" once; the dock in T3 Code asks for that at a pause.
    if (p === "/api/health") return json({ ok: true, version: "fixture", news: process.env.MNM_NEWS ?? (waiting ? "MnM was updated. The new panel comes in by itself as soon as you pause, without a restart." : null), waiting });
    if (p === "/api/update/show") { const shown = waiting; waiting = false; console.log("update/show", shown); return json({ shown }); }
    if (p === "/api/runs" && req.method === "GET") return json(events.length ? [summary()] : []);
    if (p === `/api/runs/${RUN}`) return json({ id: RUN, events });
    if (p === `/api/runs/${RUN}/spend`) return json(ML ? story.spend : { agents: [{ who: "Checker", model: A, cached: 2.1e6, tokens: 2.3e6, usd: 1.84, context: { used: 161000, max: 258400 } }, { who: "Lead", model: O, cached: 1.2e6, tokens: 1.3e6, usd: 0.97, context: { used: 90000, max: 1e6 } }, { who: "Helper", model: A, cached: 3e5, tokens: 3.4e5, usd: 0.21, context: null }, { who: "Questioner", model: G, cached: 2e5, tokens: 2.2e5, usd: 0.13, context: { used: 37000, max: 1048576 } }], total: { tokens: 4.16e6, usd: 3.15, priced: true }, missing: 0 });
    if (p === `/api/runs/${RUN}/report`) {
      const there = events.filter((e) => e.type === "report"), asked = new URL(req.url, "http://x").searchParams.get("file");
      if (asked !== null && !/^[a-z0-9-]{1,80}$/.test(asked)) return json({ error: "Not a report's name" }, 400);
      const e = asked ? there.find((x) => x.file === asked) : (there.find((x) => x.final) ?? there.at(-1));
      if (!e) return json({ error: "No such report" }, 404);
      if (process.env.REPORT === "late" && !there.some((x) => x.final)) setTimeout(() => push(reported("report", new Date().toISOString())), 5000);
      const r = { run: RUN, file: e.file, at: e.at, ...REPORTS[e.file] };
      return json({ file: e.file, path: e.path, markdown: `# ${r.title}\n\n**${r.verdict}**\n`, report: r });
    }
    if (p === `/api/runs/${RUN}/explain`) { setTimeout(() => push({ ...simple, at: new Date().toISOString() }), 2500); return json({ ok: true }, 202); }
    if (p === "/api/models" || p === "/api/models/refresh") return json({ ...models(), scoresAt: { aa: Date.now() } });
    if (p.startsWith("/api/improve")) {
      if (p.endsWith("/send") || p.endsWith("/drop")) problems.items = problems.items.flatMap((r) => (r.id !== data.id ? [r] : p.endsWith("/drop") ? [] : [{ ...r, state: "sent", sentAt: new Date().toISOString(), url: "https://github.com" }]));
      if (p === "/api/improve" && req.method === "POST") problems.items = [{ id: `r${Date.now()}`, state: "new", text: data.text, url: null, why: [], stopped: false }, ...problems.items];
      return json(problems);
    }
    if (p === "/api/config" && req.method === "GET") return json(config);
    if (p === "/api/config") {
      for (const k of [...Object.keys(data), ...Object.keys(data.roles ?? {}).map((r) => `roles.${r}`)]) set.add(k);
      console.log("saved", JSON.stringify(data));
      return json((config = merge(config, data)));
    }
    if (p === "/api/setup") return json({ fresh: fresh && !set.size, set: [...set], workflows: !fresh || Date.now() - began > Number(process.env.WORKFLOWS ?? 1e9), usage: fresh ? ["Claude"] : [], scoresKey });
    if (p === "/api/setup/scores-key") { scoresKey = true; return json({ works: true }); }
    if (p === "/api/stream") { res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" }); res.write(": hello\n\n"); clients.add(res); res.on("close", () => clients.delete(res)); return; }
    if (p === `/api/runs/${RUN}/answer`) { push({ at: new Date().toISOString(), type: "question", id: data.wait.replace("ask-", ""), wait: data.wait, title: ask.title, state: "answered", choice: data.choice }); return json({ ok: true }); }
    if (p === "/api/rules" && req.method === "POST") rules = [...rules, { id: `n_${Date.now()}`, text: data.text }];
    if (p === "/api/rules/remove") rules = rules.filter((r) => r.id !== data.id);
    if (p.startsWith("/api/rules")) return json({ rules });
    if (p === `/api/runs/${RUN}/resume`) { push({ at: new Date().toISOString(), type: "resumed", plain: "You told it to go on." }); return json({ ok: true }); }
    if (p === `/api/runs/${RUN}/cancel`) { push({ at: new Date().toISOString(), type: "end", ok: false, branch: "mnm/email-login", summary: "Cancelled from the Swarm Inspector", unfinished: ["Reset route"], droppedTests: [], openFindings: [] }); return json({ ok: true }); }
    if (p === `/api/runs/${RUN}/tell`) { push({ at: new Date().toISOString(), type: "steer", from: "The user", to: data.to, text: data.text }); if (data.to !== "all") setTimeout(() => push({ at: new Date().toISOString(), type: "reply", who: data.to, text: "Got it. I'll work that in." }), 1500); return json({ ok: true }, 202); }
    if (p === "/api/runs" && req.method === "POST" && process.env.REFUSE) return json({ error: process.env.REFUSE, advice: true }, 400);
    if (p === "/api/runs" && req.method === "POST") return json({ ok: true }, 202);
    json({ error: "Not found" }, 404);
  });
}).listen(PORT, "127.0.0.1", function () { console.log(`fixture on http://127.0.0.1:${this.address().port}`); });
