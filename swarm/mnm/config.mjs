// Settings for the swarm: ~/.mnm/swarm.json merged over these defaults.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const home = () => process.env.MNM_HOME || path.join(os.homedir(), ".mnm");

export const DEFAULTS = {
  // Models each role may use. Patterns match the model id on any provider that is on in T3 Code.
  roles: {
    council: ["claude-fable-5-2", "claude-opus-5-5", "gemini-4-neon", "*astra*"],
    manager: ["claude-opus-5-5", "claude-sonnet-5-5", "gemini-4-neon", "gemini-4-carbon", "*astra*"],
    worker: ["*deepseek*", "claude-sonnet-5-5", "claude-haiku-5-5", "*sol*"],
  },
  effort: { council: "max", manager: "high", worker: { easy: "low", medium: "medium", hard: "high" } },
  // Least quota (percent left) a provider needs before a role may use it.
  quotaFloor: { council: 30, manager: 20, worker: 5 },
  providers: {}, // { "codex": false } turns one off for the swarm only
  off: [], // models never to use, such as "claude-haiku-5-5", or "codex:gpt-5.6-sol" for one provider only
  freeModels: true, // models whose id ends in "-free"; turn off for private code
  workers: 4, // workers running at once, per manager
  askTimeout: "10 minutes", // planning goes on meanwhile; an unanswered question becomes "You decide"
  plain: true, // ask agents for an everyday-words sentence about what they did
  // Each of these buys safety with time and quota. Small jobs skip the debate and the lane review anyway.
  council: { debate: true, effort: { quick: "medium", small: "medium", normal: "high" } }, // quick: Questioner and Scout; large jobs use effort.council
  harshTests: true, // hidden tests by another model family
  laneReview: true, // each manager checks its finished part
  improve: true, // when the goal is a number, let several agents try to beat the score
  review: true, // reviewers read the finished work
  ask: true, // may ask the user questions; off means the team decides
  size: "auto", // or small, normal, large
  only: [], // when not empty, the only models a run may use, for every role
};

/** What the user told MnM to always or never do, and what they settled for this project. Written by memory.py. */
export function userRules(root) {
  const read = (file) => {
    const items = new Map();
    let text = "";
    try { text = fs.readFileSync(file, "utf8"); } catch {}
    for (const line of text.split("\n")) {
      let r; try { r = JSON.parse(line); } catch { continue; }
      if (r.op === "retire") items.delete(r.id);
      else if (!r.op || r.op === "add") items.set(r.id, r);
    }
    return [...items.values()].filter((r) => (r.kind === "rule" || r.kind === "decision") && typeof r.text === "string");
  };
  // A long project history must never push out what the user said to always do.
  return [...read(path.join(home(), "rules.jsonl")).slice(-30), ...read(path.join(root, ".mnm", "memory.jsonl")).slice(-20)].map((r) => r.text);
}

export function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over ?? {})) {
    const both = v && base[k] && typeof v === "object" && typeof base[k] === "object" && !Array.isArray(v);
    out[k] = both ? merge(base[k], v) : v;
  }
  return out;
}

export function loadConfig(file = path.join(home(), "swarm.json")) {
  if (!fs.existsSync(file)) return DEFAULTS;
  try {
    return merge(DEFAULTS, JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
}
