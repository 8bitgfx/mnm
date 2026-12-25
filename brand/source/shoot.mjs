// Opens a page of this folder in headless Chrome or Edge and saves it as a PNG, WebP or JPEG once the page says it is done (`window.done`). Nothing to install.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PLACES = {
  win32: ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].flatMap((v) => (process.env[v] ? ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe"].map((f) => path.join(process.env[v], f)) : [])),
  darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
  linux: ["google-chrome", "google-chrome-stable", "chromium", "microsoft-edge"].map((f) => `/usr/bin/${f}`),
}; // as in swarm/test/browser.mjs, which would print a test report here
const browser = () => (PLACES[process.platform] ?? []).find((f) => fs.existsSync(f));
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** jobs: [{ url, file, width, height }], one after another in one browser. */
export async function shoot(jobs) {
  if (!browser() || !globalThis.WebSocket) throw new Error("This needs Chrome or Edge, and Node 22 or newer");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-brand-"));
  const p = spawn(browser(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${home}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--allow-file-access-from-files", "--force-color-profile=srgb", "--ignore-gpu-blocklist", "about:blank"], { stdio: "ignore", windowsHide: true });
  try {
    let at;
    for (let i = 0; i < 400 && !at?.[1]; i++) { await wait(50); try { at = fs.readFileSync(path.join(home, "DevToolsActivePort"), "utf8").split("\n"); } catch {} }
    const ws = new WebSocket(`ws://127.0.0.1:${at[0]}${at[1]}`), calls = new Map();
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let n = 0;
    ws.onmessage = ({ data }) => { const m = JSON.parse(data), c = calls.get(m.id); calls.delete(m.id); if (m.error) c?.no(new Error(m.error.message)); else c?.ok(m.result); };
    const send = (method, params = {}, sessionId) => new Promise((ok, no) => { calls.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, ...(sessionId && { sessionId }) })); });
    for (const { url, file, width, height } of jobs) {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
      await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId);
      await send("Page.enable", {}, sessionId); await send("Page.navigate", { url }, sessionId);
      const look = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true }, sessionId)).result.value;
      for (let i = 0; ; i++) {
        const done = await look("window.done").catch(() => null);
        if (done === true) break;
        if (done || i > 3000) throw new Error(`${file}: ${done ?? "never finished"}`);
        await wait(100);
      }
      fs.writeFileSync(file, Buffer.from((await send("Page.captureScreenshot", { ".webp": { format: "webp", quality: 92 }, ".jpg": { format: "jpeg", quality: 95 } }[path.extname(file)] ?? { format: "png" }, sessionId)).data, "base64"));
      await send("Target.closeTarget", { targetId });
      console.log(`${file}  ${width}x${height}  ${Math.round(fs.statSync(file).size / 1024)} KB`);
    }
    await send("Browser.close").catch(() => {});
    ws.close();
  } finally {
    await wait(300); p.kill(); await wait(500);
    try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
  }
}
