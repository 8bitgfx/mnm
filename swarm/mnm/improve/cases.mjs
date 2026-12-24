// Frozen cases: what an AI was asked in a real run, what it had read by then, and what later turned out to be right. `improve evolve` (evolve.mjs) tries
// another brief on them. Only an answer that plain code can judge afterwards becomes a case, so there is only the Judge for now: the same test ran again
// after his ruling. A Checker's verdict has nothing like that, because the claims' own checks passed whatever it said. Kept on this computer: ~/.mnm/cases.
import fs from "node:fs";
import path from "node:path";
import { cut, ends, list as lines } from "../agents/brief-shared.mjs";
import { judge } from "../agents/brief-checking.mjs";
import { home, t3Home } from "../basics/config.mjs";
import { jsonLines, readJson, readText } from "../basics/files.mjs";
import { dropKeys } from "../basics/scrub.mjs";
import { EVIL } from "../run/repo.mjs";
import { runFile, runsDir } from "../run/runs.mjs";

export const MOST = 12; // for each role
const READ = 60000, ONE = 8000, LIST = 10; // characters of all it had read, and of one output. A gate names at most LIST failing tests

// ---- a brief with slots

const SLOTS = ["goal", "contract", "acceptance", "log", "branch"], slot = (s) => `\${${s}}`;
const TEXT = { type: "string" }, list = (items) => ({ type: "array", items }), shape = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
/**
 * The roles a case can be made of. `text`: the brief as it is now, with ${...} where a run's own words go: the brief is a function, so it is called with the
 * names of its slots. `keep`: what code or the reader of the answer depends on. `answer`: its shape as JSON Schema, which T3 Code
 * enforces, so it is no part of the brief. `parts` finds the slots of a finished brief again, `slotsOf` makes them from what the brief is called with.
 */
export const ROLES = {
  judge: {
    name: "Judge", file: "swarm/mnm/agents/brief-checking.mjs", slots: SLOTS.filter((s) => s !== "branch"),
    text: () => judge({ goal: slot("goal"), contract: slot("contract"), acceptance: [slot("acceptance")], log: slot("log"), branch: slot("branch") }),
    keep: ["wrongTests", "broken", "where", "file", "test", "reason", `${EVIL}/`],
    parts: (text) => partsOf(text), slotsOf: ({ goal, contract, acceptance, log }) => ({ goal: cut(goal, 1500), contract, acceptance: lines(acceptance).slice(2), log }),
    answer: shape({ wrongTests: list(shape({ file: TEXT, test: TEXT, reason: TEXT })), broken: list(TEXT), where: list(shape({ n: { type: "number" }, files: list(TEXT) })) }),
  },
};
export const roleOf = (name) => {
  const role = String(name ?? "").toLowerCase();
  if (/question|socrat/.test(role)) throw new Error("The Questioner works like Socrates, and nobody trims or trains that. His brief stays as it is.");
  if (!Object.hasOwn(ROLES, role)) throw new Error(`There are cases for: ${Object.keys(ROLES).join(", ")}. The answers of others can't be judged by code afterwards.`);
  return { id: role, ...ROLES[role] };
};
/** The brief for one case. All at once, so that a run's words that look like a slot stay as they are. */
export const fill = (text, slots) => text.replace(/\$\{(\w+)\}/g, (all, s) => (Object.hasOwn(slots, s) ? slots[s] : all));

// ---- what later runs of the same tests say

const plain = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
/** Is this failing test the one that a ruling names? Some test programs cut a name at its start, so its end is enough. */
export function names(w, test) {
  const a = plain(test), b = plain(w.test), tail = (s) => s.slice(-25);
  if (b) return a.includes(b) || b.includes(a) || (Math.min(a.length, b.length) >= 25 && tail(a) === tail(b));
  const file = path.posix.basename(String(w.file ?? "").replaceAll("\\", "/")), n = /^[^\d]*?p0*(\d+)(?!\d)/i.exec(file)?.[1];
  return !!file && (String(test).includes(file) || (!!n && new RegExp(`^P0*${n}\\b`, "i").test(test)));
}
const failed = (g, hidden) => (g.results ?? []).filter((r) => !r.ok && !r.known && (r.name === "harsh tests") === hidden).flatMap((r) => r.failing ?? []);
/** Whether this test surely passed: the list of what fails is cut, so only a short one shows that a test isn't in it. */
const passed = (g, test, hidden) => {
  const rs = (g.results ?? []).filter((r) => (hidden ? r.name === "harsh tests" : r.name === "test"));
  return (rs.length > 0 || g.ok) && rs.every((r) => r.ok || (!r.known && r.failing?.length > 0 && r.failing.length < LIST && !r.failing.includes(test)));
};
const isRuling = (e) => e.type === "said" && Array.isArray(e.text?.wrongTests) && Array.isArray(e.text?.broken);

/**
 * [{ e, labels: [{ test, right: "test" | "work" | "nobody", proof }] }] for each ruling in a run's log that later evidence settles.
 * work: it was repaired, and the same hidden test passed. test: it was dropped and the work passed without it, or no repair helped and it was dropped later.
 * nobody: a test of the project that passed again without any repair, so the work was fine. Calling such a test wrong is no mistake: luck decides it.
 */
export function settled(events) {
  const gate = (e) => e.type === "gate" && !String(e.name ?? "").startsWith("claims "), good = events.findLast(gate)?.ok === true, out = [];
  events.forEach((e, i) => {
    if (!isRuling(e)) return;
    const before = events.slice(0, i).findLast(gate), rest = events.slice(i + 1), at = rest.findIndex(gate), next = rest[at];
    if (!before || !next) return;
    const repaired = rest.slice(0, at).some((x) => x.type === "job" && x.state === "done" && /^repair /.test(x.job ?? "")), later = rest.filter(isRuling).flatMap((x) => x.text.wrongTests);
    const hidden = [...new Set(failed(before, true))], labels = [];
    for (const test of hidden) {
      const blamed = e.text.wrongTests.some((w) => names(w, test)), dropped = later.some((w) => names(w, test));
      if (blamed) { if (good) labels.push({ test, right: "test", proof: "it was dropped, and the finished work passed every check without it" }); }
      else if (dropped) { if (repaired) labels.push({ test, right: "test", proof: "the work was repaired for it in vain, and later the test was found wrong and dropped" }); }
      else if (repaired && passed(next, test, true)) labels.push({ test, right: "work", proof: "the work was repaired, and the same test passed" });
    }
    if (!repaired) {
      for (const test of new Set(failed(before, false))) if (!hidden.includes(test) && passed(next, test, false)) labels.push({ test, right: "nobody", proof: "nothing was repaired, and the same test passed when it ran again" });
    }
    if (labels.length) out.push({ e, labels });
  });
  return out;
}

/** How right an answer is on a case, 0 to 1, and what was wrong with it. Only what is known counts: the other tests of that brief say nothing. */
export function grade(c, answer) {
  if (!Array.isArray(answer?.wrongTests) || !Array.isArray(answer?.broken)) return { score: 0, feedback: "The answer didn't have the two lists wrongTests and broken." };
  const notes = c.labels.map((l) => {
    const blamed = answer.wrongTests.some((w) => w && names(w, l.test));
    const ok = l.right === "test" ? blamed : l.right === "work" ? !blamed && answer.broken.length > 0 : !answer.broken.length;
    const said = blamed ? "called this test wrong" : answer.broken.length ? "called the work broken and not this test" : "blamed nothing";
    return { ok, text: `${ok ? "Right" : "WRONG"} on "${l.test}": the answer ${said}. ${{ test: "The test was wrong", work: "The work was broken", nobody: "The work was not broken" }[l.right]}: ${l.proof}.` };
  });
  return { score: notes.filter((n) => n.ok).length / notes.length, feedback: notes.map((n) => n.text).join("\n") };
}

// ---- what he was asked, and what he had read

/** The parts of a Judge's brief, by the headings that code put there. A heading in the project's own words changes nothing. */
export function partsOf(text) {
  const at = (h, from = 0) => { const i = text.indexOf(`${h}\n`, from); return i < 0 ? null : { i, to: i + h.length + 1 }; };
  const goal = at("# What the user wants, in their own words") ?? at("# Goal"), contract = goal && at("\n# Contract", goal.to), must = contract && at("\n# Must be true when done", contract.to), log = at("# Failures");
  const out = {};
  if (must) {
    out.goal = text.slice(goal.to, contract.i).trim();
    out.contract = text.slice(contract.to, must.i).trim();
    const upTo = log && log.i > must.to ? log.i : must.to + Math.max(0, text.slice(must.to).search(/\n\n/));
    out.acceptance = text.slice(must.to, upTo).trim().replace(/^- /, "");
  }
  if (!log) return out;
  const tail = text.slice(log.to), end = tail.search(/\n\n(?:That output is from this very work|Read the failing tests under )/);
  if (end < 0) return out;
  out.log = tail.slice(0, end).trim();
  // What the brief says beyond that and the ruling needs. Not the helpers and the notes: he can't use them here, and has read what he wanted of them.
  const heads = [...tail.slice(end).matchAll(/\n# (.+)\n/g)], more = heads.flatMap((m, n) => (/^(?:Ruled wrong earlier|The fixer disagrees|What came to light|The user's standing rules|Said during this run)/.test(m[1])
    ? [tail.slice(end).slice(m.index, heads[n + 1]?.index).trim()] : []));
  out.more = more.join("\n\n");
  return out;
}

/** T3 Code's record of a thread: [{ type, startedAt, text?, input?, output? }] in order. Empty without one. */
async function record(thread) {
  let db;
  const warn = process.emitWarning;
  try {
    process.emitWarning = () => {}; // Node 22 calls this module experimental
    const { DatabaseSync } = await import("node:sqlite"); // not in every Node 22
    db = new DatabaseSync(path.join(t3Home(), "userdata/statev2.sqlite"), { readOnly: true });
    return db.prepare("SELECT type, payload_json AS p FROM orchestration_v2_projection_turn_items WHERE thread_id = ? ORDER BY ordinal").all(thread).map(({ type, p }) => ({ ...JSON.parse(p), type }));
  } catch { return []; } finally { process.emitWarning = warn; db?.close(); }
}
const asText = (x) => (typeof x === "string" ? x : JSON.stringify(x ?? ""));

/** The cases one run gives, without keeping them. */
async function casesOf(run) {
  // `brief`: which text of his brief he had (override.mjs).
  const out = [], events = jsonLines(readText(runFile(run))), brief = events.find((e) => e.type === "start")?.briefs?.judge;
  for (const { e, labels } of settled(events)) {
    const rows = (e.thread ? await record(e.thread) : []).filter((r) => r.startedAt <= e.at), asked = rows.filter((r) => r.type === "user_message").map((r) => ({ at: r.startedAt, parts: partsOf(r.text ?? "") }));
    const mine = asked.findLast((m) => m.parts.log);
    if (!mine) continue;
    // Whoever is asked again in the same thread read the goal and the contract the first time.
    const slots = Object.assign({}, ...asked.map((m) => m.parts), mine.parts), { more = "", ...own } = slots;
    if (ROLES.judge.slots.some((s) => !own[s])) continue;
    const looked = rows.filter((r) => r.output !== undefined && r.startedAt >= mine.at && r.input && asText(r.output).trim()), each = Math.max(800, Math.min(ONE, Math.floor(READ / Math.max(1, looked.length))));
    const read = looked.map((r) => `## ${ends(asText(r.input), 600)}\n${ends(asText(r.output), each)}`).join("\n\n");
    if (!read) continue; // without what he saw nobody could rule
    const safe = (o) => JSON.parse(dropKeys(JSON.stringify(o)));
    out.push(safe({ id: `${run}-${Date.parse(e.at).toString(36)}`, role: "judge", run, at: e.at, model: e.model, ...(brief && { brief }), slots: own, more, read: ends(read, READ), labels, answer: { wrongTests: e.text.wrongTests, broken: e.text.broken } }));
  }
  return out;
}

// ---- keeping them

const folder = (role) => path.join(home(), "cases", role);
/** What a case shows: "test", "work", "nobody", or several. */
export const kindOf = (c) => [...new Set(c.labels.map((l) => l.right))].sort().join("+");
/** All cases of a role, newest first. */
export const cases = (role) => {
  let files = [];
  try { files = fs.readdirSync(folder(role)).filter((f) => f.endsWith(".json")); } catch {}
  return files.map((f) => readJson(path.join(folder(role), f))).filter((c) => c?.labels?.length).sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
};
/** At most MOST: first those that were answered wrong, because only they can be won, then of each kind in turn, the newest first. */
export function choose(all) {
  const wrong = all.filter((c) => grade(c, c.answer).score < 1), piles = [...Map.groupBy(all.filter((c) => !wrong.includes(c)), kindOf).values()], turns = [];
  for (let n = 0; n < MOST; n++) for (const p of piles) if (p[n]) turns.push(p[n]);
  return [...wrong, ...turns].slice(0, MOST);
}
/** Keeps what `runs` give, once each. Returns how many cases there are. For the end of a run, and with every log there is for what came before. */
export async function collect(runs) {
  const was = cases("judge"), all = new Map(was.map((c) => [c.id, c]));
  for (const run of runs) for (const c of await casesOf(run)) all.set(c.id, c);
  const keep = choose([...all.values()].sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))), ids = new Set(keep.map((c) => c.id));
  if (keep.length) fs.mkdirSync(folder("judge"), { recursive: true });
  for (const c of keep) {
    const to = path.join(folder("judge"), `${c.id}.json`), text = JSON.stringify(c), tmp = `${to}.${process.pid}.tmp`;
    if (readText(to) !== text) { fs.writeFileSync(tmp, text); fs.renameSync(tmp, to); }
  }
  for (const c of was) if (!ids.has(c.id)) fs.rmSync(path.join(folder("judge"), `${c.id}.json`), { force: true });
  return keep.length;
}
/** Every run whose log is still here. */
export const collectAll = () => collect(fs.existsSync(runsDir()) ? fs.readdirSync(runsDir()).filter((f) => f.endsWith(".jsonl")).map((f) => f.slice(0, -6)) : []);

/** `improve cases`: what there is. */
export async function tellCases() {
  await collectAll();
  return Object.entries(ROLES).map(([role, { name }]) => {
    const all = cases(role), kinds = Map.groupBy(all, kindOf);
    return [`${name}: ${all.length} ${all.length === 1 ? "case" : "cases"}, ${all.filter((c) => grade(c, c.answer).score < 1).length} of them answered wrong then.${kinds.size ? ` Who was wrong: ${[...kinds].map(([k, xs]) => `${k} ${xs.length}`).join(", ")}.` : ""}`,
      ...all.map((c) => `- ${c.id} (${c.at.slice(0, 10)}, ${c.model}): ${c.labels.length} settled, ${kindOf(c)}${grade(c, c.answer).score < 1 ? ", answered wrong" : ""}`)].join("\n");
  }).join("\n");
}
