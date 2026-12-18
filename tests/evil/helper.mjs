// What the hidden tests share: the packages, whole runs with scripted agents (never a real AI), and the panel's modules.
import { execSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const ROOT = path.resolve(import.meta.dirname, "../.."), SWARM = path.join(ROOT, "swarm"), PANEL = path.join(SWARM, "panel");
export const source = (f) => fs.readFileSync(path.join(ROOT, f), "utf8").replace(/\r\n/g, "\n");

/** A fresh copy of the project has no packages yet. Several test files start at once, so only one of them installs. */
function ensure(dir, pkg, flags = "") {
  const there = () => fs.existsSync(path.join(dir, "node_modules/.package-lock.json")) && fs.existsSync(path.join(dir, "node_modules", pkg, "package.json"));
  const lock = path.join(dir, "node_modules.evil-lock");
  for (let i = 0; i < 1500 && !there(); i++) {
    let mine = true;
    try { fs.mkdirSync(lock); } catch { mine = false; }
    if (mine) try { if (!there()) execSync(`npm ci --prefer-offline --no-audit --no-fund ${flags}`, { cwd: dir, stdio: "ignore" }); } finally { fs.rmdirSync(lock); }
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }
}
ensure(SWARM, "effect");

const load = (f) => import(pathToFileURL(path.join(SWARM, f)).href);
export const fake = await load("test/fake-swarm.mjs"); // sets MNM_HOME to a folder of its own, so it comes first
export const B = await load("mnm/briefs.mjs"), Talk = await load("mnm/talk.mjs"), Notes = await load("mnm/notes.mjs"), Roles = await load("mnm/roles.mjs"), Runs = await load("mnm/runs.mjs");
const effect = await import(pathToFileURL(createRequire(path.join(SWARM, "package.json")).resolve("effect")).href);
globalThis.Schema ??= effect.Schema;
export const Shape = await load("mnm/schemas.mjs");
/** As T3 reads an agent's answer: throws when it doesn't fit, and leaves out what the shape doesn't have. */
export const decode = (shape, v) => effect.Schema.decodeUnknownSync(shape)(v);

// ---- whole runs ----

export const OWN = "In my own words", DECIDE = "You decide";
/** A question only the user can answer, in words anybody gets. */
export const pref = (question, more = {}) => ({ context: "The new page is nearly planned. Its look is the first thing your visitors will notice.", question, choices: ["Calm", "Bold"], ...more });
export const keepAll = (n = 3) => () => ({ verdicts: Array.from({ length: n }, (_, i) => ({ n: i + 1, keep: true, reason: "Only the user knows." })) });

const base = (size, weak) => ({
  dispatcher: () => ({ size, why: "Because.", search: false, reasoning: "high" }),
  "vet questions": keepAll(),
  questioner: () => ({ question: "Do I still question the user?" }),
  examine: () => (weak ? { weak } : {}), answer: () => ({ answer: "I looked it up." }),
});
/** Plan mode: the Lead answers with these candidate questions. */
export function council(over = {}, { size = "normal", weak, questions, answers = {}, options, ...o } = {}) {
  const says = ({ dir }) => ({ decision: "Use A.", why: "It is simpler.", claims: [], rejected: [], unsure: [], next: ["Switch to A"], worktree: dir, ...(questions && { questions }) });
  return fake.swarm({ ...base(size, weak), lead: says, settle: (c) => ({ ...says(c), rulings: [] }), referee: () => ({ verdicts: [] }), ...over }, answers, { config: { mode: "plan", simple: false }, options, ...o });
}
const PLAN = { summary: "Adds numbers.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"] };
/**
 * Build mode. `whole`: really builds its one task. Otherwise the Lead says that it is there already, so that the run ends after the opening,
 * which is what most of these tests are about.
 */
export function build(over = {}, { size = "normal", weak, questions, answers = {}, whole = false, options, ...o } = {}) {
  const plan = whole ? { ...PLAN, lanes: [{ id: "core", title: "Core", goal: "add", manager: "", tasks: [fake.task("add")] }] } : { ...PLAN, already: "src/a.js has it", lanes: [] };
  const says = () => ({ ...plan, ...(questions && { questions }) });
  return fake.swarm({ ...base(size, weak), lead: says, settle: () => ({ ...says(), rulings: [] }), check: () => ({ verdicts: [{ n: 1, real: true, reason: "I ran it." }] }), ...over }, answers, { options: { harshTests: false, ...options }, ...o });
}
export const step = (run, name) => run.t3.seen.find((s) => s.name === name);
export const brief = (run, name) => step(run, name)?.brief ?? "";
export const asked = (run, state = "open") => run.events.filter((e) => e.type === "question" && (!state || e.state === state));
export const steps = (run) => run.events[0].steps;

/** Numbers that look random and are the same in every run. */
export function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- the panel ----

/** The panel's own modules, bundled as its own tests do it, with React to draw them to text. */
export async function panel() {
  ensure(PANEL, "vite", "--ignore-scripts");
  const { build } = await import(pathToFileURL(path.join(PANEL, "node_modules/vite/dist/node/index.js")).href);
  const at = path.join(PANEL, "evil-entry.tsx"), names = ["seats", "Stage", "Cards", "Chat", "tidy", "reducer", "options", "milestones", "cast"];
  const code = `${names.map((n) => `import * as ${n} from "./src/${n}";`).join("\n")}
import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server";
export default { ${names.join(", ")}, draw: (what, props) => renderToStaticMarkup(createElement(what, props)) };`;
  const { output } = await build({
    root: PANEL, configFile: false, logLevel: "error", build: { ssr: at, write: false }, ssr: { noExternal: true },
    plugins: [{ name: "evil", enforce: "pre", resolveId: (id) => (path.resolve(id) === at ? at : null), load: (id) => (path.resolve(id) === at ? code : null) }], // nothing is written into the project
  });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-")), "panel.mjs");
  fs.writeFileSync(file, output.find((f) => f.type === "chunk" && f.isEntry).code);
  return (await import(pathToFileURL(file).href)).default;
}
/** The page as `npm run build` in swarm/panel makes it, without writing it. */
export async function fresh() {
  ensure(PANEL, "vite", "--ignore-scripts");
  const { build } = await import(pathToFileURL(path.join(PANEL, "node_modules/vite/dist/node/index.js")).href);
  const { output } = await build({ root: `${PANEL}${path.sep}`, configFile: false, logLevel: "error", build: { write: false, cssCodeSplit: false, rollupOptions: { input: path.join(PANEL, "src/main.tsx") } } });
  return { js: output.filter((f) => f.type === "chunk").map((f) => f.code).join("\n").replace(/<\/script/gi, "<\\/script"), css: output.filter((f) => f.fileName.endsWith(".css")).map((f) => f.source).join("\n") };
}
export const browser = () => load("test/browser.mjs");
