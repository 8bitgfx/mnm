// A mistake that came back in another run is brought to the Lead until something stops it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mistake, rejected, work } from "../mnm/memory/entries.mjs";
import { ended, write } from "../mnm/memory/notes.mjs";
import { recurring } from "../mnm/memory/recurring.mjs";
import { folder, withHome } from "./helpers.mjs";

const later = () => new Promise((r) => setTimeout(r, 3)); // notes are told apart by their time
const at = (files, f) => withHome(files, () => f(folder({ "a.js": "1\n" })));
const put = async (d, run, n) => { const id = write(d, { run, ...n }); await later(); return id; };
const slip = (line, summary) => mistake({ file: "src/pay.js", line, problem: summary, proof: "seen" }, "Reviewer");
const broke = (test, label = "Job") => rejected({ label, said: "changed the total", failed: "test", failing: [test], changed: ["src/pay.js"] });

test("what came back in two runs is brought with the ask to make it impossible; once, or twice in one run, is not", () => at({}, async (d) => {
  const text = "The rounding of a total loses one cent for every negative amount";
  await put(d, "r1", { ...slip(10, text), end: "works" });
  await put(d, "r1", slip(12, `${text} again`));
  assert.equal(recurring(d), "");
  await put(d, "r2", { ...slip(40, `${text} once more`), end: "works" }); // it was repaired each time, and that didn't keep it away
  const got = recurring(d);
  assert.match(got, /^\n\n# .*\n- \[came back in 2 runs, 3 times, a mistake a review found, .*once more/);
  assert.match(got, /make it impossible: a type, a lint rule, a test or a script, not another note/);
}));

test("the same line of the same file is the same mistake, another mistake in that file isn't", () => at({}, async (d) => {
  await put(d, "r1", slip(10, "Negative amounts lose one cent"));
  await put(d, "r2", slip(11, "Discounts apply after tax instead of before"));
  assert.equal(recurring(d), "");
  await put(d, "r2", slip(10, "Totals below zero come out wrong"));
  assert.match(recurring(d), /Totals below zero/);
}));

for (const [what, guard] of Object.entries({
  "a decision that names it": { kind: "decision", text: "A lint rule now stops rounding that loses a cent of a negative total amount", by: "the Lead" },
  "a way to do it here": { kind: "skill", text: "Use Money.round so rounding never loses a cent of a negative total amount", by: "a builder" },
  "a try that worked": { kind: "experiment", text: "Rounding with a type never loses a cent of a negative total amount", end: "works", by: "a helper" },
  "work on that file with a test": work({ label: "Fix review findings", said: "Fixed everything", head: "x", changed: ["src/pay.js", "test/pay.test.js"], brief: "x" }),
})) test(`it stops once there is ${what}, until it comes back after that`, () => at({}, async (d) => {
  const text = "Rounding loses one cent of every negative total amount";
  await put(d, "r1", slip(1, text));
  await put(d, "r0", guard); // an earlier one didn't help
  await put(d, "r2", slip(2, text));
  assert.notEqual(recurring(d), "");
  await put(d, "r3", { ...guard, text: `${guard.text}.` });
  assert.equal(recurring(d), "");
  await put(d, "r4", slip(3, text));
  assert.match(recurring(d), /came back in 3 runs/);
}));

test("work on that file without a test, and work on another file, stop nothing", () => at({}, async (d) => {
  for (const r of ["r1", "r2"]) await put(d, r, slip(r === "r1" ? 1 : 2, "Rounding loses one cent of every negative total amount"));
  await put(d, "r3", work({ label: "Fix", said: "Fixed everything", head: "x", changed: ["src/pay.js"], brief: "x" }));
  await put(d, "r3", work({ label: "Other", said: "Added a page", head: "x", changed: ["src/page.js", "test/page.test.js"], brief: "x" }));
  assert.notEqual(recurring(d), "");
}));

test("a warning learned again, also in other words, counts, and says so when the two contradict each other", () => at({}, async (d) => {
  const g = (text) => ({ kind: "gotcha", text, by: "a builder" });
  await put(d, "r1", g("The solver adds time_limit up over calls of getRunTime() on one object"));
  const id = await put(d, "r2", g("After a change time_limit holds for each call and is not added to getRunTime()"));
  assert.match(recurring(d), /came back in 2 runs, 2 times, watch out.*contradict each other/);
  ended(d, id, "works");
  assert.equal(recurring(d), "", "somebody settled it");
}));

test("a test that the work of two runs broke counts, but not one that is shaky, nor what ran out of time or quota", () => at({
  "runs/r1.jsonl": `${JSON.stringify({ type: "gate", results: [{ name: "test", ok: true, flaky: ["shaky one"] }] })}\n`,
}, async (d) => {
  for (const r of ["r1", "r2"]) {
    await put(d, r, broke("shaky one", `Job ${r}`));
    await put(d, r, { ...rejected({ label: `Slow ${r}`, said: "changed the total", failed: "test", problem: "The worker model ran out of time with nothing to show", changed: [] }) });
    await put(d, r, { kind: "deadend", text: `Quota ${r}: every worker model here has no quota left`, by: "the checks", end: "failed" });
  }
  assert.equal(recurring(d), "");
  for (const r of ["r1", "r2"]) await put(d, r, broke("totals add up", `Part ${r}`));
  const got = recurring(d);
  assert.match(got, /came back in 2 runs, 2 times, broken by the work.*"totals add up"/);
  assert.equal(got.split("\n- ").length, 2);
}));

test("at most three, the most runs first", () => at({}, async (d) => {
  const about = ["Rounding loses one cent of every negative total", "Login forgets which language somebody picked before", "Search shows deleted pages until tomorrow morning", "Upload accepts empty pictures without any warning"];
  for (const [i, text] of about.entries()) for (let r = 0; r < i + 2; r++) await put(d, `r${r}`, slip(i * 100 + r + 1, text));
  const lines = recurring(d).split("\n").filter((l) => l.startsWith("- "));
  assert.deepEqual(lines.map((l) => /in (\d) runs/.exec(l)[1]), ["5", "4", "3"]);
}));
