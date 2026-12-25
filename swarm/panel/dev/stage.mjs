// The made-up job of story.mjs in the real panel, for the README's pictures: a server on top of mock-server.mjs that lets it happen bit by bit, and a browser page to look at it. For record.mjs.
import { spawn } from "node:child_process";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { open } from "../../test/browser.mjs";
import { answered, REPLY, RUN } from "./story.mjs";

/** Everything goes this much slower while it is filmed, so that a picture can be taken for each frame. The film runs at the right speed. */
export const SLOW = 3;
/** A second of the film is this many of the job's, so its minutes count up. */
const FAST = 100;
const real = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
/** Waits so many seconds of the film. */
export const wait = (s) => real(s * SLOW);

/** The mock server, with a job that stands still after `events` until `play` goes on with it. */
export async function stage(events, env = {}) {
  const mock = spawn(process.execPath, [fileURLToPath(new URL("mock-server.mjs", import.meta.url))], { env: { ...process.env, PORT: "0", STORY: "ml", ...env }, stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  process.once("exit", () => mock.kill());
  const behind = await new Promise((ok) => mock.stdout.on("data", (d) => { const m = /http:\S+/.exec(d); if (m) ok(m[0]); }));
  const began = Date.now(), clients = new Set(), log = [], early = events.length * 25000;
  // What stands there already took its time before the film began.
  const at = () => new Date(log.length < events.length ? began - early + log.length * 25000 : began + ((Date.now() - began) / SLOW) * FAST).toISOString();
  const put = (e) => { const event = { ...e, at: at() }; log.push(event); for (const c of clients) c.write(`data: ${JSON.stringify({ run: RUN, event })}\n\n`); };
  events.forEach(put);
  const has = (type) => log.find((e) => e.type === type), summary = () => ({ id: RUN, runId: "wf_1", goal: log[0].goal, project: log[0].project, startedAt: log[0].at, endedAt: has("end")?.at ?? null, phase: log.findLast((e) => e.type === "phase").phase, ok: has("end")?.ok ?? null });
  const server = http.createServer(async (req, res) => {
    const p = req.url.split("?")[0], json = (d) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
    if (p === "/api/runs" && req.method === "GET") return json([summary()]);
    if (p === `/api/runs/${RUN}`) return json({ id: RUN, events: log });
    if (p === "/api/stream") { res.writeHead(200, { "Content-Type": "text/event-stream" }); res.write(": hello\n\n"); clients.add(res); return void res.on("close", () => clients.delete(res)); }
    let body = "";
    for await (const c of req) body += c;
    if (p.endsWith("/answer")) { put(answered(JSON.parse(body).choice)); return json({ ok: true }); }
    if (p.endsWith("/tell")) {
      const { to, text } = JSON.parse(body);
      put({ type: "steer", from: "The user", to, text, reply: true });
      void wait(1).then(() => put({ type: "reply", who: to, text: REPLY }));
      return json({ ok: true });
    }
    const back = await fetch(behind + req.url, { method: req.method, ...(body && { body }) });
    res.writeHead(back.status, { "Content-Type": back.headers.get("content-type") });
    res.end(Buffer.from(await back.arrayBuffer()));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    /** Lets these events happen one after the other, spread over so many seconds of the film. */
    async play(list, over = 0) { for (const e of list) { put(e); if (over) await wait(over / list.length); } },
    close() { mock.kill(); server.closeAllConnections(); server.close(); },
  };
}

/** The panel in the browser, sharp and slowed down, with a finger that glides and taps. `css` leaves only what the picture is about. */
export async function screen(url, theme, { width = 400, height = 300, css = "", scale = 2, slow = SLOW, veil = 0 } = {}) {
  const page = await open(`${url}/?theme=${theme}`, { width, height, motion: true });
  await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
  const look = `::-webkit-scrollbar { display: none } * { caret-color: transparent !important; scrollbar-width: none } :focus-visible { outline-color: transparent !important }
    #tap { position: fixed; z-index: 99999; left: 0; top: 0; width: 26px; height: 26px; margin: -13px; box-sizing: border-box; border-radius: 50%; pointer-events: none; opacity: 0; background: ${theme === "dark" ? "rgb(255 255 255 / .35)" : "rgb(18 20 21 / .28)"}; border: 1.5px solid ${theme === "dark" ? "#fff" : "#121415"}; transition: translate .4s cubic-bezier(.3,0,.2,1), opacity .15s, scale .1s; }
    #veil { position: fixed; z-index: 100000; inset: ${veil}px 0 0; pointer-events: none; opacity: 0; transition: opacity .22s ease-in-out; } ${css}`;
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const now = Date.now.bind(Date), t0 = now(), perf = performance.now.bind(performance), p0 = perf(), every = window.setInterval.bind(window), later = window.setTimeout.bind(window);
    Date.now = () => t0 + ((now() - t0) * ${FAST}) / ${slow};
    performance.now = () => p0 + (perf() - p0) / ${slow};
    window.requestAnimationFrame = (f) => later(() => f(performance.now()), 16); // the real one hardly comes while pictures are taken
    window.cancelAnimationFrame = clearTimeout;
    window.setTimeout = (f, ms, ...a) => later(f, ms === 3000 ? ms * ${slow} : ms, ...a); // how long the confetti may take
    window.setInterval = (f, ms, ...a) => every(f, ms === 10000 ? 400 : ms, ...a);
    addEventListener("DOMContentLoaded", () => { document.head.append(Object.assign(document.createElement("style"), { textContent: ${JSON.stringify(look)} })); document.body.append(Object.assign(document.createElement("div"), { id: "tap" }), Object.assign(document.createElement("div"), { id: "veil" })); });
  })()` });
  await page.goto(`${url}/?theme=${theme}`);
  await page.until("the job", () => page.js(`!!document.querySelector(".m-orb")`));
  await real(1.2);
  await page.send("Animation.enable");
  await page.send("Animation.setPlaybackRate", { playbackRate: 1 / slow });
  const find = (name, only, then) => page.js(`(() => {
    const said = (e) => (e.getAttribute("aria-label") ?? e.innerText ?? "").replace(/\\s+/g, " ").trim();
    const e = [...document.querySelectorAll(${JSON.stringify(only ?? "button, a, summary")})].filter((e) => e.getBoundingClientRect().width && !e.closest("[inert]")).find((e) => said(e).startsWith(${JSON.stringify(name)}));
    if (!e) return null;
    ${then}
  })()`);
  const spot = (name, only) => find(name, only, "const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };");
  const finger = (style) => page.js(`Object.assign(document.getElementById("tap").style, ${JSON.stringify(style)}); 0`);
  /** Hides everything under `veil` pixels from the top in the colour behind it (1), or shows it again (0). */
  page.veil = async (on) => {
    await page.js(`(() => { const v = document.getElementById("veil"), behind = [...document.querySelectorAll(".m-page, .m-panel, body, html")].map((e) => getComputedStyle(e).backgroundColor).find((c) => c !== "rgba(0, 0, 0, 0)" && c !== "transparent"); v.style.background = behind; v.style.opacity = ${on}; })()`);
    await wait(0.27);
  };
  /** Something changes too much to follow: it fades out, `act` goes on while the camera stands still, and what came of it fades in. */
  page.cut = async (act) => {
    await page.veil(1);
    page.still = true;
    await act();
    await wait(1.3);
    page.still = false;
    await page.veil(0);
  };
  /** Taps something. With `then` the picture changes in a `cut`, and `then` goes on in it. */
  page.tap = async (name, only, then) => {
    const at = await page.until(name, () => spot(name, only));
    await finger({ translate: `${at.x + 46}px ${at.y + 58}px`, transition: "none" });
    await real(0.1);
    await finger({ transition: "", opacity: 1, translate: `${at.x}px ${at.y}px` });
    await wait(0.6);
    await finger({ scale: 0.72 });
    await wait(0.12);
    // Not with the mouse: taking a picture at the same moment makes the browser lose it now and then.
    const press = () => find(name, only, "if (e.matches('input, textarea')) e.focus(); else e.click(); return true;");
    if (!then) await press();
    await finger({ scale: 1, opacity: 0 });
    if (then) await page.cut(async () => { await press(); await then(); });
  };
  /** Types a word at a time, over so many seconds. */
  page.words = async (text, over, by = /\S+\s*/g) => { const all = text.match(by); for (const text of all) { await page.send("Input.insertText", { text }); await wait(over / all.length); } };
  /** Glides or zooms: a CSS transform of the whole picture. */
  page.camera = (transform, s = 0.8) => page.js(`Object.assign(document.querySelector(".m-page").style, { transition: "transform ${s}s cubic-bezier(.45,0,.2,1)", transform: ${JSON.stringify(transform)} }); 0`);
  page.scroll = (to, s) => page.js(`(async () => { const b = [...document.querySelectorAll(".m-scroll")].filter((e) => e.scrollHeight > e.clientHeight + 4 && e.clientHeight).at(-1), from = b.scrollTop, t0 = performance.now(); for (let k = 0; k < 1; ) { await new Promise(requestAnimationFrame); k = Math.min(1, (performance.now() - t0) / ${s * 1000}); b.scrollTop = from + (Math.min(${to}, b.scrollHeight - b.clientHeight) - from) * (k * k * (3 - 2 * k)); } })()`);
  return page;
}
