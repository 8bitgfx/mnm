// P14: the Wildcard in the panel: the switch, the models, the seat and the group. The panel's own code, bundled and run here without a browser.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { DEFAULTS } from "../../swarm/mnm/config.mjs";
import { crowd } from "../../swarm/panel/dev/crowd.mjs";
import { read, rng, ROOT } from "./help.mjs";

const PANEL = path.join(ROOT, "swarm/panel").replace(/\\/g, "/"), ENTRY = `${PANEL}/evil-entry.ts`;
// A fold is closed at first and makes nothing. Here every one is open.
const OPEN = `import { createElement, Fragment } from "react"; export const Fold = ({ name, count, children }) => createElement(Fragment, null, name, " ", count, children());`;
const CODE = `
  import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server";
  import { EveryRun } from "./src/EveryRun"; import { modelName } from "./src/brands";
  export { PARTS } from "./src/options"; export { cast, roleOf } from "./src/cast"; export { arrange, NAME } from "./src/seats";
  export { mates, teamOf } from "./src/mates"; export { reduceEvents } from "./src/reducer"; export { modelName };
  export const settings = (props) => renderToStaticMarkup(createElement(EveryRun, { onChooseProject() {}, ...props }));`;
const { build } = await import(pathToFileURL(`${PANEL}/node_modules/vite/dist/node/index.js`).href);
const { output } = await build({
  root: PANEL, configFile: false, logLevel: "error", build: { ssr: ENTRY, write: false }, ssr: { noExternal: true },
  plugins: [{ name: "evil", enforce: "pre", resolveId: (id) => (id.replace(/\\/g, "/") === ENTRY ? ENTRY : /\/Fold(\.tsx)?$/.test(id) ? `${PANEL}/evil-fold.js` : null), load: (id) => (id === ENTRY ? CODE : id === `${PANEL}/evil-fold.js` ? OPEN : null) }],
});
const bundle = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-p14-")), "panel.mjs");
fs.writeFileSync(bundle, output[0].code);
const P = await import(pathToFileURL(bundle).href);
const t = (n) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();

test("P14 Settings has one switch for it, for plans and builds, that says it is recommended", () => {
  // "exposes a 'Wildcard' switch in Settings > Steps (on by default, both plan and build, one plain sentence noting it is recommended)"
  const mine = P.PARTS.filter((p) => p.name === "Wildcard");
  assert.equal(mine.length, 1);
  const [p] = mine;
  assert.ok(!p.onlyBuild); assert.match(p.info.text, /recommended/i);
  assert.deepEqual([p.get(DEFAULTS), p.get({ wildcard: false }), p.get({})], [true, false, undefined]);
  assert.deepEqual([p.set(true), p.set(false)], [{ wildcard: true }, { wildcard: false }]);
  // "rebuilt swarm/panel.html"
  const page = read("swarm/panel.html");
  for (const text of [p.info.text, P.roleOf("Wildcard")]) assert.ok(page.includes(text) || page.includes(JSON.stringify(text).slice(1, -1)), `the built panel says: ${text}`);
});

test("P14 the model picker suggests Gemini Neon at medium only while it can be used", () => {
  // "a 'Wildcard' role under Settings > Models per role (suggesting Gemini Neon at medium only when available in usable models)"
  const ai = (id, more) => ({ id, name: id, provider: id.split(":")[0], family: "x", free: false, efforts: ["medium"], quota: null, benchmarks: null, record: null, ...more });
  const row = (ids, config = {}) => {
    const models = { providers: ["c", "g"].map((id) => ({ id, name: id, enabled: true })), models: ids.map((id) => ai(id)), picks: {} };
    const html = P.settings({ models, config: { ...DEFAULTS, ...config } });
    const rows = [...html.matchAll(/<button\b[^>]*aria-expanded[^>]*>(.*?)<\/button>/gs)].map((m) => m[1].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()).filter((x) => x.startsWith("Wildcard"));
    assert.equal(rows.length, 1, "one row in the list of roles");
    return rows[0];
  };
  const opus = "c:claude-opus-5-5", neon = "g:gemini-4-neon", name = P.modelName(neon);
  // "a subtle suggestion such as `MnM picks · suggests ${modelName(neon.id)} (medium)`"
  const says = row([opus, neon]);
  assert.ok(says.includes(name) && /\bmedium\b/i.test(says), says);
  // "otherwise display `MnM picks` (never name an absent model)"
  for (const [ids, config] of [[[opus]], [[opus, neon], { off: ["gemini-4-neon"] }], [[opus, neon], { providers: { g: false } }], [[]]]) {
    const plain = row(ids, config);
    assert.match(plain, /MnM picks/); assert.doesNotMatch(plain, /neon|suggest/i, JSON.stringify([ids, config]));
  }
  assert.doesNotMatch(row([opus, neon], { roles: { ...DEFAULTS.roles, wildcard: ["claude-opus-5-5"] } }), /MnM picks|suggests/, "the user picked");
  const { wildcard: _, ...roles } = DEFAULTS.roles;
  assert.match(row([opus], { roles }), /MnM picks/, "a server from before the Wildcard");
});

/** Every logo and every name on the stage, as boxes: the sizes the panel's own tests use. */
function tidy(orbs, scene, about) {
  const box = [...[...scene.at].map(([key, p]) => ({ key, ...p })), ...scene.more.map((m) => ({ ...m, key: "more" }))].flatMap((p) => {
    const o = orbs.find((x) => x.key === p.key), h = p.size / 2, wide = (o?.lane !== null || scene.tall < 120 ? P.NAME.lane : P.NAME.wide) / 2;
    const half = o?.lane === null ? Math.min(wide, 1 + o.name.length * 0.95) : wide, logo = { of: p.key, l: p.x - h, r: p.x + h, t: p.y - h, b: p.y + h };
    return o && !o.boss ? [logo, { of: p.key, l: p.x - half, r: p.x + half, t: p.y + h + 1, b: p.y + h + scene.high }] : [logo];
  });
  for (const a of box) {
    assert.ok(Math.hypot(Math.max(a.l - 50, 0, 50 - a.r), Math.max(a.t - 50, 0, 50 - a.b)) >= scene.ring, `${about}: ${a.of} is off the ring`);
    assert.ok(a.l >= 0 && a.r <= 100 && a.t >= 50 - scene.tall / 2 && a.b <= 50 + scene.tall / 2, `${about}: ${a.of} is inside`);
    for (const b of box) assert.ok(a.of === b.of || a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t, `${about}: ${a.of} and ${b.of}`);
  }
}
const look = (events) => { const run = P.reduceEvents(events), orbs = P.cast(run, null); return { orbs, scene: P.arrange(orbs, run.mode) }; };
const COUNCIL = ["Questioner", "Dispatcher", "Lead", "Wildcard", "Scout", "Librarian"], BUILD = [...COUNCIL, "Harsh test writer", "Reviewer", "Referee"];
const lanes = ["Backend", "Checkout screens", "Email", "Search and filters"].map((title, i) => ({ id: `l${i}`, title, tasks: [{ id: `j${i}`, title: `Job ${i}` }] }));

test("P14 nine roles and four parts sit apart from each other, in any order, and the Wildcard keeps its seat", () => {
  // "seats 'Wildcard' cleanly in both plan and build layouts with zero overlap across 9 roles + 4 lanes", "its own non-overlapping seat in `BUILD`"
  const start = (mode, team) => ({ at: t(0), type: "start", mode, goal: "g", team }), seat = new Set(), r = rng(14);
  for (let i = 0; i < 60; i++) {
    const others = BUILD.filter((w) => w !== "Wildcard"), team = r.shuffle(["Wildcard", ...(i < 20 ? others : others.filter(() => r.bool()))]);
    const { orbs, scene } = look([start("build", team), { at: t(1), type: "plan", lanes }, { at: t(2), type: "thinking", who: r.pick(team), model: "m" }]), about = team.join(", ");
    assert.equal(orbs.filter((o) => !o.boss).length, team.length + 4, about);
    tidy(orbs, scene, about);
    seat.add(JSON.stringify(scene.at.get("Wildcard")));
  }
  assert.equal(seat.size, 1, [...seat].join());
  // "Add "Wildcard" to `ORDER` right after "Questioner"": round the table it is the Lead, the Questioner, the Wildcard
  const { orbs, scene } = look([start("plan", r.shuffle([...COUNCIL, "Referee"]))]);
  tidy(orbs, scene, "plan");
  const hour = (w) => { const p = scene.at.get(w); return (Math.atan2(p.x - 50, 50 - p.y) / (2 * Math.PI) + 1.0001) % 1; };
  assert.deepEqual([...COUNCIL, "Referee"].sort((a, b) => hour(a) - hour(b)).slice(0, 3), ["Lead", "Questioner", "Wildcard"]);
});

test("P14 from 1 to 60 AIs there is room for the Wildcard too, and up to 40 everybody is seen", () => {
  // "and 1..60 crowds", "still keep all 40-AI crowd layouts fitting without `+more`"
  for (let n = 1; n <= 60; n++) for (const stage of n === 8 || n === 9 ? [] : ["build", "late", "over"]) { // crowd() can't make a build that small
    const plain = crowd(n, stage), at = plain.findIndex((e) => e.type === "said" || e.type === "thinking"), here = plain.some((e) => e.who === "Wildcard");
    const events = here ? plain : plain.toSpliced(at, 0, { at: plain[at].at, type: "said", who: "Wildcard", model: "g:gemini-4-neon", ok: true, plain: "A table." });
    const { orbs, scene } = look(events), about = `${n} ${stage}`;
    tidy(orbs, scene, about);
    assert.ok(scene.at.has("Wildcard"), about);
    assert.equal(scene.at.size + scene.more.reduce((k, m) => k + m.count, 0), orbs.length, about);
    if (n <= 40) assert.equal(look(plain).scene.more.length, 0, `${about} all fit`);
  }
});

test("P14 the team list has it among those who try things out", () => {
  // "groups 'Wildcard' under 'Tries things out' / 'Tries out'"
  const groups = (...who) => {
    const run = P.reduceEvents([{ at: t(0), type: "start", goal: "g" }, ...who.map((w, i) => ({ at: t(i + 1), type: "said", who: w, model: "m" }))]);
    return Object.fromEntries(P.teamOf(run, P.mates(run)).map((g) => [g.title, g.mates.map((m) => m.key)]));
  };
  assert.deepEqual(groups("Lead", "Wildcard"), { Decides: ["Lead"], "Tries out": ["Wildcard"] });
  assert.deepEqual(groups("Lead", "Wildcard", "Helper 1")["Tries things out"], ["Wildcard", "Helper 1"]);
  // "Add `Wildcard: "Proposes and tries a bold alternative"` to `ROLE`"
  assert.equal(P.roleOf("Wildcard"), "Proposes and tries a bold alternative");
});
