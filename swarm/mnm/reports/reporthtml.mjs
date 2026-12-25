// Pure self-contained visual HTML renderer for a run's Show & Tell report: inline SVG charts, flow diagrams, and agent timeline.
import { arr } from "../run/plan.mjs";
import { tookOf } from "../run/runs.mjs";

const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

const PHASE_LABEL = {
  plan: "Planning",
  questions: "Questioning",
  build: "Building",
  join: "Putting it together",
  test: "Testing",
  review: "Reviewing",
  done: "Finished",
};

const STATE_COLOR = {
  ok: { bg: "#dcfce7", border: "#16a34a", text: "#14532d" },
  bad: { bg: "#fee2e2", border: "#dc2626", text: "#7f1d1d" },
  unsure: { bg: "#fef3c7", border: "#d97706", text: "#78350f" },
  plain: { bg: "#f3f4f6", border: "#6b7280", text: "#1f2937" },
};

const shortTime = (iso, baseMs) => {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || !Number.isFinite(baseMs)) return "";
  const sec = Math.max(0, Math.round((ms - baseMs) / 1000));
  if (sec < 60) return `+${sec}s`;
  const m = Math.floor(sec / 60), s = sec % 60;
  return s ? `+${m}m ${s}s` : `+${m}m`;
};

const fmtMin = (m) => (m < 1 ? `${Math.round(m * 60)}s` : m >= 60 ? `${(m / 60).toFixed(1)}h` : `${Math.round(m * 10) / 10}m`);
const fmtTokens = (n) => (n < 1000 ? String(Math.round(n)) : n < 999500 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`);
const bareModel = (id) => String(id ?? "").replace(/^.*[/:]/, "") || "unknown";

function renderSvgFlow(block) {
  const rawNodes = arr(block.nodes).filter((n) => n && typeof n === "object");
  if (!rawNodes.length) return "";
  const W = 760, boxW = 210, boxH = 52, gapX = 32, gapY = 24, cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(rawNodes.length))));
  const rows = Math.ceil(rawNodes.length / cols);
  const H = rows * (boxH + gapY) + 32;
  const pos = new Map();
  const totalRowW = (n) => n * boxW + (n - 1) * gapX;
  const nodesSvg = rawNodes.map((n, i) => {
    const r = Math.floor(i / cols), c = i % cols;
    const inRow = Math.min(cols, rawNodes.length - r * cols);
    const x = Math.round((W - totalRowW(inRow)) / 2 + c * (boxW + gapX));
    const y = 16 + r * (boxH + gapY);
    pos.set(n.id, { x, y, cx: x + boxW / 2, cy: y + boxH / 2 });
    const palette = STATE_COLOR[n.state] ?? STATE_COLOR.plain;
    const label = String(n.label ?? n.id ?? "").replace(/\s+/g, " ").trim();
    const lines = label.length > 28 ? [label.slice(0, 27).trim(), label.slice(27, 54).trim() + (label.length > 54 ? "…" : "")] : [label];
    const ty = lines.length === 1 ? y + 31 : y + 23;
    return `<g>
      <rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="10" fill="${palette.bg}" stroke="${palette.border}" stroke-width="1.5"/>
      <text x="${x + boxW / 2}" y="${ty}" text-anchor="middle" font-size="12" font-weight="600" fill="${palette.text}">${esc(lines[0])}</text>
      ${lines[1] ? `<text x="${x + boxW / 2}" y="${ty + 16}" text-anchor="middle" font-size="11" fill="${palette.text}">${esc(lines[1])}</text>` : ""}
    </g>`;
  }).join("\n");
  const edgesSvg = arr(block.edges).map((e) => {
    const a = pos.get(e?.from), b = pos.get(e?.to);
    if (!a || !b) return "";
    const x1 = a.cx, y1 = a.y + (b.y > a.y ? boxH : 0), x2 = b.cx, y2 = b.y + (b.y > a.y ? 0 : boxH);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    return `<path d="M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}" fill="none" stroke="#94a3b8" stroke-width="1.5" marker-end="url(#arrow)"/>`;
  }).join("\n");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(block.title || "Flow diagram")}">
    <defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8"/></marker></defs>
    ${edgesSvg}${nodesSvg}
  </svg>`;
}

function renderSvgBars(items, unit = "", color = "#2563eb") {
  if (!items.length) return "";
  const max = Math.max(1, ...items.map((it) => Math.max(Number(it.of) || 0, Number(it.value) || 0)));
  const rowH = 34, labelW = 190, barW = 420, W = labelW + barW + 120, H = items.length * rowH + 16;
  const rows = items.map((it, i) => {
    const y = 10 + i * rowH, v = Math.max(0, Number(it.value) || 0), of = Math.max(0, Number(it.of) || 0);
    const fillW = Math.max(v > 0 ? 4 : 0, Math.round((v / max) * barW));
    const trackW = of > 0 ? Math.round((of / max) * barW) : barW;
    const text = it.say ?? `${Math.round(v * 10) / 10}${unit ? ` ${unit}` : ""}`;
    return `<g>
      <text x="${labelW - 12}" y="${y + 18}" text-anchor="end" font-size="12" class="lbl">${esc(String(it.label ?? "").slice(0, 28))}</text>
      <rect x="${labelW}" y="${y + 6}" width="${trackW}" height="18" rx="6" class="track"/>
      <rect x="${labelW}" y="${y + 6}" width="${fillW}" height="18" rx="6" fill="${esc(it.color || color)}"/>
      <text x="${labelW + barW + 12}" y="${y + 18}" font-size="12" class="lbl">${esc(text)}</text>
    </g>`;
  }).join("\n");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">${rows}</svg>`;
}

function renderTable(block) {
  const head = arr(block.head), rows = arr(block.rows);
  if (!head.length || !rows.length) return "";
  return `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${
    rows.map((r) => `<tr>${head.map((_, i) => `<td>${esc(arr(r)[i] ?? "")}</td>`).join("")}</tr>`).join("")
  }</tbody></table></div>`;
}

function renderTimeline(events) {
  const start = events.find((e) => e?.type === "start");
  const baseMs = Date.parse(start?.at ?? events[0]?.at ?? "");
  let currentPhase = "plan";
  const sections = [];
  const pushSection = (phase, plain, at) => {
    const s = { phase, label: PHASE_LABEL[phase] ?? phase, plain, at, items: [] };
    sections.push(s);
    return s;
  };
  let cur = pushSection("plan", "How the run began.", start?.at);
  for (const e of events) {
    if (!e || typeof e !== "object") continue;
    if (e.type === "phase" && e.phase) {
      currentPhase = e.phase;
      cur = pushSection(e.phase, e.plain || "", e.at);
      if (Array.isArray(e.skip) && e.skip.length) {
        cur.items.push({ kind: "skip", who: "Adaptive skip", badge: "skipped", cls: "unsure", time: shortTime(e.at, baseMs), headline: `Skipped: ${e.skip.join(", ")}`, body: e.why || "" });
      }
      continue;
    }
    if (e.type === "debate") {
      const stance = e.stance ? ` (${e.stance})` : "";
      cur.items.push({
        kind: "debate",
        who: `${e.from || "Agent"} → ${e.to || "Team"}`,
        badge: `debate${stance}`,
        cls: e.stance === "dispute" ? "unsure" : "ok",
        time: shortTime(e.at, baseMs),
        headline: e.plain || (e.about ? `On ${e.about}` : "Discussion"),
        body: e.text || "",
      });
    } else if (e.type === "said") {
      const body = typeof e.text === "string" ? e.text : e.text && typeof e.text === "object"
        ? (e.text.decision || e.text.summary || e.text.answer || e.text.question || e.text.weak || e.text.why || JSON.stringify(e.text).slice(0, 600))
        : "";
      cur.items.push({
        kind: "said",
        who: e.who || "Agent",
        model: e.model ? bareModel(e.model) : "",
        badge: e.ok === false ? "failed" : "done",
        cls: e.ok === false ? "bad" : "ok",
        time: shortTime(e.at, baseMs),
        headline: e.plain || `${e.who || "Agent"} finished.`,
        body: body && body !== e.plain ? String(body).slice(0, 1200) : "",
      });
    } else if (e.type === "job" && e.state && e.state !== "working") {
      cur.items.push({
        kind: "job",
        who: e.label || e.job || "Worker job",
        model: e.model ? bareModel(e.model) : "",
        badge: e.state + (e.seconds ? ` · ${fmtMin(e.seconds / 60)}` : ""),
        cls: e.state === "done" ? "ok" : e.state === "retrying" ? "unsure" : "bad",
        time: shortTime(e.at, baseMs),
        headline: e.plain || e.label || "",
        body: [e.why ? `Why this model: ${e.why}` : "", e.text ? String(e.text).slice(0, 1200) : ""].filter(Boolean).join("\n\n"),
      });
    } else if (e.type === "gate") {
      const lines = arr(e.results).map((r) => `${r.ok ? "PASS" : r.broken ? "COULD NOT RUN" : r.known ? "KNOWN" : "FAIL"} ${r.name}${r.reused ? " (reused)" : ""}${r.flaky?.length ? ` [flaky: ${r.flaky.join(", ")}]` : ""}`);
      cur.items.push({
        kind: "gate",
        who: `Checks: ${e.name || currentPhase}`,
        badge: e.ok ? "passed" : "failed",
        cls: e.ok ? "ok" : "bad",
        time: shortTime(e.at, baseMs),
        headline: e.plain || (e.ok ? "Checks passed." : "Checks failed."),
        body: [lines.join("\n"), e.problem ? String(e.problem).slice(0, 1000) : ""].filter(Boolean).join("\n\n"),
      });
    }
  }
  const nonEmpty = sections.filter((s) => s.items.length || s.plain);
  if (!nonEmpty.length) return "";
  return nonEmpty.map((s) => `
    <div class="phase">
      <div class="phase-head">
        <h3>${esc(s.label)}</h3>
        ${s.at ? `<span class="time">${esc(shortTime(s.at, baseMs))}</span>` : ""}
      </div>
      ${s.plain ? `<p class="phase-plain">${esc(s.plain)}</p>` : ""}
      <div class="entries">
        ${s.items.map((it) => `
          <div class="entry entry-${esc(it.cls)}">
            <div class="entry-top">
              <span class="who">${esc(it.who)}</span>
              ${it.model ? `<span class="chip">${esc(it.model)}</span>` : ""}
              <span class="badge badge-${esc(it.cls)}">${esc(it.badge)}</span>
              ${it.time ? `<span class="time">${esc(it.time)}</span>` : ""}
            </div>
            ${it.headline ? `<div class="headline">${esc(it.headline)}</div>` : ""}
            ${it.body ? `<details class="more"><summary>Details</summary><pre>${esc(it.body)}</pre></details>` : ""}
          </div>
        `).join("")}
      </div>
    </div>
  `).join("");
}

/**
 * Pure, self-contained HTML string for a Show & Tell report.
 * Includes inline SVG visuals, phase timeline, agent-by-agent "who did what and why", checks, and model/spend breakdown.
 */
export function htmlReport(report, events = [], spend = null) {
  const r = report && typeof report === "object" ? report : {};
  const list = arr(events);
  const start = list.find((e) => e?.type === "start");
  const end = list.findLast((e) => e?.type === "end");
  const startMs = Date.parse(start?.at ?? "");
  const endMs = Date.parse(end?.at ?? list.at(-1)?.at ?? "");
  const totalMin = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, (endMs - startMs) / 60000) : 0;
  const phases = list.length ? tookOf(list, Number.isFinite(endMs) ? endMs : Date.now()) : {};
  const phaseItems = Object.entries(phases).filter(([, v]) => v > 0).map(([k, v]) => ({
    label: PHASE_LABEL[k] ?? k,
    value: v,
    say: fmtMin(v),
    color: k === "test" ? "#0ea5e9" : k === "build" ? "#2563eb" : k === "review" ? "#7c3aed" : "#64748b",
  }));

  const statusCls = r.ok === false ? "bad" : r.final === false || r.ok === null ? "unsure" : "ok";
  const statusLabel = r.ok === false ? "Needs attention" : r.final === false ? "In progress" : "Completed";
  const jobs = list.filter((e) => e?.type === "job");
  const gates = list.filter((e) => e?.type === "gate");
  const turns = list.filter((e) => e?.type === "said").length;
  const retries = jobs.filter((j) => j.state === "retrying").length;
  const stats = [
    ["Duration", totalMin > 0 ? fmtMin(totalMin) : "—"],
    ["Mode", start?.mode === "plan" ? "Plan & verify" : "Build & check"],
    ["Agent turns", String(turns)],
    ["Retries", String(retries)],
    ["Checks", gates.length ? `${gates.filter((g) => g.ok).length}/${gates.length} passed` : "—"],
    ["Tokens", spend?.total?.tokens ? `${fmtTokens(spend.total.tokens)}${spend.total.priced && spend.total.usd > 0 ? ` (~$${spend.total.usd.toFixed(2)})` : ""}` : "—"],
  ];

  const blocksHtml = arr(r.blocks).filter((b) => b && typeof b === "object").map((b) => {
    if (b.kind === "details") {
      const inner = arr(b.items).map((it) => {
        const lines = arr(it.lines).map((l) => String(l ?? "")).filter(Boolean);
        return lines.length ? `<h4>${esc(it.title)}</h4><pre>${esc(lines.join("\n"))}</pre>` : "";
      }).join("");
      return inner ? `<section class="card"><details><summary>Technical summary</summary>${inner}</details></section>` : "";
    }
    let body = "";
    if (b.kind === "text") {
      const items = arr(b.items).map((x) => `<li>${esc(x)}</li>`).join("");
      body = `${b.text ? `<p>${esc(b.text)}</p>` : ""}${items ? `<ul>${items}</ul>` : ""}`;
    } else if (b.kind === "flow") body = renderSvgFlow(b);
    else if (b.kind === "bars") body = renderSvgBars(arr(b.items), b.unit, "#16a34a");
    else if (b.kind === "table") body = renderTable(b);
    return body ? `<section class="card"><h2>${esc(b.title || b.kind)}</h2>${body}</section>` : "";
  }).join("\n");

  const spendHtml = spend?.models?.length ? `<section class="card"><h2>Models &amp; usage</h2>${renderTable({
    head: ["Model", "Agents", "Tokens", "Cached", "Est. API value"],
    rows: spend.models.map((m) => [
      bareModel(m.model),
      String(m.used),
      fmtTokens(m.tokens),
      m.tokens ? `${Math.round((100 * m.cached) / m.tokens)}%` : "0%",
      m.usd == null ? "unknown" : `$${m.usd.toFixed(2)}`,
    ]),
  })}</section>` : "";

  const timelineHtml = renderTimeline(list);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(r.title || "MnM Swarm Report")}</title>
<style>
  :root {
    --bg: #f8fafc; --card: #ffffff; --fg: #0f172a; --muted: #475569; --line: #e2e8f0;
    --ok-bg: #dcfce7; --ok-fg: #14532d; --ok-bd: #16a34a;
    --bad-bg: #fee2e2; --bad-fg: #7f1d1d; --bad-bd: #dc2626;
    --warn-bg: #fef3c7; --warn-fg: #78350f; --warn-bd: #d97706;
    --track: #e2e8f0; --code-bg: #f1f5f9;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0b1120; --card: #111827; --fg: #e2e8f0; --muted: #94a3b8; --line: #1f2937;
      --ok-bg: #052e16; --ok-fg: #86efac; --ok-bd: #16a34a;
      --bad-bg: #450a0a; --bad-fg: #fca5a5; --bad-bd: #dc2626;
      --warn-bg: #451a03; --warn-fg: #fde68a; --warn-bd: #d97706;
      --track: #1f2937; --code-bg: #0f172a;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; font: 15px/1.55 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--fg); }
  main { max-width: 960px; margin: 0 auto; padding: 32px 20px 64px; }
  header { margin-bottom: 24px; }
  h1 { margin: 8px 0 6px; font-size: 28px; line-height: 1.2; letter-spacing: -0.02em; }
  h2 { margin: 0 0 14px; font-size: 18px; letter-spacing: -0.01em; }
  h3 { margin: 0; font-size: 15px; }
  h4 { margin: 14px 0 6px; font-size: 13px; color: var(--muted); }
  .goal { color: var(--muted); margin: 0 0 12px; }
  .verdict { display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 999px; font-weight: 600; font-size: 13px; border: 1px solid transparent; }
  .verdict-ok, .badge-ok { background: var(--ok-bg); color: var(--ok-fg); border-color: var(--ok-bd); }
  .verdict-bad, .badge-bad { background: var(--bad-bg); color: var(--bad-fg); border-color: var(--bad-bd); }
  .verdict-unsure, .badge-unsure { background: var(--warn-bg); color: var(--warn-fg); border-color: var(--warn-bd); }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 10px; margin: 20px 0 24px; }
  .stat { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; }
  .stat .k { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
  .stat .v { font-size: 18px; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 20px; margin-bottom: 16px; }
  .chart { width: 100%; height: auto; display: block; }
  .chart .lbl { fill: var(--fg); }
  .chart .track { fill: var(--track); }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
  .phase { border-top: 1px solid var(--line); padding-top: 16px; margin-top: 16px; }
  .phase:first-of-type { border-top: 0; padding-top: 0; margin-top: 0; }
  .phase-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
  .phase-plain { margin: 4px 0 10px; font-size: 13px; color: var(--muted); }
  .entries { display: grid; gap: 8px; }
  .entry { border: 1px solid var(--line); border-left-width: 4px; border-radius: 10px; padding: 10px 12px; background: var(--bg); }
  .entry-ok { border-left-color: var(--ok-bd); }
  .entry-bad { border-left-color: var(--bad-bd); }
  .entry-unsure { border-left-color: var(--warn-bd); }
  .entry-top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; }
  .who { font-weight: 650; }
  .chip { background: var(--code-bg); color: var(--muted); padding: 1px 8px; border-radius: 999px; font-size: 11px; }
  .badge { font-size: 11px; font-weight: 600; padding: 1px 8px; border-radius: 999px; border: 1px solid transparent; }
  .time { margin-left: auto; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .headline { margin-top: 4px; font-size: 14px; }
  details.more { margin-top: 6px; }
  summary { cursor: pointer; font-size: 12px; font-weight: 600; color: var(--muted); }
  pre { white-space: pre-wrap; word-break: break-word; background: var(--code-bg); padding: 10px 12px; border-radius: 8px; font: 12px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace; margin: 6px 0 0; }
  ul { margin: 6px 0 0; padding-left: 20px; }
  @media print { body { background: #fff; color: #000; } .card { break-inside: avoid; border-color: #cbd5e1; } details > pre { display: block; } }
</style>
</head>
<body>
<main>
  <header>
    <span class="verdict verdict-${statusCls}">${esc(statusLabel)} · ${esc(r.verdict || "")}</span>
    <h1>${esc(r.title || "MnM Swarm Report")}</h1>
    ${start?.goal ? `<p class="goal">${esc(start.goal)}</p>` : ""}
    ${end?.plain ? `<p>${esc(end.plain)}</p>` : ""}
  </header>
  <section class="stats">
    ${stats.map(([k, v]) => `<div class="stat"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join("")}
  </section>
  ${phaseItems.length ? `<section class="card"><h2>Where the time went</h2>${renderSvgBars(phaseItems, "min")}</section>` : ""}
  ${blocksHtml}
  ${spendHtml}
  ${timelineHtml ? `<section class="card"><h2>Who did what, and why</h2>${timelineHtml}</section>` : ""}
</main>
</body>
</html>
`;
}
