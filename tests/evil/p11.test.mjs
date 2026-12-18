// P11: who talks to whom on the stage: calm, only moved by the graphics card, and clear in every theme, also for who wants no motion.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { browser, panel, source } from "./helper.mjs";

let P;
before(async () => { P = await panel(); });
const css = source("swarm/panel/src/mnm.css");

const orb = (name, more = {}) => ({ key: name, name, to: name, model: "claude-opus-5-5", state: "working", verdict: null, thread: null, big: true, doing: "", said: null, why: null, seconds: null, boss: null, nth: 0, lane: null, quiet: false, ...more });
const orbs = [orb("Lead"), orb("Questioner", { model: "gemini-4-neon" }), orb("Referee"), orb("Scout", { state: "ghost" })];
const value = { plan: 0, build: null, check: 0, done: 0, total: 4 };
const draw = (talk, more = {}) => P.draw(P.Stage.Stage, { orbs, mode: "plan", value, mood: "busy", talk, onPick() {}, onCrew() {}, ...more });
const buttons = (html) => Object.fromEntries([...html.matchAll(/<button\b[^>]*class="m-orb"[^>]*>/g)].map(([b]) => [/aria-label="([^",]*)/.exec(b)[1], /data-talk="([^"]*)"/.exec(b)?.[1]]));

// "set data-talk='from' and data-talk='to' on the speaking and listening orbs, render .m-talk-line, .m-talk-dot, and .m-talk-head inside .m-talk"
test("P11 the one who speaks and the one who listens are marked, and nobody else", () => {
  for (const [from, to] of [["Lead", "Questioner"], ["Questioner", "Lead"]]) {
    const html = draw({ from, to });
    assert.deepEqual(buttons(html), { Lead: undefined, Questioner: undefined, Referee: undefined, [from]: "from", [to]: "to" });
    const group = /<g class="m-talk"[^]*?<\/g><\/g>/.exec(html)?.[0] ?? "";
    for (const part of ["m-talk-line", "m-talk-dot", "m-talk-head"]) assert.equal(html.split(`class="${part}"`).length, 2, `one ${part}`);
    for (const part of ["m-talk-line", "m-talk-dot", "m-talk-head"]) assert.ok(group.includes(part), `${part} inside .m-talk`);
    assert.doesNotMatch(html, /m-talk-run|NaN|undefined/);
    // "driven by talkCue(from, to, orbit)": the arrow sits where the line ends, turned the way the cue says.
    const { at, orbit } = P.seats.arrange(orbs, "plan"), cue = P.seats.talkCue(at.get(from), at.get(to), orbit);
    assert.ok(group.includes(`d="${cue.d}"`));
    assert.ok(group.includes(`translate(${cue.end.x.toFixed(2)} ${cue.end.y.toFixed(2)}) rotate(${cue.end.angle.toFixed(1)})`));
  }
  for (const talk of [null, undefined]) { const html = draw(talk); assert.doesNotMatch(html, /data-talk|m-talk/); }
  // Somebody who isn't on the stage draws no line into nowhere.
  assert.doesNotMatch(draw({ from: "Lead", to: "Nobody" }), /m-talk-line|NaN/);
});

/** [selector or @rule, body] for everything in a stylesheet, one level at a time. */
function rules(text) {
  const out = []; let depth = 0, from = 0, head = "";
  text = text.replace(/\/\*[^]*?\*\//g, "");
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{" && depth++ === 0) { head = text.slice(from, i).split(";").pop().trim(); from = i + 1; }
    else if (text[i] === "}" && --depth === 0) { out.push([head, text.slice(from, i)]); from = i + 1; }
  }
  return out;
}
const props = (body) => body.split(";").map((d) => d.split(":")[0].trim()).filter(Boolean);
const all = rules(css), frames = new Map(all.filter(([h]) => h.startsWith("@keyframes")).map(([h, b]) => [h.split(/\s+/)[1], rules(b)]));
const aboutTalk = (h) => /m-talk|data-talk/.test(h);

// "the sliding bar .m-talk-run and stroke-dashoffset animations (@keyframes m-line, @keyframes m-run) are completely removed; talking indicators use
// only transform and opacity animations"
test("P11 the sliding bar is gone, and only transform and opacity ever move", () => {
  for (const f of ["swarm/panel/src/mnm.css", "swarm/panel/src/Stage.tsx", "swarm/panel.html"]) assert.ok(!source(f).includes("m-talk-run"), f);
  assert.ok(!frames.has("m-line") && !frames.has("m-run"));
  const mine = all.flatMap(([h, b]) => (/^@(media|container|supports)/.test(h) ? rules(b) : [[h, b]])).filter(([h]) => aboutTalk(h)), used = new Set();
  for (const part of [/\.m-talk-line/, /\.m-talk-dot/, /\.m-talk-head/, /data-talk=["']?from/]) assert.ok(mine.some(([h]) => part.test(h)), `${part} has a style`);
  for (const [h, b] of mine) {
    assert.doesNotMatch(b, /stroke-dashoffset/, h);
    for (const [, v] of b.matchAll(/animation(?:-name)?\s*:([^;]*)/g)) for (const name of frames.keys()) if (new RegExp(`(^|[\\s,])${name}($|[\\s,])`).test(v)) used.add(name);
  }
  assert.ok(used.size, "who speaks is seen to speak");
  for (const name of used) for (const [, b] of frames.get(name)) assert.deepEqual(props(b).filter((p) => !["transform", "opacity", "animation-timing-function"].includes(p)), [], name);
});

// "leave Dial.tsx untouched"
test("P11 the dial in the middle is the one from before", () => {
  assert.equal(crypto.createHash("sha256").update(source("swarm/panel/src/Dial.tsx")).digest("hex"), "f3cf953dea2fb594e39615a4396b5df8133a24e4d5a88a67730903eab0ddad4f");
});

// "remain clear in both light and dark themes and under prefers-reduced-motion: reduce": as a real browser works the styles out.
test("P11 light or dark, narrow or wide, moving or still: the line, its arrow and the speaker's ring can be seen", async (t) => {
  const { browser: there, open } = await browser();
  if (!there()) return t.skip("no Edge or Chrome here");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-")), "stage.html");
  fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>${css}</style><div data-mnm><div class="m-panel">${draw({ from: "Lead", to: "Questioner" })}</div></div>`);
  const page = await open(pathToFileURL(file).href);
  t.after(() => page.close());
  for (const width of [390, 520]) for (const dark of [false, true]) for (const still of [false, true]) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: still ? "reduce" : "no-preference" }] });
    const seen = await page.js(`(async () => {
      document.documentElement.classList.toggle("dark", ${dark});
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      const of = (sel, pseudo) => { const e = document.querySelector(sel), s = getComputedStyle(e, pseudo); return { shown: s.display !== "none" && s.visibility === "visible", opacity: Number(s.opacity), stroke: s.stroke, fill: s.fill, width: parseFloat(s.strokeWidth), content: s.content, ring: s.boxShadow !== "none" || (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || parseFloat(s.borderTopWidth) > 0 || s.backgroundImage !== "none" || s.backgroundColor !== "rgba(0, 0, 0, 0)" }; };
      const ours = document.getAnimations().filter((a) => a.effect.target.closest(".m-talk") || (a.effect.target.closest("[data-talk]") && a.effect.pseudoElement === "::after"));
      const moves = [...new Set(ours.flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k))))].filter((k) => !["offset", "computedOffset", "easing", "composite"].includes(k));
      // The clearest moment of a beat counts: what breathes or spreads is faint at times.
      const look = () => ({ line: of(".m-talk-line"), head: of(".m-talk-head"), dot: of(".m-talk-dot"), ring: of('.m-orb[data-talk="from"] .m-float', "::after") }), best = look();
      for (const a of ours) a.pause();
      for (let part = 0.05; part < 1; part += 0.15) {
        for (const a of ours) a.currentTime = (a.effect.getTiming().delay || 0) + a.effect.getComputedTiming().duration * part;
        for (const [k, v] of Object.entries(look())) best[k].opacity = Math.max(best[k].opacity, v.opacity);
      }
      return { ...best, moves, endless: ours.filter((a) => a.effect.getTiming().iterations === Infinity).length };
    })()`);
    const about = `${width}px, ${dark ? "dark" : "light"}, ${still ? "still" : "moving"}: ${JSON.stringify(seen)}`;
    for (const part of ["line", "head"]) assert.ok(seen[part].shown && seen[part].opacity >= 0.15 && seen[part].stroke !== "none" && seen[part].width > 0, `${part} at ${about}`);
    assert.ok(seen.dot.shown && seen.dot.opacity > 0 && (seen.dot.fill !== "none" || seen.dot.stroke !== "none"), `dot at ${about}`);
    assert.ok(seen.ring.shown && !["none", "normal"].includes(seen.ring.content) && seen.ring.opacity > 0 && seen.ring.ring, `the speaker's ring at ${about}`);
    assert.deepEqual(seen.moves.filter((m) => !["transform", "opacity"].includes(m)), [], about);
    if (still) assert.equal(seen.endless, 0, about); else assert.ok(seen.moves.length, about);
  }
});
