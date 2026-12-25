// Drives the panel as a user does: real mouse and keys in a headless Chrome or Edge, over its own DevTools protocol. Nothing to install.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";

const PLACES = {
  win32: ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"].flatMap((v) => (process.env[v] ? ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe"].map((f) => path.join(process.env[v], f)) : [])),
  darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
  linux: ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"].flatMap((f) => ["/usr/bin", "/snap/bin"].map((d) => path.join(d, f))),
};
/** Null where no browser is installed, or this Node can't talk to one: then there is nothing to click. */
export const browser = () => (globalThis.WebSocket ? [process.env.MNM_TEST_BROWSER, ...(PLACES[process.platform] ?? [])].find((f) => f && fs.existsSync(f)) ?? null : null);

/** Runs in the page. Finds what a person would: a control by what it is called or says. */
const FIND = `(name, only) => {
  const name_ = (e) => (e.getAttribute("aria-label") ?? e.placeholder ?? e.innerText ?? "").replace(/\\s+/g, " ").trim();
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== "hidden" && !e.closest("[inert]"); };
  const all = [...document.querySelectorAll(only ?? "button, a, input, textarea, summary, [role=switch]")].filter(seen);
  return all.find((e) => name_(e) === name) ?? all.find((e) => [e.placeholder, e.innerText?.replace(/\\s+/g, " ").trim()].includes(name)) ?? all.find((e) => name_(e).startsWith(name));
}`;

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const running = new Map();
/** One browser for all tests of this process. Each page gets a profile of its own in it, so nothing one test stored reaches the next. */
function start(motion) {
  if (!running.has(motion)) running.set(motion, launch(motion));
  return running.get(motion);
}
/** Outside of tests, such as in panel/dev/record.mjs, nobody calls this by itself. */
export async function quit() { for (const b of running.values()) await (await b).close(); running.clear(); }
after(quit);

async function launch(motion) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-browser-"));
  const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${home}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", ...(motion ? [] : ["--force-prefers-reduced-motion"]), "about:blank"];
  if (process.platform === "linux") args.unshift("--no-sandbox"); // where CI runs it as root
  const p = spawn(browser(), args, { stdio: "ignore", windowsHide: true });
  let at;
  for (let i = 0; i < 600 && !at; i++) { try { at = fs.readFileSync(path.join(home, "DevToolsActivePort"), "utf8").split("\n"); if (!at[1]) at = null; } catch {} if (!at) await wait(50); }
  if (!at) throw new Error("The browser did not start");
  const ws = new WebSocket(`ws://127.0.0.1:${at[0]}${at[1]}`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const calls = new Map(), hears = new Map(); // by session: what a page says by itself
  let n = 0;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method) hears.get(m.sessionId)?.(m);
    const c = calls.get(m.id);
    if (c) { calls.delete(m.id); if (m.error) c.no(new Error(m.error.message)); else c.ok(m.result); }
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { calls.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, ...(sessionId && { sessionId }) })); });
  return {
    send, hears,
    async close() {
      const over = new Promise((ok) => p.once("exit", ok)), stuck = setTimeout(() => p.kill(), 5000);
      send("Browser.close").catch(() => {});
      await over;
      clearTimeout(stuck);
      ws.close();
      try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
    },
  };
}

/** `motion`: things move as they do for most people. Without it the browser asks for less motion, so nothing slides under a click. */
export async function open(url, { width = 490, height = 860, motion = false } = {}) {
  const b = await start(motion), errors = [];
  const { browserContextId } = await b.send("Target.createBrowserContext"), { targetId } = await b.send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await b.send("Target.attachToTarget", { targetId, flatten: true }), send = (method, params) => b.send(method, params, sessionId);
  b.hears.set(sessionId, (m) => { if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });

  const page = {
    errors, send, wait,
    async js(code) {
      const r = await send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async goto(to) { await send("Page.navigate", { url: to }); await page.until("the page", () => page.js(`document.readyState === "complete" && !!document.querySelector(".m-panel")`)); },
    reload: async () => { await page.js("document.body.dataset.old = 1"); await send("Page.reload"); await page.until("the page", () => page.js(`!document.body?.dataset.old && !!document.querySelector(".m-panel")`).catch(() => false)); },
    async until(what, look, ms = 60000) {
      for (const end = Date.now() + ms; ;) {
        const out = await look();
        if (out) return out;
        if (Date.now() > end) throw new Error(`Waited in vain for ${what}. On screen:\n${await page.text()}`);
        await wait(25);
      }
    },
    /** A space that may not break is a space to whoever reads it. */
    text: () => page.js(`document.body.innerText.replace(/\\u00a0/g, " ")`),
    /** Only what is inside the window, so something below the fold doesn't count. */
    seen: (text) => page.js(`(() => {
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), want = ${JSON.stringify(text)};
      for (let t; (t = walk.nextNode()); ) {
        if (!t.data.includes(want)) continue;
        const r = document.createRange(); r.selectNodeContents(t);
        const b = r.getBoundingClientRect(), x = b.left + Math.min(b.width, 40) / 2, y = b.top + Math.min(b.height, 20) / 2, top = document.elementFromPoint(x, y);
        if (b.width && top && (top.contains(t.parentElement) || t.parentElement.contains(top))) return true;
      }
      return false;
    })()`),
    says: (text) => page.until(`"${text}"`, async () => (await page.text()).includes(text)),
    sees: (text) => page.until(`"${text}" inside the window`, () => page.seen(text)),
    has: (name, only) => page.js(`!!(${FIND})(${JSON.stringify(name)}, ${JSON.stringify(only)})`),
    /** Null when there is no such control; otherwise whether it can be used, and what it holds. */
    look: (name, only) => page.js(`(() => { const e = (${FIND})(${JSON.stringify(name)}, ${JSON.stringify(only)}); return e ? { off: !!e.disabled, value: e.value, on: (e.getAttribute("aria-checked") ?? e.getAttribute("aria-pressed") ?? e.getAttribute("aria-expanded")) === "true" } : null; })()`),
    /**
     * Scrolls to it and presses the mouse there, so something that lies on top of it gets the click, as it would for a person.
     * A card still slides for a moment after it appears. Whoever missed it then would click again, and so does this.
     */
    async click(name, { only, times = 1 } = {}, tries = 5) {
      const at = await page.until(`a control called "${name}"`, () => page.js(`(() => {
        const e = (${FIND})(${JSON.stringify(name)}, ${JSON.stringify(only)});
        if (!e) return null;
        e.scrollIntoView({ block: "nearest", behavior: "instant" });
        const b = e.getBoundingClientRect(), was = window.mnmAt;
        window.mnmAt = [Math.round(b.left), Math.round(b.top), ${JSON.stringify(name)}].join();
        if (window.mnmAt !== was || e.getAnimations().some((a) => a instanceof CSSTransition)) return null; // looks again once it has come to rest
        const x = b.left + b.width / 2, y = b.top + b.height / 2, top = document.elementFromPoint(x, y);
        if (!e.contains(top)) return null;
        window.mnmHit = false;
        e.addEventListener("click", () => (window.mnmHit = true), { once: true, capture: true });
        return { x, y };
      })()`));
      for (let i = 1; i <= times; i++) for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: i });
      await wait(30);
      const hit = await page.js("window.mnmHit").catch(() => true); // the click may have opened another page
      if (hit === false) { if (tries < 2) throw new Error(`"${name}" never got the click`); await page.click(name, { only, times }, tries - 1); }
    },
    async type(name, text) { await page.click(name, { only: "textarea, input" }); await send("Input.insertText", { text }); await wait(30); },
    async key(key) { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: { Tab: 9, Enter: 13, Escape: 27, ArrowRight: 39 }[key], ...(key === "Enter" && type === "keyDown" && { text: "\r" }) }); await wait(30); },
    async shot(file) { fs.writeFileSync(file, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); },
    async close() { b.hears.delete(sessionId); await b.send("Target.disposeBrowserContext", { browserContextId }); },
  };
  await page.goto(url);
  return page;
}
