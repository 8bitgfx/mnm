// MnM rethinks itself: when that is due, and what its own runs say about it, in numbers only. Nothing here says what a run was about.
// ../improve.mjs does the rest: the job, the proof and the pull request, the same way as for any fix.
import fs from "node:fs";
import { jsonLines, readText } from "./files.mjs";
import { ownWork } from "./privacy.mjs";
import { runFile, runsDir } from "./runs.mjs";
import { spend } from "./spend.mjs";

const DAY = 86400000, WEEK = 7 * DAY, MOST = 20;
/** With fewer finished runs there is nothing to learn from. */
export const LEAST = 3;
/** What the one who built MnM says to every model that looks at it. */
export const FREE = `"You're smarter than the system I've built. Don't preserve it out of politeness."`;

const ROLES = ["Questioner", "Dispatcher", "Scout", "Lead", "Referee", "Judge", "Harsh test writer", "Explainer"];
/** A job is called after what it builds, and that is the project's business. Here it is only a worker. */
const roleOf = (who) => ROLES.find((r) => r === who) ?? (/^Reviewer/.test(who) ? "Reviewer" : /^Helper/.test(who) ? "Helper" : / manager$/.test(who) ? "Manager" : "Worker");

/** One finished run as numbers, from its log. Null when it didn't end. `used`: what spend() says. */
export function measure(events, used = null) {
  const start = events.find((e) => e.type === "start"), end = events.findLast((e) => e.type === "end");
  if (!start || !end) return null;
  const roles = {}, of = (who) => (roles[roleOf(who)] ??= { turns: 0, minutes: 0, usd: 0, raised: 0, taken: 0 }), since = new Map(), jobs = new Map();
  for (const e of events) {
    const at = Date.parse(e.at);
    if (e.type === "thinking") since.set(e.who, since.get(e.who) ?? at);
    if (e.type === "said" && since.has(e.who)) { const r = of(e.who); r.turns++; r.minutes += (at - since.get(e.who)) / 60000; since.delete(e.who); }
    if (e.type === "debate" && e.to === "Lead" && e.stance !== "agree") of(e.from).raised++;
    if (e.type === "debate" && e.from === "Lead" && e.stance !== "dispute" && ROLES.concat("Reviewer", "Helper").includes(roleOf(e.to)) && roleOf(e.to) !== "Lead") of(e.to).taken++;
    if (e.type === "job" && e.state !== "working") jobs.set(e.job, [...(jobs.get(e.job) ?? []), e.state]);
  }
  for (const a of used?.agents ?? []) of(a.who).usd += a.usd ?? 0;
  const tried = [...jobs.values()], gates = events.filter((e) => e.type === "gate" && !e.name.startsWith("claims "));
  return {
    version: start.version ?? "older", mode: start.mode, size: events.find((e) => e.phase === "plan")?.size ?? "?", minutes: (Date.parse(end.at) - Date.parse(start.at)) / 60000,
    held: end.ok === true, usd: used ? used.total.usd : null, roles,
    jobs: tried.length, atOnce: tried.filter((s) => s[0] === "done").length, lost: tried.filter((s) => s.at(-1) === "failed").length, gates: gates.length, gatesFailed: gates.filter((g) => !g.ok).length,
  };
}

/** The finished runs, the latest first: [{ id, at }]. Those in which MnM works on itself don't count. */
export function ended() {
  let files = [];
  try { files = fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")); } catch {}
  return files.flatMap((f) => {
    const id = f.slice(0, -6), events = jsonLines(readText(runFile(id))), end = events.findLast((e) => e.type === "end"), start = events.find((e) => e.type === "start");
    return end && start && !ownWork(start.project) ? [{ id, at: end.at ?? "" }] : [];
  }).sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * Why a rethink is due, or "". `past`: the earlier ones, each with `mind` (the model) and `at`. `mind`: the best model there is now.
 * A model that never looked at MnM is worth a look right away. Otherwise once a week, and only when there is something new to learn from.
 */
export function due({ past, mind, runs = ended(), now = Date.now() }) {
  if (!mind) return "";
  const last = past.map((p) => p.at).sort().at(-1) ?? "", fresh = runs.filter((r) => r.at > last).length;
  if (last && now - Date.parse(last) < DAY) return "";
  if (runs.length >= LEAST && !past.some((p) => p.mind === mind)) return "a model that never looked at MnM before";
  return fresh >= LEAST && (!last || now - Date.parse(last) >= WEEK) ? `${fresh} new runs to learn from` : "";
}

const n = (x) => (x >= 10 ? String(Math.round(x)) : x.toFixed(1));
/** The last runs in lines of numbers, for whoever rethinks MnM. */
export async function numbers(runs = ended().slice(0, MOST)) {
  const all = (await Promise.all(runs.map(async (r) => measure(jsonLines(readText(runFile(r.id))), await spend(r.id).catch(() => null))))).filter(Boolean);
  const each = all.map((r) => `- MnM ${String(r.version).slice(0, 7)}, ${r.mode}, ${r.size}: ${n(r.minutes)} min${r.usd === null ? "" : `, worth $${r.usd.toFixed(2)}`}, ${r.held ? "held" : "did not hold or finish"}${
    r.jobs ? `, ${r.jobs} jobs (${r.atOnce} right at once, ${r.lost} lost)` : ""}${r.gates ? `, checks of the whole failed ${r.gatesFailed} of ${r.gates} times` : ""}`);
  const sum = new Map();
  for (const r of all) for (const [who, x] of Object.entries(r.roles)) {
    const s = sum.get(who) ?? { runs: 0, turns: 0, minutes: 0, usd: 0, raised: 0, taken: 0 };
    s.runs++; for (const k of ["turns", "minutes", "usd", "raised", "taken"]) s[k] += x[k];
    sum.set(who, s);
  }
  const roles = [...sum].sort((a, b) => b[1].usd - a[1].usd || b[1].minutes - a[1].minutes).map(([who, s]) =>
    `- ${who}: in ${s.runs} runs, ${s.turns} turns, ${n(s.minutes)} min, worth $${s.usd.toFixed(2)}${s.raised ? `; raised ${s.raised} points, the Lead changed something for ${s.taken}` : ""}`);
  return `The last ${all.length} runs, newest first:\n${each.join("\n")}\n\nEach role over those runs:\n${roles.join("\n")}`;
}
