// What the research skill wrote down about a project (.mnm/memory.jsonl, see skills/mnm/scripts/memory.py), as notes of the library:
// measured findings, dead ends, open questions, sources. Only read here: the file stays the skill's own, and none of it is shared.
import path from "node:path";
import { jsonLines, readText } from "./files.mjs";
import { flat, idOf } from "./notes.mjs";

/** Its kinds in ours. What the user decided isn't here: every agent gets that in full, see userRules. */
const AS = {
  discovery: "finding", error_slice: "finding", regime: "finding", proof: "finding", falsified: "deadend", deadend: "deadend", gotcha: "gotcha", source: "source",
  hypothesis: "open", assumption: "open", disagreement: "open", question: "open",
};
const END = { deadend: "failed", open: "open" };
const list = (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : v && typeof v === "object" ? Object.keys(v) : []).map(String);

export function research(root) {
  const book = new Map();
  for (const r of jsonLines(readText(path.join(root, ".mnm", "memory.jsonl")))) {
    if (!r?.id) continue;
    if ((r.op ?? "add") === "add") book.set(r.id, { ...r, later: [] });
    else book.get(r.id)?.later.push(r);
  }
  return [...book.values()].flatMap((r) => {
    const kind = Object.hasOwn(AS, r.kind ?? "") ? AS[r.kind] : null, text = flat(r.text, 400);
    if (!kind || !text) return [];
    const last = (op) => r.later.findLast((x) => x.op === op), gone = r.later.findLast((x) => ["retire", "reopen"].includes(x.op));
    const solved = last("answer")?.text ?? last("resolve")?.outcome, check = last("check");
    const more = [r.why && `Why: ${r.why}`, r.evidence && `Shown by: ${r.evidence}`, r.url, r.reopen_if && `Look again if: ${r.reopen_if}`, list(r.tags).length && `About: ${list(r.tags).join(", ")}`,
      ...r.later.map((x) => `${String(x.timestamp_utc ?? "").slice(0, 10)} ${x.op}: ${x.text ?? x.why ?? x.evidence ?? x.outcome ?? ""}`)].filter(Boolean);
    return [{
      id: idOf("research", r.id), at: r.timestamp_utc ?? "", kind, text, why: flat(solved ? `Settled: ${solved}` : r.why || r.evidence, 300) || undefined, files: list(r.files).slice(0, 8), from: [],
      by: `the research (${flat(r.who || "somebody", 30)})`, run: "research", runs: ["research"], seen: 1, proven: !!check?.proven,
      end: kind === "open" && solved ? "works" : END[kind], disputed: gone?.op === "retire" ? `taken back: ${flat(gone.why, 160)}` : undefined, body: [r.text, ...more].join("\n"),
    }];
  });
}
