// What a job needs to know about the place it runs in, and nothing else: hardware only for heavy work, a program only when the job is about it,
// connected tools (MCP) and skills only when the job names what they are for, and what is short right now. Code decides, by words. Usually it is nothing.
import fs from "node:fs";
import { CORE, LOCKED, discover, normalizeMode } from "./context.mjs";
import { onPath } from "../models/direct.mjs";
import { hardware } from "./hardware.mjs";
import { mood } from "./presence.mjs";

const HEAVY = /\b(?:train\w*|fine-?tun\w*|optimi[sz]\w*|solvers?|search space|simulat\w*|render\w*|benchmarks?|datasets?|numeric\w*|matri(?:x|ces)|gpu|cuda|parallel\w*|brute.?force|monte.?carlo|embeddings?|inference|transcod\w*|slow\w*|performance|large files?)\b/i;
/** [the program, what a job says that is about it]. */
const PROGRAMS = [
  ["docker", /docker|container image|compose\.ya?ml/i], ["ffmpeg", /ffmpeg|video|audio|transcod/i], ["blender", /blender|\.blend\b/i], ["psql", /postgres|psql/i], ["sqlite3", /sqlite/i],
  ["redis-server", /\bredis\b/i], ["uv", /pyproject|requirements\.txt|\bpip\b/i], ["cargo", /\brust\b|cargo|\.rs\b/i], ["go", /\bgolang\b|go\.mod|\.go\b/i], ["java", /\bjava\b|gradle|maven/i],
  ["dotnet", /\bdotnet\b|\.csproj|\bC#/i], ["gh", /github (?:pr|issue|release|action)|pull request/i], ["kubectl", /kubernetes|kubectl/i], ["terraform", /terraform/i], ["magick", /imagemagick|image conver/i],
  ["godot", /\bgodot\b/i], ["rojo", /\brojo\b|\bluau\b|roblox/i], ["nvcc", /\bcuda kernel|nvcc/i],
];
const COMMON = new Set(["claude", "server", "code", "tools", "plugin", "local", "remote", "agent", "agents", "swarm", "find", "search", "docs", "context", "design", "file", "files", "test", "tests", "build", "data", "write", "make", "studio"]);
const GB = 1024 ** 3;

/** Connected tools and skills whose own name the job says. */
export function named(names, text) {
  const said = new Set(text.toLowerCase().match(/[a-z][a-z0-9]{3,}/g));
  return names.filter((n) => n.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length > 3 && !COMMON.has(w) && said.has(w))).slice(0, 3);
}
const allowed = (found, config) => found().filter((x) => x.kind !== "tool" && !LOCKED.has(x.name) && !CORE.has(x.name) && normalizeMode(config.context?.[x.name]) !== "off").map((x) => x.name.split("@")[0]);
/** What there is to use, for the Dispatcher: { names, facts }. `computer` stands for the hardware. MNM_HARDWARE says by hand what that is. */
export async function haves({ config = {}, has = onPath, found = discover, machine = () => process.env.MNM_HARDWARE ?? hardware({ now: mood() }) } = {}) {
  const programs = PROGRAMS.map(([p]) => p).filter((p) => has(p));
  let theirs = [];
  try { theirs = [...new Set(allowed(found, config))].slice(0, 40); } catch {}
  const slow = new Promise((ok) => setTimeout(ok, 3000, "").unref()), is = (await Promise.race([Promise.resolve().then(machine).catch(() => ""), slow])).split(". ")[0];
  return { names: ["computer", ...programs, ...theirs], facts: [`To use here: ${[...programs, ...theirs].join(", ") || "nothing special"}${is ? `; computer: ${is}` : ""}`] };
}
/** Lines for the brief of one job, "" when nothing matters. `uses`: what the Dispatcher picked out of `haves` for the whole run. */
export async function around(text, dir, { config = {}, uses = [], has = onPath, found = discover, free = () => { const s = fs.statfsSync(dir); return s.bavail * s.bsize; }, machine = hardware } = {}) {
  const out = [];
  if (HEAVY.test(text) || uses.includes("computer")) out.push(`The computer: ${await machine()}. Spread heavy work over processes and give the graphics card what is measurably faster there. Look at what is free first, and stop what you no longer need. The result has to run on a smaller computer too, unless the job says otherwise.`);
  else if (mood() === "battery") out.push("The computer runs on battery: run only what has to be.");
  const about = PROGRAMS.filter(([p, r]) => uses.includes(p) || r.test(text)).map(([p]) => [p, !!has(p)]).slice(0, 5), here = about.filter(([, x]) => x).map(([p]) => p), not = about.filter(([, x]) => !x).map(([p]) => p);
  if (here.length) out.push(`Installed: ${here.join(", ")}.`);
  if (not.length) out.push(`Not installed: ${not.join(", ")}. Don't install them; say so if the job can't do without.`);
  try {
    const theirs = allowed(found, config), use = [...new Set([...theirs.filter((n) => uses.includes(n)), ...named(theirs, text)])];
    if (use.length) out.push(`The user has these for it: ${use.join(", ")}. Use them where you can reach them.`);
  } catch {}
  try { const left = free(); if (left < 5 * GB) out.push(`Only ${(left / GB).toFixed(1)} GB of disk is free: write little, and clean up.`); } catch {}
  return out.length ? `\n\n# Where you work\n${out.map((l) => `- ${l}`).join("\n")}` : "";
}
