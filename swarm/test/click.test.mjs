// Clicks through the real panel in a browser, with everything behind it running (live.mjs), and looks at what the user sees.
// Skipped where no Edge or Chrome is installed.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { browser, open } from "./browser.mjs";
import { project, sized } from "./fake-swarm.mjs";
import { live } from "./live.mjs";

const lead = ({ dir }) => ({ worktree: dir, decision: "Use A.", why: "Fast.", claims: [{ text: "A is fast", how: "ran it" }], rejected: [], unsure: [], next: [] });
const referee = () => ({ verdicts: [{ n: 1, state: "held", how: "tried" }], missing: [] });
const agents = { ...sized("small", [{ question: "Faster at what?", choices: ["Reading", "Writing"] }, { question: "Why that?", choices: ["Users wait"] }]), lead, referee };
const ASK = "What should they find out?", OWN = "In my own words";
let fresh = true;

/** `play` gets everything there is (live.mjs), the page with a project chosen, and that project's folder. */
const click = (name, options, play) => test(name, { skip: browser() ? false : "no Edge or Chrome here", timeout: 600000 }, async (t) => {
  const m = await live({ agents, ...options }), dir = project();
  t.after(() => m.close());
  const page = await open(`${m.url}/?project=${encodeURIComponent(dir)}`);
  t.after(() => page.close());
  if (fresh) await page.click("Skip"); // the first-run screen
  fresh = false;
  await play(m, page, dir);
  assert.deepEqual(page.errors, []);
});
const signals = (m) => m.asked.filter((a) => a[1] === "signal").map((a) => JSON.parse(a[2]));
const dots = (page) => page.js(`!!document.querySelector(".m-sheet .m-typing")`);

click("every way to answer reaches the run, and what is typed outlives a restart and a reload", {}, async (m, page) => {
  await page.type(ASK, "Which one?");
  await page.reload();
  assert.equal((await page.look(ASK)).value, "Which one?");
  await page.click("Ask");
  await page.says("Faster at what?");
  await page.click("Writing");
  await page.says("Why that?");
  assert.deepEqual(signals(m), [{ choice: "Writing" }]);

  const words = "-- \"slow\" 🐝";
  await page.type(OWN, words);
  await m.stop();
  await page.says("Asleep");
  await m.start();
  await page.says("Why that?");
  assert.equal((await page.look(OWN)).value, words, "after a restart");
  await page.reload();
  await page.says("Why that?");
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

click("starting shows at once, and Build this hands the answer over", { slow: 1500 }, async (m, page, dir) => {
  await page.type(ASK, "Which one?");
  await page.click("Ask");
  await page.sees("Starting");
  await page.click("Enough questions, you decide");
  await page.says("Decided");
  assert.deepEqual(signals(m), [{ choice: "You decide" }]);

  // git and Windows write the same folder differently.
  await page.click(path.basename(dir));
  await page.says("Choose another folder");
  assert.equal(await page.js(`[...document.querySelectorAll(".m-sheet .m-row")].filter((e) => e.innerText.trim() === ${JSON.stringify(path.basename(dir))}).length`), 1);
  await page.click("Done");

  await page.click("Build this");
  await page.sees("Starting");
  assert.equal(await page.has("Build this"), false, "it can't be started twice");
  await page.says("Faster at what?");
  assert.equal(m.runs.size, 2);
  const { input } = m.last();
  assert.equal(input.options.mode, "build"); assert.equal(input.goal, "Which one?"); assert.match(input.notes, /^Use A\./);
  await page.click("Stop"); await page.click("Yes, stop");
  await page.says("Stopped");
});

click("talking to somebody: the dots stop, and what goes wrong says why", { reply: (_, text) => { if (text.includes("boom")) throw new Error("The thread is busy"); return "Because it is."; } }, async (m, page) => {
  m.held.add("lead");
  await page.type(ASK, "Which one?");
  await page.click("Ask");
  await page.says("Faster at what?");
  await page.click("Lead");
  await page.type("Message Lead", "Use less memory");
  await page.click("Send");
  await page.says("Use less memory");
  assert.equal(await dots(page), false, "nobody answers while at work");
  await m.go("lead");
  await page.says("They answer here");
  assert.equal(await dots(page), false, "nor afterwards");

  await page.type("Message Lead", "Why?");
  await page.click("Send");
  await page.says("Because it is.");
  await page.type("Message Lead", "boom");
  await page.click("Send");
  await page.says("No answer came back.");
  assert.equal(await dots(page), false);

  await page.type("Message Lead", "x".repeat(300));
  await page.click("Always", { only: "[role=switch]" });
  await page.click("Send");
  await page.sees("A rule can be 240 characters long");
});

click("in Settings every outcome is in sight", {}, async (m, page) => {
  await page.click("Settings");
  await page.type("A new rule", "z".repeat(300));
  await page.click("Add this rule");
  await page.sees("A rule can be 240 characters long");
  const idea = "Sort the history by project please";
  for (let i = 0; i < 2; i++) { // removed, and then meant after all
    await page.type("Tell us about MnM", idea);
    await page.click("Note");
    await page.sees("You see it here before anything is sent");
    await page.click(idea, { only: ".m-row" });
    if (!i) await page.click("Remove", { only: ".m-report button" });
  }
  await m.stop();
  await page.click("Ask questions", { only: "[role=switch]" });
  await page.sees("That change wasn't saved");
  await page.until("the switch to go back", async () => (await page.look("Ask questions", "[role=switch]")).on);
  await m.start();
});
