// The stage moves without keeping the page busy: whatever turns or runs there, the compositor plays by itself. In T3 Code the
// panel shares its window with the chat, so a dash that moves along a line or a turning colour makes the whole window work
// on every frame. Skipped where no Edge or Chrome is installed.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { browser, open } from "./browser.mjs";

const MOCK = fileURLToPath(new URL("../panel/dev/mock-server.mjs", import.meta.url));
/** Style passes a second while nothing happens. A moving thing that the page has to draw makes about 60. */
const MOST = 20;

/** Starts the panel's stand-in server with `env`, opens the panel in a browser where things move, and gives `play` the page. */
const scene = (name, env, play) => test(name, { skip: browser() ? false : "no Edge or Chrome here", timeout: 120000 }, async (t) => {
  const server = spawn(process.execPath, [MOCK], { env: { ...process.env, PORT: "0", ...env }, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => server.kill());
  const url = await new Promise((ok, no) => {
    let out = "";
    server.stdout.on("data", (d) => { out += d; const m = /fixture on (\S+)/.exec(out); if (m) ok(m[1]); });
    server.once("exit", () => no(new Error(`The stand-in server stopped: ${out}`)));
  });
  const page = await open(url, { motion: true });
  t.after(() => page.close());
  for (let i = 0; i < 30 && !(await page.seen("Skip")); i++) await page.wait(100);
  if (await page.seen("Skip")) await page.click("Skip");
  await page.until("the stage", () => page.js(`!!document.querySelector(".m-stage .m-orb")`));
  await play(page);
  // What comes in is allowed to move in; after that only what loops goes on.
  await page.wait(1200);
  await page.send("Performance.enable");
  const count = async () => (await page.send("Performance.getMetrics")).metrics.find((m) => m.name === "RecalcStyleCount").value;
  const before = await count();
  await page.wait(2000);
  const perSecond = ((await count()) - before) / 2;
  assert.ok(perSecond < MOST, `${perSecond} style passes a second while the stage only loops`);
  assert.deepEqual(page.errors, []);
});

scene("a talk along the table doesn't keep the page drawing", { SCENE: "asking" }, async (page) => {
  await page.until("the talk", () => page.js(`!!document.querySelector(".m-talk")`));
});

scene("the scan round the ring while checks run doesn't keep the page drawing", { CROWD: "30", STAGE: "build", CHECKS: "1" }, async (page) => {
  await page.until("the checks", () => page.js(`!!document.querySelector(".m-checks")`));
});

scene("the team tiles of those at work don't keep the page drawing", { CROWD: "30", STAGE: "build" }, async (page) => {
  await page.click("More"); await page.click("Details");
  await page.until("a tile of somebody at work", () => page.js(`!!document.querySelector(".m-mate .face[data-busy]")`));
});

scene("a big build at work doesn't keep the page drawing", { CROWD: "30", STAGE: "build" }, async (page) => {
  assert.ok(await page.js(`document.querySelectorAll('.m-orb[data-state="working"]').length >= 10`), "many at work");
});
