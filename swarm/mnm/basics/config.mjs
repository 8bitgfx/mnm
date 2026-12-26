// Settings for the swarm: ~/.mnm/swarm.json merged over these defaults. A new setting needs a line in DEFAULTS and one in ALLOWED.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { jsonLines, readJson, readText } from "./files.mjs";
import { MAX_PUSHES, PUSH_LENGTH, PUSHES } from "../agents/pushes.mjs";

/** How anybody can run MnM: setup puts no `mnm` command on the computer. */
export const MNM = "npx -y github:8bitgfx/mnm swarm";
/** The library of mods. What is on main there installs without another yes, also for an agent, so only its owner decides what goes in. The variable is for tests and forks. */
export const LIBRARY = "https://github.com/8bitgfx/mnm-mods";
export const libraryRepo = () => process.env.MNM_MODS_REPO || LIBRARY;
export const home = () => process.env.MNM_HOME || path.join(os.homedir(), ".mnm");
/** How an agent calls MnM: the installed copy, which starts at once, or else the one from the web. */
export const mnm = () => { const cli = path.join(home(), "app/swarm/cli.mjs"); return fs.existsSync(cli) ? `node "${cli.replaceAll("\\", "/")}"` : MNM; };
export const t3Home = () => process.env.T3CODE_HOME || path.join(os.homedir(), ".t3");
export const configFile = () => path.join(home(), "swarm.json");

const COUNCIL = ["claude-fable-5-2+", "claude-opus-5-5+", "gemini-4-neon+", "*astra*"];

export const DEFAULTS = {
  mode: "plan", // plan: the council answers a question and tests its answer. build: the whole team makes something
  straight: false, // build only, one job at a time (--straight): no questions or debate, the Lead plans and one strong worker builds
  // Models each role may use. Patterns match the model id on any provider that is on in T3 Code. A "+" at the end: that version or a newer one.
  roles: {
    council: COUNCIL, // plans and questions
    reviewer: COUNCIL, // the Checker. Follows the council until the user picks, and never comes from the Lead's company while another can.
    manager: ["claude-opus-5-5+", "claude-sonnet-5-5+", "gemini-4-neon+", "gemini-4-carbon+", "*astra*", "gemini-4-hydrogen+"],
    worker: ["*deepseek*", "claude-sonnet-5-5+", "claude-haiku-5-5+", "*sol*", "gemini-4-hydrogen+"],
    explainer: [], // says the outcome in plain words. Empty: a model on the user's own computer when one is on, or else a cheap worker
    wildcard: [], // proposes a bold alternative. Empty: the best of the council, from another family than the Lead when there is one
  },
  // How hard each role thinks, whatever the size of the job. The panel calls it Reasoning level. "auto" lets the Dispatcher pick one of LEVELS for each job, so nobody pays for the deepest one without choosing it.
  effort: { council: "auto", manager: "auto", worker: { easy: "auto", medium: "auto", hard: "auto" } },
  // Least quota (percent left) a provider needs before a role may use it.
  quotaFloor: { council: 30, manager: 20, worker: 5 },
  providers: {}, // { "codex": false } turns one off for the swarm only
  context: {}, // { "roblox-studio": false } overrides automatic MCP/plugin/skill loading in swarm worktrees
  off: [], // models never to use, such as "claude-haiku-5-5", or "codex:gpt-5.6-sol" for one provider only
  // Faster answers for more money. Nothing is faster until the user allows it for a provider: { "claudeAgent": "fast" }. A role can only
  // lower that, never raise it: the lower of the two counts, so the two limits can't add up or contradict each other. Values: SPEEDS.
  speed: { providers: {}, roles: {} },
  freeModels: true, // models whose id ends in "-free"; turn off for private code
  workers: 3, // workers running at once, per part. A part with 1 to 3 jobs still takes one wave, and 4 parts have 12 copies at work instead of 16. Fewer when quota is short: globalCap in schedule.mjs
  askTimeout: "10 minutes", // planning goes on meanwhile; an unanswered question becomes "You decide"
  simple: true, // results and chat answers in everyday words; the details stay one tap away. "always": also when the outcome is plain already
  showAndTell: true, // write a visual Markdown + JSON report after a run and after long steps
  // Each of these buys safety with time and quota. A small job skips some of them anyway.
  council: { debate: true, effort: { quick: "medium", wildcard: "medium" } }, // quick: Questioner and the Helper who looks things up, who shouldn't keep the rest waiting
  packs: true, // installed mods whose signs are in the goal join the run with their experts, rules and checks (mods/join.mjs)
  pushes: PUSHES, // what the Lead may be asked in the Questioner's name, where the job needs it: better, faster, cheaper? Empty is off
  wildcard: true, // one more AI proposes a bold alternative to the draft; the Lead rules on it
  harshTests: true, // hidden tests, written by the Checker before there is any code
  smallTests: false, // also for a small job, where otherwise the Checker tests in the review the promises
  improve: true, // when the goal is a number, let several agents try to beat the score
  pulse: true, // a running agent that gets nowhere is told so, once
  review: true, // the Checker reads the finished work
  ask: true, // may ask the user questions; off means the team decides
  away: false, // nobody is there to answer: questions are asked and written down, but not waited for
  together: true, // in a project shared with others (tasks/): takes free tasks, answers, checks and lets work in by itself. Off: only what a person presses or types
  tasksAtOnce: 5, // shared tasks that MnM works on side by side by itself. quotaFloor holds here as for every run
  tasksPerDay: null, // how many it takes by itself in 24 hours; null: as many as there are
  size: "auto", // or small, normal, large
  autoUpdate: true, // MnM installs new versions by itself, between runs
  tidyAgents: false, // also removes what agents of Claude Code left in the temp folder and nobody used for a week. Off, as it isn't MnM's own (basics/tidy.mjs)
  contribute: "ask", // improving MnM itself: off, ask (nothing is sent before the user says so), or auto (what is only about MnM goes to its private repo as an issue). A new install starts with auto, see `sending`
  only: [], // when not empty, the only models a run may use, for every role
};

/** How fast a provider can answer, slowest first. "off" is its normal speed and price. */
export const SPEEDS = ["off", "fast", "superfast", "ultrafast"];
/** The fastest this role may have at this provider. */
export const speedCap = (config, instanceId, role) =>
  SPEEDS[Math.max(0, Math.min(SPEEDS.indexOf(config.speed?.providers?.[instanceId] ?? "off"), SPEEDS.indexOf(config.speed?.roles?.[role] ?? "ultrafast")))];

const worker = { easy: "low", medium: "medium", hard: "high" };
/** The reasoning levels: what each role gets. The panel offers the same ones, in options.ts. */
export const LEVELS = {
  low: { council: "low", manager: "low", worker: { easy: "low", medium: "low", hard: "medium" } },
  medium: { council: "medium", manager: "medium", worker },
  high: { council: "high", manager: "high", worker },
  max: { council: "max", manager: "high", worker },
};
export const isAuto = (config) => config.effort.council === "auto";
/**
 * These settings with every "auto" filled in: from `level`, or from the council's own level when the user picked that.
 * `adapts` names what was left to MnM: there a model may think less when that costs it next to nothing (rank). A level the user picked holds.
 */
export function withLevel(config, level) {
  const { effort } = config, open = (v) => !v || v === "auto";
  const left = [["council", effort.council], ["manager", effort.manager], ...Object.keys(worker).map((k) => [`worker/${k}`, effort.worker?.[k]])].filter(([, v]) => open(v)).map(([k]) => k);
  if (!left.length) return config;
  const full = LEVELS[isAuto(config) ? level : effort.council] ?? LEVELS.high, or = (own, filled) => (open(own) ? filled : own);
  // Only what was left open: the Dispatcher and the Questioner ask for a level of their own before anybody picked one.
  return { ...config, adapts: isAuto(config) ? left : [], effort: { council: or(effort.council, full.council), manager: or(effort.manager, full.manager), worker: Object.fromEntries(Object.entries(full.worker).map(([k, v]) => [k, or(effort.worker?.[k], v)])) } };
}

// ---- What the panel and the command line may change, and the values each setting takes ----

const str = (max = 200) => (v) => typeof v === "string" && v.length > 0 && v.length <= max;
const names = (max) => (v) => Array.isArray(v) && v.length <= max && v.every(str());
const list = names(100);
const bool = (v) => typeof v === "boolean";
const percent = (v) => typeof v === "number" && v >= 0 && v <= 100;
const switches = (v) => v && typeof v === "object" && !Array.isArray(v) && Object.entries(v).every(([k, x]) => str(100)(k) && bool(x));
const speed = (v) => SPEEDS.includes(v);
const speeds = (v) => v && typeof v === "object" && !Array.isArray(v) && Object.entries(v).every(([k, x]) => str(100)(k) && speed(x));
const contextMode = (x) => bool(x) || x === "on" || x === "demand" || x === "off";
const contextModes = (v) => v && typeof v === "object" && !Array.isArray(v) && Object.entries(v).every(([k, x]) => str(100)(k) && contextMode(x));
const ALLOWED = {
  mode: (v) => ["plan", "build"].includes(v),
  straight: bool,
  roles: { council: list, reviewer: list, manager: list, worker: list, explainer: list, wildcard: list },
  effort: { council: str(20), manager: str(20), worker: { easy: str(20), medium: str(20), hard: str(20) } },
  quotaFloor: { council: percent, manager: percent, worker: percent },
  providers: switches,
  context: contextModes,
  off: names(2000),
  speed: { providers: speeds, roles: { council: speed, reviewer: speed, manager: speed, worker: speed, explainer: speed, wildcard: speed } },
  freeModels: bool,
  workers: (v) => Number.isInteger(v) && v >= 1 && v <= 32,
  askTimeout: str(50),
  council: { debate: bool },
  packs: bool,
  pushes: (v) => Array.isArray(v) && v.length <= MAX_PUSHES && v.every((q) => str(PUSH_LENGTH)(q) && q.trim()),
  wildcard: bool,
  pulse: bool,
  harshTests: bool,
  smallTests: bool,
  improve: bool,
  review: bool,
  ask: bool,
  away: bool,
  together: bool,
  tasksAtOnce: (v) => Number.isInteger(v) && v >= 1 && v <= 50,
  tasksPerDay: (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 1000),
  size: (v) => ["auto", "small", "normal", "large"].includes(v),
  autoUpdate: bool,
  tidyAgents: bool,
  simple: (v) => bool(v) || v === "always",
  showAndTell: bool,
  contribute: (v) => ["off", "ask", "auto"].includes(v),
  only: list,
};

/** Throws, with the status the panel's server should answer, when these aren't settings somebody may change. */
export function checkSettings(body, allowed = ALLOWED, at = "") {
  const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(`${at || "body"} must be an object`);
  for (const [k, v] of Object.entries(body)) {
    const rule = Object.hasOwn(allowed, k) ? allowed[k] : null;
    if (!rule) fail(`Unknown setting: ${at}${k}`);
    if (typeof rule !== "function") checkSettings(v, rule, `${at}${k}.`);
    else if (!rule(v)) fail(`Wrong value for ${at}${k}`);
  }
}

export function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over ?? {})) {
    const both = v && base[k] && typeof v === "object" && typeof base[k] === "object" && !Array.isArray(v);
    out[k] = both ? merge(base[k], v) : v;
  }
  return out;
}

/** Written by the first setup on a computer without MnM (../../app/setup.mjs), and never by an update. */
export const newFile = (dir = home()) => path.join(dir, "new-install.json");
/**
 * What `contribute` counts as, and since when with auto. An update must never switch sending on: who has MnM and chose nothing keeps "ask", and so does an "auto"
 * without `autoSince`, because older versions meant "ask" by it. Notes from before `autoSince` are never sent by themselves.
 */
function sending(own, dir) {
  if (own.contribute === undefined) { const at = readJson(newFile(dir))?.at; return Date.parse(at) ? { contribute: "auto", autoSince: at } : { contribute: "ask" }; }
  return own.contribute !== "auto" ? { autoSince: undefined } : Date.parse(own.autoSince) ? {} : { contribute: "ask", autoSince: undefined };
}

export function loadConfig(file = configFile()) {
  if (!fs.existsSync(file)) { const s = sending({}, path.dirname(file)); return s.autoSince ? { ...DEFAULTS, ...s } : DEFAULTS; }
  try {
    const own = JSON.parse(fs.readFileSync(file, "utf8")), all = { ...merge(DEFAULTS, own), ...sending(own, path.dirname(file)) };
    return own?.roles?.reviewer ? all : { ...all, roles: { ...all.roles, reviewer: all.roles.council } };
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
}

/** What the user told MnM to always or never do, and what they settled for this project, as older MnM versions wrote it down. */
export function userRules(root) {
  const read = (file) => {
    const items = new Map();
    for (const r of jsonLines(readText(file))) {
      if (r.op === "retire") items.delete(r.id);
      else if (!r.op || r.op === "add") items.set(r.id, r);
    }
    return [...items.values()].filter((r) => (r.kind === "rule" || r.kind === "decision") && typeof r.text === "string");
  };
  // A long project history must never push out what the user said to always do.
  const always = read(path.join(home(), "rules.jsonl")).slice(-30), here = read(path.join(root, ".mnm", "memory.jsonl")).slice(-20);
  return [...always, ...here].map((r) => r.text);
}
