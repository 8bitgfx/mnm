// Pure Markdown renderer for a Report: Mermaid diagrams and charts, tables, plain text and folded details.
import { clip, short } from "./plan.mjs";

const UNPROVEN_VERDICTS = new Set([
  "Answered, but not everything is confirmed",
  "Done, but not everything could be checked",
]);

const CLASS_DEF = {
  ok: "classDef ok fill:#dcfce7,stroke:#16a34a,color:#14532d",
  bad: "classDef bad fill:#fee2e2,stroke:#dc2626,color:#7f1d1d",
  unsure: "classDef unsure fill:#fef3c7,stroke:#d97706,color:#78350f",
  plain: "classDef plain fill:#f3f4f6,stroke:#6b7280,color:#1f2937",
};

const VALID_ID = /^[a-z][a-z0-9]*$/;
const arr = (v) => (Array.isArray(v) ? v : []);

function fit(s, max) {
  if (s.length <= max) return s;
  const cut = short(s, Math.max(1, max - 2));
  return cut.length <= max ? cut : clip(s, max);
}

/** Escapes text from a run for Markdown prose/bullets/headings/details: single line, HTML & fences neutralized. */
function mdText(raw) {
  let s = String(raw ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";
  s = s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  s = s.replace(/`{3,}/g, (m) => "&#96;".repeat(m.length));
  s = s.replace(/^~{3,}/, (m) => `\\${m}`);
  if (/^[#\-*+]/.test(s)) s = `\\${s}`;
  else if (/^\d+[.)](?:\s|$)/.test(s)) s = s.replace(/^(\d+)([.)])/, "$1\\$2");
  return s;
}

const mdCell = (raw) => mdText(raw).replace(/\|/g, "\\|");

/** Sanitizes text for Mermaid labels: no quote, bracket, backtick, backslash, pipe or newline from input. */
function mermaidClean(raw, max) {
  const s = String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/["'`]/g, "’")
    .replace(/[\\|]/g, "/")
    .replace(/[[\](){}<>]/g, " ")
    .replace(/%%/g, "% %")
    .replace(/\s+/g, " ")
    .trim();
  return fit(s, max);
}

/** Wraps long Mermaid flowchart labels with <br/> while staying within 120 characters total. */
function mermaidWrap(raw, max = 120, width = 38) {
  const clean = mermaidClean(raw, Math.max(1, max - 12));
  if (clean.length <= width) return clean;
  const words = clean.split(" "), lines = [];
  let cur = "";
  for (const w of words) {
    if (!cur) {
      cur = w.length > width ? w.slice(0, width) : w;
    } else if (cur.length + 1 + w.length <= width) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      cur = w.length > width ? w.slice(0, width) : w;
    }
  }
  if (cur) lines.push(cur);
  const joined = lines.join("<br/>");
  return joined.length <= max ? joined : mermaidClean(raw, max);
}

function chartLabel(label, say, max = 60) {
  const cSay = mermaidClean(say, 28);
  const sep = cSay ? ": " : "";
  const budget = Math.max(1, max - sep.length - cSay.length);
  const cLabel = mermaidClean(label, budget);
  return `${cLabel}${sep}${cSay}`.slice(0, max) || "item";
}

function verdictIcon(report) {
  if (report?.ok === null || report?.final === false) return "⏳";
  if (report?.ok === false) return "❌";
  if (UNPROVEN_VERDICTS.has(report?.verdict)) return "⚠️";
  const left = arr(report?.blocks).find((b) => b?.kind === "text" && b.title === "What is left or uncertain");
  if (arr(left?.items).some((x) => /^\d+ things? could not be checked$/.test(String(x)))) return "⚠️";
  return "✅";
}

function renderFlow(block) {
  const rawNodes = arr(block.nodes).filter((n) => n && typeof n === "object");
  if (!rawNodes.length) return "";
  const idMap = new Map(), usedIds = new Set(), usedStates = new Set();
  const nodes = rawNodes.map((n, i) => {
    const rawId = typeof n.id === "string" ? n.id : "";
    let id = VALID_ID.test(rawId) && rawId !== "end" && !usedIds.has(rawId) ? rawId : `n${i}`;
    while (usedIds.has(id) || id === "end") id = `n${usedIds.size}`;
    usedIds.add(id);
    if (rawId) idMap.set(rawId, id);
    const state = Object.hasOwn(CLASS_DEF, n.state) ? n.state : "plain";
    usedStates.add(state);
    return { id, label: mermaidWrap(n.label, 120, 38) || id, state };
  });

  const lines = ["```mermaid", "flowchart TD"];
  for (const n of nodes) lines.push(`  ${n.id}["${n.label}"]`);
  for (const e of arr(block.edges)) {
    if (!e || typeof e !== "object") continue;
    const from = idMap.get(e.from), to = idMap.get(e.to);
    if (!from || !to) continue;
    const edgeLabel = e.label ? mermaidWrap(e.label, 120, 34) : "";
    lines.push(edgeLabel ? `  ${from} -->|"${edgeLabel}"| ${to}` : `  ${from} --> ${to}`);
  }
  for (const s of usedStates) lines.push(`  ${CLASS_DEF[s]}`);
  for (const n of nodes) lines.push(`  class ${n.id} ${n.state}`);
  lines.push("```");
  return lines.join("\n");
}

function niceMax(values, ofs) {
  const top = Math.max(0, ...values, ...ofs);
  if (!(top > 0) || !Number.isFinite(top)) return 1;
  const maxOf = Math.max(0, ...ofs);
  if (maxOf >= top) return maxOf;
  if (top >= 1) return Math.ceil(top);
  return Number((top * 1.1).toFixed(4)) || 1;
}

function renderBars(block) {
  const items = arr(block.items).filter((it) => it && typeof it === "object");
  if (!items.length) return "";
  const labels = items.map((it) => `"${chartLabel(it.label, it.say, 60)}"`);
  const vals = items.map((it) => (Number.isFinite(it.value) ? Math.max(0, Number(it.value)) : 0));
  const ofs = items.map((it) => (Number.isFinite(it.of) ? Math.max(0, Number(it.of)) : 0));
  const yMax = niceMax(vals, ofs);
  const unit = mermaidClean(block.unit || "value", 40) || "value";
  const lines = [
    "```mermaid",
    "xychart-beta horizontal",
    `  x-axis [${labels.join(", ")}]`,
    `  y-axis "${unit}" 0 --> ${yMax}`,
    `  bar [${vals.join(", ")}]`,
    "```",
  ];
  const note = mdText(block.note);
  if (note) lines.push("", note);
  return lines.join("\n");
}

function renderTable(block) {
  const head = arr(block.head), rows = arr(block.rows);
  if (!head.length || !rows.length) return "";
  const cols = head.length;
  const lines = [
    `| ${head.map(mdCell).join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
  ];
  for (const r of rows) {
    const cells = Array.from({ length: cols }, (_, i) => mdCell(arr(r)[i] ?? ""));
    lines.push(`| ${cells.join(" | ")} |`);
  }
  return lines.join("\n");
}

function renderText(block) {
  const parts = [];
  const text = mdText(block.text);
  if (text) parts.push(text);
  const items = arr(block.items).map(mdText).filter(Boolean);
  if (items.length) parts.push(items.map((x) => `- ${x}`).join("\n"));
  return parts.join("\n\n");
}

function renderDetails(block) {
  const items = arr(block?.items).filter((it) => it && typeof it === "object");
  const lines = ["<details>", "<summary>Technical details</summary>"];
  for (const it of items) {
    const ls = arr(it.lines).map((l) => String(l ?? ""));
    if (!ls.length) continue;
    lines.push("", `### ${mdText(it.title)}`);
    for (const l of ls) {
      const indented = /^\s{2,}/.test(l);
      const clean = mdText(l);
      if (clean) lines.push(indented ? `  - ${clean}` : `- ${clean}`);
    }
  }
  lines.push("", "</details>");
  return lines.join("\n");
}

/** Pure Markdown string for a Report. Never throws on missing or odd fields. */
export function markdown(report) {
  const r = report && typeof report === "object" ? report : {};
  const title = mdText(r.title) || "Swarm report";
  const verdict = mdText(r.verdict) || "Report";
  const out = [`# ${title}`, "", `**${verdictIcon(r)} ${verdict}**`];

  const blocks = arr(r.blocks).filter((b) => b && typeof b === "object");
  let details = null;
  for (const b of blocks) {
    if (b.kind === "details") {
      details = b;
      continue;
    }
    let body = "";
    if (b.kind === "text") body = renderText(b);
    else if (b.kind === "flow") body = renderFlow(b);
    else if (b.kind === "bars") body = renderBars(b);
    else if (b.kind === "table") body = renderTable(b);
    if (!body) continue;
    out.push("", `## ${mdText(b.title) || b.kind}`, "", body);
  }

  out.push("", renderDetails(details ?? { kind: "details", title: "Technical details", items: [] }));
  return `${out.join("\n")}\n`;
}
