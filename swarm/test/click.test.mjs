// Clicks through the real panel in a browser, with everything behind it running (live.mjs), and looks at what the user sees.
// Skipped where no Edge or Chrome is installed.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { browser, open } from "./browser.mjs";
import { localFetch, project, sized } from "./fake-swarm.mjs";
import { live } from "./live.mjs";
import { runFile } from "../mnm/run/runs.mjs";

const lead = ({ dir, brief }) => (/Plan this work/.test(brief)
  ? { summary: "Adds numbers.", contract: "src/add.js", acceptance: ["works"], lanes: [{ id: "core", title: "Core", goal: "add", tasks: [] }] }
  : { worktree: dir, decision: "Use A.", why: "Fast.", claims: [{ text: "A is fast", how: "ran it" }], rejected: [], unsure: [], next: [] });
const check = () => ({ verdicts: [{ n: 1, state: "held", how: "tried" }] });
const agents = {
  ...sized("small", [
    { context: "We found two ways to speed up this page, and your choice sets which one comes first.", question: "Faster at what?", choices: ["Reading", "Writing"] },
    { context: "The two options trade off memory use against startup speed. Pick what matters more to you.", question: "Which matters more here?", choices: ["Lower memory", "Faster startup"] },
  ]),
  lead, check,
};
const OWN = "In my own words";

/** `play` gets everything there is (live.mjs), the page with a project chosen, and that project's folder. */
const click = (name, options, play) => test(name, { skip: browser() ? false : "no Edge or Chrome here", timeout: 600000 }, async (t) => {
  const m = await live({ agents, ...options }), dir = project();
  t.after(() => m.close());
  const page = await open(`${m.url}/?project=${encodeURIComponent(dir)}`);
  t.after(() => page.close());
  // The first-run screen shows while this computer has no runs, and each server can be a new address.
  if ((await (await localFetch(`${m.url}/api/setup`)).json()).fresh) await page.click("Skip");
  await play(m, page, dir, t);
  assert.deepEqual(page.errors, []);
});
/** The user's agent starts a job, as it does from the chat. */
const begin = async (m, dir, goal = "Which one?", options = {}) => {
  const r = await localFetch(`${m.url}/api/runs`, { method: "POST", headers: { "Content-Type": "application/json", "X-MnM": "1" }, body: JSON.stringify({ project: dir, goal, options: { mode: "plan", ...options } }) });
  assert.equal(r.status, 202);
};
const signals = (m) => m.asked.filter((a) => a[1] === "signal").map((a) => JSON.parse(a[2]));
const dots = (page) => page.js(`!!document.querySelector(".m-sheet .m-typing")`);

click("every way to answer reaches the run, and what is typed outlives a restart and a reload", {}, async (m, page, dir) => {
  await begin(m, dir);
  await page.says("Faster at what?");
  await page.click("Writing");
  await page.says("Which matters more here?");
  assert.deepEqual(signals(m), [{ choice: "Writing" }]);

  const words = "-- \"slow\" 🐝";
  await page.type(OWN, words);
  await m.stop();
  await page.says("Offline");
  await m.start();
  await page.says("Which matters more here?");
  assert.equal((await page.look(OWN)).value, words, "after a restart");
  await page.reload();
  await page.says("Which matters more here?");
  assert.equal((await page.look(OWN)).value, words, "after a reload");

  m.refuse = (a) => (a[1] === "signal" ? "T3 Code is closed" : null);
  await page.click("Answer");
  await page.sees("That didn't go through. Try again.");
  assert.equal((await page.look(OWN)).value, words, "after a refusal");
  m.refuse = null;
  await page.click("Answer");
  await page.says("Decided");
  assert.deepEqual(signals(m).at(-1), { choice: OWN, reason: words });
});

click("Build this shows at once and hands the answer over", { slow: 1500 }, async (m, page, dir) => {
  await begin(m, dir);
  await page.click("Enough questions, you decide");
  await page.says("Decided");
  assert.deepEqual(signals(m), [{ choice: "You decide" }]);

  await page.click("Build this");
  await page.sees("Starting");
  assert.equal(await page.has("Build this"), false, "it can't be started twice");
  await page.says("Faster at what?");
  assert.equal(m.runs.size, 2);
  const { input } = m.last();
  assert.equal(input.options.mode, "build"); assert.equal(input.goal, "Which one?"); assert.match(input.notes, /^Use A\./);
  await page.click("More"); await page.click("Stop"); await page.click("Yes, stop");
  await page.says("Stopped");
});

click("talking to somebody: the dots stop, and what goes wrong says why", { reply: (_, text) => { if (text.includes("boom")) throw new Error("The thread is busy"); return "Because it is."; } }, async (m, page, dir) => {
  m.held.add("check");
  await begin(m, dir);
  await page.says("Faster at what?");
  await page.click("Checker");
  await page.type("Message Checker", "Use less memory");
  await page.click("Send");
  await page.says("Use less memory");
  assert.equal(await dots(page), false, "nobody answers while at work");
  await m.until("Checker at work", () => m.last().t3?.seen.some((s) => s.name === "check"));
  await m.go("check");
  await page.says("They answer here");
  assert.equal(await dots(page), false, "nor afterwards");

  await page.type("Message Checker", "Why?");
  await page.click("Send");
  await page.says("Because it is.");
  await page.type("Message Checker", "boom");
  await page.click("Send");
  await page.says("No answer came back.");
  assert.equal(await dots(page), false);

  await page.type("Message Checker", "x".repeat(300));
  await page.click("Always", { only: "[role=switch]" });
  await page.click("Send");
  await page.sees("A rule can be 240 characters long");
});

click("in Settings every outcome is in sight", {}, async (m, page) => {
  await page.click("More"); await page.click("Settings");
  // Which jobs the tabs show: three choices, the picked one plain to see, and kept after a reload.
  await page.click("Tabs and history show", { only: "summary" });
  await page.click("This chat", { only: "[role=radio]" });
  await page.says("Only the jobs started from the chat on screen.");
  assert.equal(await page.js(`JSON.parse(localStorage["mnm.swarm-inspector.v2"]).state.scope`), "chat");
  await page.click("Everywhere", { only: "[role=radio]" });
  await page.click("Steps", { only: "summary" });
  await page.sees("Asks you only what the team can't decide");
  await page.click("Your rules", { only: "summary" });
  await page.type("A new rule", "z".repeat(300));
  await page.click("Add this rule");
  await page.sees("A rule can be 240 characters long");
  await page.click("Problems with MnM", { only: ".m-row" });
  await page.sees("Nothing is sent before you say so."); // nobody chose yet
  await page.click("Auto", { only: "[role=radio]" });
  await page.sees("You don't have to do anything");
  await page.click("Ask", { only: "[role=radio]" });
  await page.says("Nothing is sent before you say so.");
  const idea = "Sort the history by project please";
  for (let i = 0; i < 2; i++) { // removed, and then meant after all
    await page.type("Tell us about MnM", idea);
    await page.click("Note");
    await page.sees("It is on the list below");
    await page.click(idea, { only: ".m-row" });
    if (!i) await page.click("Remove", { only: ".m-report button" });
  }
  await page.click("Done"); await page.click("More"); await page.click("Settings");
  await page.click("Steps", { only: "summary" });
  await m.stop();
  await page.click("Ask questions", { only: "[role=switch]" });
  await page.sees("That change wasn't saved");
  await page.until("the switch to go back", async () => (await page.look("Ask questions", "[role=switch]")).on);
  await m.start();
});

/** A run that something else wrote, as this server finds it. */
const written = (id, events) => { fs.mkdirSync(path.dirname(runFile(id)), { recursive: true }); fs.writeFileSync(runFile(id), events.map((e) => `${JSON.stringify(e)}\n`).join("")); };
const at = (s) => new Date(Date.now() + s * 1000).toISOString();

const OLD = "old-run";

click("the finish comes once, when a job ends in front of you, and never again when you come back to it", {}, async (m, page, dir) => {
  // Another window has the focus, and notifications are allowed.
  await page.js(`window.notes = []; document.hasFocus = () => false; window.Notification = class { static permission = "granted"; constructor(title, o) { window.notes.push([title, o.body]); } close() {} }`);
  await begin(m, dir, "Which one?");
  await page.says("Faster at what?");
  await page.js(`window.notes = []`);
  await page.click("Enough questions, you decide");
  await page.says("Decided");
  await page.until("the notification", async () => (await page.js("window.notes.length")) === 1);
  assert.match(await page.js("window.notes[0].join(' ')"), /^MnM: Which one\? Decided\. /);
  const finishes = () => page.js(`document.querySelectorAll(".m-ripple, .m-party").length`);
  // An old job, opened again, plays nothing.
  written(OLD, [{ at: at(-9000), type: "start", mode: "plan", goal: "An old one", project: dir }, { at: at(-8000), type: "end", ok: true, answer: { decision: "Use B." } }]);
  await page.click("More"); await page.click("History");
  await page.click("An old one", { only: ".m-day .m-row .m-one" });
  await page.says("Use B.");
  assert.equal(await finishes(), 0, "an old job");
  await page.click("Which one?", { only: ".m-jobs button" });
  await page.says("Decided");
  assert.equal(await finishes(), 0, "coming back");
  await page.reload();
  if (await page.has("Skip")) await page.click("Skip"); // the first-run screen comes back while nothing runs
  await page.says("Decided");
  assert.equal(await finishes(), 0, "after a reload");
  assert.equal(await page.js("window.notes?.length ?? 0"), 0, "no second notification");
  fs.rmSync(runFile(OLD));
});

click("a narrow panel: the price stays on one line, and a tap shows who made a model dear", {}, async (m, page) => {
  await page.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 860, deviceScaleFactor: 1, mobile: false });
  // As an older server says it: no list for each model.
  const agents = [["Harsh test writer", 1111.02], ["Reviewer", 1.4]].map(([who, usd]) => ({ who, model: "codex:gpt-5.6-sol", usd, tokens: 1e6 }));
  await page.js(`{ const real = window.fetch; window.fetch = (u, o) => String(u).endsWith("/spend") ? Promise.resolve(new Response(${JSON.stringify(JSON.stringify({ agents, total: { tokens: 2e6, usd: 1112.42, priced: false } }))})) : real(u, o); }`);
  written(OLD, [{ at: at(0), type: "start", mode: "plan", goal: "An old one", project: "/p" }, { at: at(1), type: "novel" }, { at: at(1), type: "said" }, { at: at(2), type: "said", who: "Lead", plain: "word ".repeat(200) }, { at: at(3), type: "end", ok: true, answer: { decision: "Use A." } }]);
  await page.says("An old one"); // the job of an earlier test may still be on screen, with the same answer
  await page.says("Use A.");
  await page.says("$1112+");
  const tall = await page.js(`(() => { const r = document.createRange(); r.selectNodeContents([...document.querySelectorAll(".m-used b")].at(-1)); return r.getClientRects().length; })()`);
  assert.equal(tall, 1);
  await page.click("What this run used");
  await page.says("2 AIs");
  assert.equal(await page.seen("Harsh test writer"), false, "only on demand");
  await page.click("GPT 5.6 Sol", { only: ".m-model" });
  await page.sees("Harsh test writer");
  await page.click("Done");
  // What is long can be opened, and what is short has no button that does nothing.
  await page.click("Chat");
  await page.click("Show all");
  await page.says("Show less");
  assert.equal(await page.js(`document.querySelectorAll(".m-sheet .m-rest").length`), 1);
  // The keyboard stays inside the sheet.
  for (let i = 0; i < 12; i++) { await page.key("Tab"); assert.equal(await page.js(`!!document.activeElement.closest(".m-sheet")`), true); }
  await page.key("Escape");
  fs.rmSync(runFile(OLD));
});

click("stopping says so, and the goal goes back in the chat for another try", {}, async (m, page, dir) => {
  assert.equal(await page.js(`document.querySelectorAll(".m-panel textarea").length`), 0, "the main page has no box to type in");
  m.held.add("check");
  await begin(m, dir);
  await page.says("Faster at what?");
  await page.click("More"); await page.click("Stop");
  await page.sees("Stop the team?");
  await page.click("Yes, stop");
  await page.says("You stopped this job.");
  assert.equal(await page.has("Explain it simply"), false, "there is nothing to explain");
  await page.js(`navigator.clipboard.writeText = async (t) => { window.copied = t; }`);
  await page.click("Put it back in the chat");
  await page.sees("Paste it in your chat");
  assert.equal(await page.js("window.copied"), "Ask MnM: Which one?");
  // A short break, as in an update, isn't worth a word. A long one is, and what has ended can still be read.
  await page.js(`new MutationObserver(() => { if (document.body.innerText.includes("Offline")) window.slept = true; }).observe(document.body, { subtree: true, childList: true, characterData: true })`);
  await m.stop(); await m.start();
  await page.wait(1500);
  assert.equal(await page.js("window.slept"), undefined);
  await m.stop();
  await page.says("Offline");
  assert.match(await page.text(), /You stopped this job/);
  await m.start();
});

click("a long list of jobs: an earlier one opens from the history, and the others are tabs", {}, async (m, page) => {
  const end = (decision, more) => ({ type: "end", ok: true, answer: { decision, claims: [{ text: "It is fast", state: "novel" }, null], why: "Fast.", ...more } });
  const run = (id, s, goal, decision) => written(id, [{ at: at(s), type: "start", mode: "plan", goal, project: "/p" }, { at: at(s + 1), type: "said", who: "Lead", model: "a:b" }, { ...end(decision), at: at(s + 2) }]);
  run("an-earlier-run", 1000, "The earlier one", "Use B.");
  run("a-later-run", 2000, "The later one", "Use C.");
  await page.says("Use C.");
  await page.click("More"); await page.click("History");
  await page.sees("Today");
  await page.click("The earlier one", { only: ".m-day .m-row .m-one" });
  await page.says("Use B.");
  await page.click("The later one", { only: ".m-jobs button" });
  await page.says("Use C.");
  // The arrow keys choose, and there is one stop for Tab.
  await page.click("More"); await page.click("Settings");
  assert.equal(await page.js(`document.querySelectorAll("[aria-label='Reasoning level'][role=radiogroup] [tabindex='0']").length`), 1);
  await page.click("Fast", { only: "[role=radio]" });
  await page.key("ArrowRight");
  assert.equal(await page.js(`document.activeElement.innerText`), "Auto");
  await page.click("Done");
  // Before anybody has said a word, it says who is at work and on what, and for how long.
  written("a-new-run", [{ at: new Date(Date.now() - 300000).toISOString(), type: "start", mode: "plan", goal: "A new one" }, { at: at(0), type: "thinking", who: "Questioner" }]);
  await page.click("A new one", { only: ".m-jobs button" });
  await page.says("Asks what the plan rests on, and comes back when repairs go in circles");
  await page.says("1 AI working · 5 min");
  for (const id of ["an-earlier-run", "a-later-run", "a-new-run"]) fs.rmSync(runFile(id));
});

/** T3 Code's window: it carries the other computer's port to this one, and asks as T3 Code, whatever page is open. */
async function tunnel(to) {
  const app = "t3code://app", door = http.createServer((req, res) => {
    const out = http.request(`${to}${req.url}`, { method: req.method, headers: { ...req.headers, host: new URL(to).host, origin: app } }, (r) => {
      res.writeHead(r.statusCode, { ...r.headers, "access-control-allow-origin": req.headers.origin ?? app });
      r.pipe(res); r.on("error", () => res.destroy());
    });
    out.on("error", () => res.destroy()); res.on("close", () => out.destroy()); req.pipe(out);
  });
  await new Promise((ok) => door.listen(0, "127.0.0.1", ok));
  return { port: door.address().port, close: () => { door.closeAllConnections(); door.close(); } };
}

click("a chat on another computer: the panel stays, lists that computer's jobs, opens one from there, and answers reach it", {}, async (here, page, dir) => {
  const there = await live({ agents }), door = await tunnel(there.url);
  try {
    await begin(there, dir);
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.desktopBridge = { preview: { forwardPort: async () => ({ localPort: ${door.port} }) } };` });
    await page.js(`location.hash = "#/pc-2/chat-1"`);
    await page.reload();
    await page.until("the other computer", () => page.js(`performance.getEntriesByType("resource").some((r) => r.name.includes(":${door.port}/api/runs"))`));
    // Moving to that chat doesn't change what is on screen: both servers here read one folder of runs, so what is fetched tells them apart.
    const fetched = () => page.js(`performance.getEntriesByType("resource").filter((r) => r.name.includes(":${door.port}/api/runs/")).length`);
    await page.wait(1500);
    assert.equal(await fetched(), 0);
    await page.click("More"); await page.click("History");
    await page.sees("Other computer");
    await page.js(`[...document.querySelectorAll(".m-day .m-row")].find((e) => e.innerText.includes("Other computer")).click()`);
    await page.until("the job from the other computer", async () => (await fetched()) > 0);
    await page.says("Faster at what?");
    await page.click("Writing");
    await page.says("Which matters more here?");
    assert.deepEqual([signals(there), signals(here)], [[{ choice: "Writing" }], []]);
    // It stays there when the chat on screen changes.
    await page.js(`location.hash = "#/pc-1/chat-2"`);
    await page.wait(1500);
    await page.says("Which matters more here?");
    door.close();
    await page.says("MnM isn't reachable on the other computer.");
  } finally { door.close(); await there.close(); }
});

click("Report shows the pictures of a job that ended, and a job without a report has no such button", {}, async (m, page, dir) => {
  await begin(m, dir, "Which report?", { ask: false });
  await page.says("Which report?"); // until then an earlier job is on screen, with a report of its own
  await page.until("the Report button", () => page.has("Report"));
  await page.click("Report");
  const picture = `document.querySelector('.m-sheet section[aria-label="What was decided, and why"]')?.innerText`;
  assert.match(await page.until("the picture of the answer", () => page.js(picture)), /A is fast\s+Decided\s+Use A\./);
  assert.equal(await page.has("Copy the report"), true);
  assert.equal(await page.has("Copy where it is"), true);
  await page.key("Escape");
  await page.until("the sheet to close", () => page.js(`!document.querySelector(".m-sheet")`));

  await begin(m, dir, "And without one?", { ask: false, showAndTell: false });
  await page.says("And without one?");
  await m.until("the second job to end", () => m.events(m.last().id).some((e) => e.type === "end"));
  await page.says("Use A.");
  await page.until("no Report button", async () => !(await page.has("Report")) && !(await page.has("Report so far")));
});

click("what is about the job is under it, and what isn't is in the menu", {}, async (m, page, dir) => {
  await begin(m, dir, "Where is everything?", { ask: false });
  await page.says("Where is everything?");
  await page.click("Details", { only: ".m-doors button" });
  await page.sees("Steps");
  for (const line of ["Checks", "Team", "Cost", "Saved work and notes"]) assert.equal(await page.has(line, "summary"), true, line);
  await page.click("Team", { only: "summary" });
  await page.sees("Decides");
  await page.key("Escape");
  await page.until("the sheet to close", () => page.js(`!document.querySelector(".m-sheet")`));
  await page.click("More");
  // A number beside a name says how many wait in there.
  assert.deepEqual(await page.js(`[...document.querySelectorAll("[role=menuitem]")].map((e) => e.innerText.split("\\n")[0].trim()).filter((x) => x !== "Stop")`), ["History", "Library", "Mods", "Keys", "Settings"]);
  await page.click("Library", { only: "[role=menuitem]" });
  await page.until("what the library has to say", async () => /What the AIs learned about|Nothing about .* yet/.test(await page.text()));
});

click("an agent asks for a key in a popup, the user gives it once, and the panel lists and removes it without ever showing it", {}, async (m, page) => {
  const K = await import("../mnm/basics/mykeys.mjs"), KEY = "hf_onlyForThisTest42";
  K.askFor({ name: "hugging face", why: "Downloads the model you chose", url: "https://huggingface.co/settings/tokens" });
  await page.says("Add HF_TOKEN?");
  await page.says("Get it on huggingface.co");
  assert.equal(await page.js("document.activeElement.type ?? ''"), "", "whoever types in a chat goes on typing there");
  await page.click("Later");
  await page.until("it is gone from the corner", () => page.js(`!document.querySelector(".m-corner")`));
  await page.click("More. Something waits for you");
  await page.click("Keys");
  await page.says("Add HF_TOKEN?");
  await page.type("HF_TOKEN", KEY);
  await page.click("Save");
  for (let i = 0; i < 100 && K.asks().length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual([K.asks(), K.keys().map((k) => [k.name, k.about])], [[], [["HF_TOKEN", "Downloads the model you chose"]]]);
  await page.says("Not used yet");
  assert.ok(!(await page.js("document.documentElement.outerHTML")).includes(KEY));
  await page.type("Name", "my shop key");
  await page.type("Key", "shop-key-1234");
  await page.click("Save");
  await page.says("Saved as MY_SHOP_KEY.");
  await page.click("Remove HF_TOKEN");
  await page.click("Yes, remove HF_TOKEN");
  await page.says("HF_TOKEN is removed");
  assert.deepEqual(K.keys().map((k) => k.name), ["MY_SHOP_KEY"]);
});

/** The skill of a mod goes to the agents of whoever runs this, so they get a home of their own. */
async function homeOfItsOwn(t) {
  const { folder } = await import("./helpers.mjs"), { HOME, USERPROFILE } = process.env;
  process.env.HOME = process.env.USERPROFILE = folder({ ".claude/settings.json": "{}" });
  t.after(() => { for (const [k, v] of Object.entries({ HOME, USERPROFILE })) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
}

click("a mod that fills the sheet: no buttons but its own, its question on top, and as high as there is room", {}, async (m, page, dir0, t) => {
  await homeOfItsOwn(t);
  const { offer, install } = await import("../mnm/mods/store.mjs"), { folder } = await import("./helpers.mjs");
  await offer(folder({
    "mod.json": { id: "app", name: "Big app", about: "Fills it.", version: "1.0.0", app: true, panel: "p.html", icon: "i.svg", actions: [{ id: "stop", label: "Stop it", run: "node stop.mjs", confirm: "Really stop?" }] },
    "i.svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>', "stop.mjs": 'console.log(JSON.stringify({ level: "ok", text: "It stopped" }))',
    "p.html": '<body><script>addEventListener("message", (e) => { if (e.data?.view === "full" && innerHeight > 400) parent.postMessage({ type: "mnm-act", action: "stop" }, "*"); }); parent.postMessage({ type: "mnm-ready" }, "*"); parent.postMessage({ type: "mnm-height", px: 90 }, "*")</script>',
  }));
  await install("app");
  await page.click("More"); await page.click("Mods"); await page.click("Open Big app");
  await page.sees("Really stop?");
  assert.equal(await page.js(`document.querySelectorAll(".m-mod-app iframe").length + " " + (document.querySelector(".m-mod-app iframe").offsetHeight > 400)`), "1 true");
  assert.equal(await page.has("Check now"), false);
  await page.click("Stop it"); await page.sees("It stopped");
  await page.click("OK"); await page.click("About"); await page.sees("Fills it.");
});

click("an agent asks for a mod, one click installs it, and its screen shows on the main screen", {}, async (m, page, dir0, t) => {
  const { offer, list } = await import("../mnm/mods/store.mjs"), { folder } = await import("./helpers.mjs");
  const dir = folder({
    "mod.json": { id: "lamp", name: "Lamp", about: "Says whether the lamp is on.", version: "1.0.0", watch: { run: "node watch.mjs", every: 15 }, panel: "p.html", needs: [{ key: "LAMP_KEY", why: "Asks the lamp" }] },
    "watch.mjs": 'console.log(JSON.stringify({ level: "ok", text: process.env.LAMP_KEY ? "The lamp is on" : "No key" }))', "p.html": "<p>hi</p>",
  });
  await homeOfItsOwn(t);
  const { watchMods } = await import("../mnm/mods/modwatch.mjs"), stop = watchMods({ every: 200 });
  await offer(dir, undefined, { why: "Lights the way" });
  await page.says("Install Lamp?");
  for (const words of ["Lights the way", "Not from MnM's official library", "node watch.mjs", "Your key LAMP_KEY"]) await page.says(words);
  await page.click("Install");
  await page.says("Add LAMP_KEY?");
  await page.type("LAMP_KEY", "lamp-key-1234");
  await page.click("Save");
  await page.says("In use");
  await page.says("The lamp is on");
  assert.equal(list().find((x) => x.id === "lamp").state, "on");
  const screen = () => page.js(`!!document.querySelector('.m-inuse iframe[title="Lamp: its screen"]')`);
  assert.equal(await screen(), false, "one line until the user wants more");
  await page.click("Show the screen of Lamp");
  await page.until("its screen", screen);
  await page.reload();
  await page.until("its screen again, as it was left", screen);
  await page.click("Open Lamp");
  await page.says("What it is made of");
  stop();
});
