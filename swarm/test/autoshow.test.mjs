// A new panel that an update left waiting goes in by itself inside T3 Code, at the first pause and never while somebody types.
// The real server and page in a headless browser; T3 Code is a folder. Skipped where no Edge or Chrome is installed.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { browser, open } from "./browser.mjs";
import { folder } from "./helpers.mjs";
import { startServer } from "../app/server.mjs";

test("a waiting panel goes in when the user pauses in T3 Code, not while they type, and never from a browser tab", { skip: browser() ? false : "no Edge or Chrome here", timeout: 120000 }, async (t) => {
  const t3code = folder({ "apps/web/dist/index.html": "old" }), index = path.join(t3code, "apps/web/dist/index.html");
  process.env.MNM_HOME = folder({ "t3-panel.json": JSON.stringify({ t3code }), "t3-next/index.html": "new" });
  const server = await startServer(0, { pollMs: 50 });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/`, now = () => fs.readFileSync(index, "utf8");
  const page = async (inT3) => {
    const p = await open(url);
    // T3 Code's window has its bridge; three seconds stand in for two minutes.
    await p.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.mnmQuietMs = 3000;${inT3 ? " window.desktopBridge = {};" : ""}` });
    await p.reload();
    return p;
  };

  // The tab stays: with nobody there for 10 seconds, the server takes T3 Code for closed and rightly shows the panel. A slow computer needs that long for a browser.
  const tab = await page(false);
  t.after(() => tab.close());
  await tab.wait(4500);
  assert.equal(now(), "old", "a browser tab on the server is somebody else's window");

  const win = await page(true);
  t.after(() => win.close());
  for (const end = Date.now() + 4500; Date.now() < end; ) {
    await win.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a" });
    await win.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a" });
    await win.wait(300);
  }
  assert.equal(now(), "old", "the user is typing");
  await win.until("the new panel", async () => now() === "new", 15000);
  assert.equal(fs.existsSync(path.join(process.env.MNM_HOME, "t3-next")), false);
  assert.deepEqual(win.errors, []);
});
