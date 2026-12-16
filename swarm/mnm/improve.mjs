// What goes wrong with MnM itself and what could be better, as agents and the user noticed it: ~/.mnm/improve.jsonl.
// It only keeps the list, on this computer. Sending is up to ../improve.mjs.
import fs from "node:fs";
import path from "node:path";
import { home, MNM } from "./config.mjs";
import { jsonLines, readText } from "./files.mjs";
import { check, clean, known } from "./privacy.mjs";
import { stems } from "./words.mjs";

const file = () => path.join(home(), "improve.jsonl");
/** How many are kept that were not sent, and how large the file gets before it is written anew. */
const KEEP = 60, MAX_BYTES = 256 * 1024;

/** Each line adds to what is known about one item: { id, ...changes }. */
export function all() {
  const items = new Map();
  for (const { again, ...l } of jsonLines(readText(file()))) {
    const old = items.get(l.id);
    items.set(l.id, { ...old, ...l, seen: (l.seen ?? old?.seen ?? 1) + (again ? 1 : 0) });
  }
  return [...items.values()];
}
const add = (line) => { fs.mkdirSync(home(), { recursive: true }); fs.appendFileSync(file(), JSON.stringify(line) + "\n"); };
export const set = (id, change) => add({ id, ...change });
export function find(id) {
  const hits = all().filter((i) => id && i.id.startsWith(id));
  if (hits.length !== 1) throw new Error(`${hits.length ? "More than one report starts" : "No report starts"} with "${id ?? ""}". See: ${MNM} improve list`);
  return hits[0];
}

/** Over the limit, the oldest that only an agent noted go first. What was sent or turned down stays known, so it never comes back. */
function tidy() {
  const items = all(), settled = (i) => ["sent", "known", "dropped"].includes(i.state), open = items.filter((i) => !settled(i));
  const oldest = open.filter((i) => i.state === "new").sort((a, b) => (a.by === "user") - (b.by === "user") || a.at.localeCompare(b.at));
  const gone = new Set(oldest.slice(0, Math.max(0, open.length - KEEP)).map((i) => i.id));
  if (!gone.size && Buffer.byteLength(readText(file())) < MAX_BYTES) return;
  const keep = [...items.filter(settled).slice(-300), ...items.filter((i) => !settled(i) && !gone.has(i.id))], tmp = `${file()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, keep.map((i) => JSON.stringify(i) + "\n").join(""));
  fs.renameSync(tmp, file());
}

/** Do two texts say the same thing? By their words, so a little other wording doesn't matter. */
export function alike(a, b) {
  const [x, y] = [a, b].map((t) => new Set(stems(t).filter((w) => w.length > 3)));
  const both = [...x].filter((w) => y.has(w)).length;
  return both >= 3 ? both / (x.size + y.size - both) >= 0.5 : x.size > 0 && both === x.size && both === y.size;
}

/**
 * n: { kind: "problem" | "wish", text, did?, expected?, by: "agent" | "user", project? }. Keys and names are gone before it is
 * written down. The same thing again becomes one item that was seen more often. `odd`: what would keep it from being sent.
 */
export async function note(n) {
  const k = await known(n.project ?? null, { all: false }), cut = new Set();
  const safe = (t) => { const c = clean(t, k); c.cut.forEach((x) => cut.add(x)); return c.text; };
  const said = { text: safe(n.text), did: safe(n.did), expected: safe(n.expected) };
  if (!said.text) throw new Error("Say what happened, or what would be better");
  const { stop, unsure } = await check(Object.values(said).filter(Boolean).join(". "), { ...k, places: [] }, { cut: [...cut] }), odd = [...stop, ...unsure];
  const twin = all().find((i) => i.kind !== "rethink" && alike(i.text, said.text));
  if (twin) {
    // Said better this time? Only while nobody has looked at it.
    const better = twin.state === "new" && !twin.fix && (twin.odd > odd.length || (n.by === "user" && twin.by !== "user"));
    // Removed before, and now the user says it once more: then it counts.
    const back = twin.state === "dropped" && n.by === "user";
    add({ id: twin.id, again: 1, ...(back && { state: "new" }), ...(better && { ...said, cut: [...cut], odd: odd.length, by: n.by, project: n.project ?? null }) });
    return { id: twin.id, again: true, odd };
  }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5).padEnd(3, "0");
  add({
    id, kind: n.kind === "wish" ? "wish" : "problem", ...said, cut: [...cut], odd: odd.length, by: n.by === "user" ? "user" : "agent",
    project: n.project ?? null, at: new Date().toISOString(), state: "new", seen: 1,
  });
  tidy();
  return { id, again: false, odd };
}

/** What whoever wrote it down gets to read. */
export const noted = ({ id, again, odd }) => `NOTED ${id}${again ? " (it was on the list already)" : ""}. It stays on this computer unless the user lets MnM send it.${
  odd.length ? `\nIt would not be sent by itself: ${odd.join("; ")}. Say it once more in plain words about MnM only, and that version is kept.` : ""}`;

/** Reads `"<what>" --did "<...>" --expected "<...>" --wish --user`. */
export function parse(args) {
  const rest = [...args], out = { kind: "problem", by: "agent" };
  for (const name of ["did", "expected"]) {
    const i = rest.indexOf(`--${name}`);
    if (i >= 0) out[name] = rest.splice(i, 2)[1] ?? "";
  }
  if (rest.includes("--wish")) out.kind = "wish";
  if (rest.includes("--user")) out.by = "user";
  return { ...out, text: rest.filter((a) => !["--wish", "--user"].includes(a)).join(" ") };
}
