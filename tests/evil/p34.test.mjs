// P34: In the panel a finished job with a report shows a Report button; tapping it opens the drawn report,
// with the words on the arrows readable and Technical details folded. A job without reports has no such button.
// The Show & Tell switch saves showAndTell.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { browser, open } from "../../swarm/test/browser.mjs";
import { project } from "../../swarm/test/fake-swarm.mjs";
import { live } from "../../swarm/test/live.mjs";
import { loadConfig } from "../../swarm/mnm/config.mjs";
import { note } from "../../swarm/mnm/runs.mjs";
import { t } from "./_helper.mjs";

const ARROW_LABEL = "UNIQUE_ARROW_REASON_P34";
const DETAIL_SECRET = "UNIQUE_FOLDED_DETAIL_P34";

// P34: "In the panel a finished job with a report shows a Report button; tapping it opens the drawn report, with the words on the arrows readable and Technical details folded. A job without reports has no such button. The Show & Tell switch saves showAndTell."
test("P34 panel Report button, drawn report with arrow labels and folded details, absent button without report, and Show & Tell switch", {
  skip: browser() ? false : "no Edge or Chrome here",
  timeout: 120000,
}, async (ctx) => {
  const m = await live({ agents: {} });
  ctx.after(() => m.close());
  const dir = project();

  // 1. Seed a finished run WITH a report
  const withRun = "p34-with-report";
  const repFolder = path.join(process.env.MNM_HOME, "runs", withRun);
  fs.mkdirSync(repFolder, { recursive: true });
  const mdPath = path.join(repFolder, "report.md");
  const reportObj = {
    run: withRun,
    file: "report",
    final: true,
    step: null,
    ok: true,
    title: "With Report Job",
    verdict: "Done, and it passed every check",
    at: t(5),
    blocks: [
      { kind: "text", title: "What came out", text: "Added lookup cache." },
      {
        kind: "flow",
        title: "What is different now, and why",
        nodes: [
          { id: "a", label: "Before: Slow lookups", state: "plain" },
          { id: "b", label: "Now: Cached lookups", state: "ok" },
        ],
        edges: [{ from: "a", to: "b", label: ARROW_LABEL }],
      },
      { kind: "details", title: "Technical details", items: [{ title: "Internal", lines: [DETAIL_SECRET] }] },
    ],
  };
  fs.writeFileSync(path.join(repFolder, "report.json"), JSON.stringify(reportObj));
  fs.writeFileSync(mdPath, "# With Report Job\n\n**✅ Done**\n");
  note(withRun, { type: "start", mode: "build", goal: "With Report Job", project: dir, runId: withRun, showAndTell: true });
  note(withRun, { type: "report", file: "report", path: mdPath, title: "With Report Job", final: true, plain: "The report is ready." });
  note(withRun, { type: "end", ok: true, summary: "Done.", branch: "mnm/p34/main" });

  // 2. Seed a finished run WITHOUT a report (in another project so each screen has one clear run)
  const dirNo = project();
  const noRun = "p34-no-report";
  note(noRun, { type: "start", mode: "build", goal: "No Report Job", project: dirNo, runId: noRun });
  note(noRun, { type: "end", ok: true, summary: "Done without report.", branch: "mnm/p34b/main" });

  const page = await open(`${m.url}/?project=${encodeURIComponent(dir)}`);
  ctx.after(() => page.close());
  for (let i = 0; i < 30 && !(await page.seen("Skip")); i++) await new Promise((r) => setTimeout(r, 100));
  if (await page.seen("Skip")) await page.click("Skip");

  // Run with report shows Report button and opens drawn report
  await page.sees("Report");
  await page.click("Report");
  await page.sees(ARROW_LABEL);
  await page.sees("Technical details");
  const detailVisibleBeforeExpand = await page.js(`(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode()); ) {
      if (n.textContent?.includes(${JSON.stringify(DETAIL_SECRET)})) {
        const el = n.parentElement;
        const b = el?.getBoundingClientRect();
        return !!(b && b.width > 0 && b.height > 0);
      }
    }
    return false;
  })()`);
  assert.equal(detailVisibleBeforeExpand, false, "Technical details must be folded by default");

  // Close sheet, open Settings, toggle Show & Tell switch, verify config saved
  await page.click("Close").catch(() => page.js(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`));
  await page.click("Settings");
  await page.sees("Show & Tell");
  await page.click("Show & Tell");
  for (let i = 0; i < 30 && loadConfig().showAndTell !== false; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(loadConfig().showAndTell, false, "toggling Show & Tell switch must save showAndTell: false");

  // Run without report has no Report button
  const pageNo = await open(`${m.url}/?project=${encodeURIComponent(dirNo)}`);
  ctx.after(() => pageNo.close());
  for (let i = 0; i < 30 && !(await pageNo.seen("Skip")); i++) await new Promise((r) => setTimeout(r, 100));
  if (await pageNo.seen("Skip")) await pageNo.click("Skip");
  await pageNo.sees("No Report Job");
  assert.equal(await pageNo.has("Report"), false, "job without reports must have no Report button");
  assert.equal(await pageNo.has("Report so far"), false, "job without reports must have no Report so far button");

  assert.deepEqual(page.errors, []);
  assert.deepEqual(pageNo.errors, []);
});
