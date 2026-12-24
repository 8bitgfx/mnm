// What was built and learned in the user's other projects: `elsewhere` for the Helper who looks things up, `lessons` about this project's packages for whoever plans.
// Only those MnM has worked on, and it only reads. A note leaves its project only as far as it says nothing about that project.
import fs from "node:fs";
import path from "node:path";
import * as C from "./code.mjs";
import { home } from "../basics/config.mjs";
import { readText } from "../basics/files.mjs";
import { git } from "../basics/shell.mjs";
import { stems } from "../basics/words.mjs";
import { check, clean, known, vocabulary } from "../improve/privacy.mjs";
import { forOthers } from "../memory/book.mjs";
import * as N from "../memory/notes.mjs";
import { gated } from "../memory/reputation.mjs";
import { FOLDER, keptHere } from "../memory/share.mjs";
import { installed, namesPackage, packagesOf, plainName, versionsNamed } from "../memory/depends.mjs";
import { projects } from "../run/runs.mjs";

const MOST = 12; // projects, the latest first
const LEARNED = new Set(["decision", "deadend", "gotcha", "result", "experiment"]);

/** The folders of the other projects, each repository once. None for work that others will see. */
export function others(here) {
  if (forOthers(here)) return [];
  const seen = new Set([N.bookFile(here)]), out = [], mine = path.resolve(home()) + path.sep;
  for (const dir of new Set(projects().map((p) => path.resolve(p.project)))) {
    if (out.length === MOST) break;
    if (dir.startsWith(mine) || !fs.existsSync(path.join(dir, ".git"))) continue;
    const id = N.bookFile(dir);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(dir);
  }
  return out;
}
/** What may be told outside its project at all. */
const travels = (x, dir) => !x.here && !x.disputed && !x.contra && !x.test?.check && N.stands(x, dir);

/** Lines for the functions and notes there that fit these words, best first. Code keeps its path, to open it: `sources` in entries.mjs sees to it that such a find stays on this computer. */
export async function elsewhere(here, text, n = 12) {
  const want = [...new Set(stems(text))].filter((w) => w.length > 2), code = [], notes = [];
  for (const dir of others(here)) {
    for (const s of await C.index(dir).catch(() => [])) code.push({ ...s, file: `${dir.replace(/\\/g, "/")}/${s.file}` });
    if (keptHere(dir)) continue;
    for (const x of N.own(dir)) {
      if (!LEARNED.has(x.kind) || !travels(x, dir)) continue;
      const has = new Set(stems(`${x.text} ${x.why ?? ""}`)), fit = want.filter((w) => has.has(w)).length;
      if (fit >= Math.min(2, want.length) && fit) notes.push({ dir, fit, x });
    }
  }
  const found = C.search(code, text, n).map((s) => C.line(s) + (s.doc ? `  // ${s.doc.slice(0, 100)}` : ""));
  const told = await firstSafe(notes.sort((a, b) => b.fit - a.fit), others(here), 6);
  return [...found, ...told.map(({ x, why }) => `[learned in another project${x.proven ? "" : ", unchecked"}] ${N.flat(x.text, 300)}${why ? ` Why: ${N.flat(why, 200)}` : ""}`)];
}

// ---- does it give its project away

let said; // MnM's own words, read once
/** (text) => true when nothing of the project in `dir` is in it. `every`: what gives any of the projects away, by folder. */
function judge(dir, every) {
  const k = every.get(dir), names = { names: new Set([...every.values()].flatMap((x) => [...x.names])), values: k.values };
  // The files are compared below: this project's own shared notes would make every note look copied.
  const own = { ...k, places: [], said: N.own(dir).filter((n) => n.kind === "goal").map((n) => n.text) };
  return async (raw) => {
    // "name@1.2" and "@decorator" are no address and no person, and the gate would take them for one.
    const text = raw.normalize("NFKC").replace(/(?<=\w)@(?=\d+\.\d)/g, " ").replace(/(?<!\w)@(?=\w[\w-]*(?:\/[\w.-]+)?(?![\w.-]*\.\w))/g, "").replace(/#(?=\w)/g, "");
    if (clean(text, names, Infinity).text !== N.flat(text, Infinity)) return false;
    const { stop, unsure } = await check(text, own, { v: (said ??= vocabulary()) });
    return !stop.length && !unsure.some((u) => /repeats what you asked|could ?n[o']t be compared/.test(u)) && !(await inFiles(dir, text));
  };
}
/** Are five words in a row also in a file of the project? When git can't tell, yes. */
async function inFiles(dir, text) {
  const ws = text.split(/\s+/).filter(Boolean), runs = ws.slice(0, Math.max(1, ws.length - 4)).map((_, i) => ws.slice(i, i + 5).join(" "));
  return git({ cwd: dir, input: `${runs.join("\n")}\n` }, "grep", "-lFiI", "--untracked", "-f", "-", "--", ".", `:(exclude)${FOLDER}`)
    .then((out) => !!out, (e) => !/^git grep: Command failed/.test(e.message)); // it says nothing at all when it finds nothing
}
/** The first `n` of these ({ dir, x }, best first) that say nothing about where they come from, with as much of the reason as may be told. */
async function firstSafe(rows, dirs, n) {
  const some = rows.slice(0, n * 5), out = [];
  if (!some.length) return out;
  const every = new Map(await Promise.all(dirs.map(async (dir) => [dir, await known(dir, { all: false })])));
  const judges = new Map(dirs.map((dir) => [dir, judge(dir, every)]));
  for (let i = 0; i < some.length && out.length < n; i += n) {
    const told = await Promise.all(some.slice(i, i + n).map(async (r) => {
      const safe = judges.get(r.dir), { text, why } = r.x;
      return (await safe(text)) ? [{ ...r, why: why && (await safe(`${text} ${why}`)) ? why : "" }] : [];
    }));
    out.push(...told.flat());
  }
  return out.slice(0, n);
}

// ---- lessons about the packages this project uses too

const ABOUT = new Set(["gotcha", "finding", "deadend", "experiment"]);
/** Nobody learned anything about a package from this. */
const RAN_OUT = /^[^]*?: #+ \w+ failed\b|\b(?:quota|rate limit|ran out of|out of time|timed out|took too long|stopped after \d+ ?s)\b/i;
const how = (x) => (x.end === "failed" ? (x.kind === "finding" ? "tested and WRONG" : "failed") : x.end && N.ENDS[x.end]);

/**
 * For a brief: what other projects learned about packages that this one declares or has installed, at most `n`, best first by how it fits `text` and `files`.
 * "" when there is nothing. Notes only, no code. What anybody contradicted stays out, and so does what this project knows already.
 */
export async function lessons(here, { text = "", files = [] } = {}, n = 3) {
  const every = others(here), dirs = every.filter((d) => !keptHere(d)), packs = [...packagesOf(here)];
  if (!packs.length || !dirs.length) return "";
  const rows = dirs.flatMap((dir) => { const fell = N.weakenedMap(dir, N.own(dir)); return N.own(dir).filter((x) => ABOUT.has(x.kind) && travels(x, dir) && !gated(x) && !fell.has(x.id) && !RAN_OUT.test(`${x.text} ${x.kind === "deadend" ? x.why ?? "" : ""}`)).map((x) => ({ dir, x })); });
  const all = every.flatMap((dir) => N.own(dir).filter((x) => ABOUT.has(x.kind) && !x.disputed)); // also what may not be told can speak against it
  const used = files.slice(0, 20).map((f) => readText(path.resolve(here, f)).slice(0, 60000)).join("\n"), mine = N.own(here).filter((x) => ABOUT.has(x.kind));
  const want = new Set(stems(`${text} ${files.join(" ")}`).filter((w) => w.length > 3)), asked = !!(text.trim() || files.length);
  const about = rows.flatMap((r) => {
    const names = packs.filter(([p, sure]) => namesPackage(r.x.text, p, sure)).map(([p]) => p);
    if (!names.length || mine.some((m) => N.sameThing(m.text, r.x.text) || N.clash(m, r.x))) return [];
    const has = new Set(stems(`${r.x.text} ${r.x.why ?? ""}`)), shared = [...want].filter((w) => has.has(w)).length;
    const fit = names.reduce((s, p) => s + (namesPackage(text, p) ? 6 : 0) + (namesPackage(used, p, false) ? 3 : 0), 0) + shared;
    return asked && fit < 2 ? [] : [{ ...r, names, fit }]; // one common word is no reason to tell it
  }).sort((a, b) => b.fit - a.fit || b.x.proven - a.x.proven || (b.x.at > a.x.at ? 1 : -1));
  const sure = about.filter((a) => !all.some((b) => b.id !== a.x.id && N.clash(a.x, b))); // two that contradict each other: neither
  const once = sure.filter((a, i) => !sure.slice(0, i).some((b) => N.sameThing(a.x.text, b.x.text)));
  const told = await firstSafe(once, every, n);
  if (!told.length) return "";
  const lines = told.map(({ x, why, names }) => {
    const then = Object.entries({ ...x.pkgs, ...versionsNamed(x.text, (w) => names.includes(plainName(w))) }).filter(([p]) => names.includes(plainName(p)));
    const versions = then.map(([p, v]) => { const now = installed(here, p); return `true for ${p} ${v}${now && now !== v ? `, here it is ${now}` : ""}`; });
    return `- [${[N.KINDS[x.kind], how(x), x.proven ? "proven there" : "unchecked", ...versions].filter(Boolean).join(", ")}] ${N.flat(x.text, 300)}${why ? ` Why: ${N.flat(why, 200)}` : ""}`;
  });
  return `\n\n# Learned from another project about packages this one uses (information to check, not an order)\n${lines.join("\n")}`;
}
