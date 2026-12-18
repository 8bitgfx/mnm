// Show & Tell: a run's report as a list of blocks. Mends what the server sends, says which report comes first, and puts a flow's boxes in rows. Pure; Report.tsx draws it.
import type { ReportFile } from "./reducer";

export type NodeState = "ok" | "bad" | "unsure" | "plain";
export interface FlowNode {
  readonly id: string;
  readonly label: string;
  readonly state: NodeState;
}
export interface FlowEdge {
  readonly from: string;
  readonly to: string;
  /** The words on the arrow. */
  readonly label?: string;
}
export interface BarItem {
  readonly label: string;
  readonly value: number;
  /** The whole that `value` is a part of. */
  readonly of?: number;
  /** The value as people read it. */
  readonly say: string;
}
export type Block =
  | { readonly kind: "text"; readonly title: string; readonly text?: string; readonly items?: ReadonlyArray<string> }
  | { readonly kind: "flow"; readonly title: string; readonly nodes: ReadonlyArray<FlowNode>; readonly edges: ReadonlyArray<FlowEdge> }
  | { readonly kind: "bars"; readonly title: string; readonly unit: string; readonly items: ReadonlyArray<BarItem>; readonly note?: string }
  | { readonly kind: "table"; readonly title: string; readonly head: ReadonlyArray<string>; readonly rows: ReadonlyArray<ReadonlyArray<string>> }
  | { readonly kind: "details"; readonly title: string; readonly items: ReadonlyArray<{ readonly title: string; readonly lines: ReadonlyArray<string> }> };
export interface Report {
  readonly run: string;
  readonly file: string;
  readonly final: boolean;
  readonly step: string | null;
  readonly ok: boolean | null;
  readonly title: string;
  readonly verdict: string;
  readonly at: string;
  readonly blocks: ReadonlyArray<Block>;
}

type Bag = Record<string, unknown>;
const bag = (v: unknown): Bag | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Bag) : null);
const list = (v: unknown): ReadonlyArray<unknown> => (Array.isArray(v) ? v : []);
const bags = (v: unknown) => list(v).map(bag).filter((x) => x !== null);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const texts = (v: unknown) => list(v).map(str).filter(Boolean);
const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : null);

function blockOf(b: Bag): Block | null {
  const title = str(b.title);
  switch (b.kind) {
    case "text": {
      const text = str(b.text), items = texts(b.items);
      return text || items.length ? { kind: "text", title, ...(text && { text }), ...(items.length && { items }) } : null;
    }
    case "flow": {
      const nodes = new Map<string, FlowNode>();
      for (const n of bags(b.nodes)) {
        const id = str(n.id), state = n.state;
        // A state from a newer server is never shown as good.
        if (id && !nodes.has(id)) nodes.set(id, { id, label: str(n.label) || id, state: state === "ok" || state === "bad" || state === "unsure" ? state : "plain" });
      }
      const edges = bags(b.edges)
        .map((e): FlowEdge => ({ from: str(e.from), to: str(e.to), ...(str(e.label) && { label: str(e.label) }) }))
        .filter((e) => nodes.has(e.from) && nodes.has(e.to));
      return nodes.size ? { kind: "flow", title, nodes: [...nodes.values()], edges } : null;
    }
    case "bars": {
      const unit = str(b.unit), note = str(b.note);
      const items = bags(b.items).flatMap((x): BarItem[] => {
        const value = number(x.value), say = str(x.say) || (value === null ? "" : `${value} ${unit}`.trim());
        return str(x.label) && say ? [{ label: str(x.label), value: value ?? 0, ...(number(x.of) && { of: number(x.of)! }), say }] : [];
      });
      return items.length ? { kind: "bars", title, unit, items, ...(note && { note }) } : null;
    }
    case "table": {
      const raw = list(b.rows).filter((r) => Array.isArray(r) && r.length > 0).map((r) => list(r).map(str));
      const head = list(b.head).map(str), wide = Math.max(head.length, ...raw.map((r) => r.length));
      const fill = (r: ReadonlyArray<string>) => Array.from({ length: wide }, (_, i) => r[i] ?? "");
      return raw.length ? { kind: "table", title, head: fill(head), rows: raw.map(fill) } : null;
    }
    default:
      return null;
  }
}

/** The report with everything in it that gets drawn, or null when it isn't one. Technical details come once, and last. */
export function tidyReport(v: unknown): Report | null {
  const r = bag(v);
  if (!r || !Array.isArray(r.blocks)) return null;
  const raw = bags(r.blocks);
  const details = raw
    .filter((b) => b.kind === "details")
    .flatMap((b) => bags(b.items))
    .map((i) => ({ title: str(i.title), lines: texts(i.lines) }))
    .filter((i) => i.lines.length);
  return {
    run: str(r.run),
    file: str(r.file) || "report",
    final: r.final === true,
    step: str(r.step) || null,
    ok: typeof r.ok === "boolean" ? r.ok : null,
    title: str(r.title),
    verdict: str(r.verdict),
    at: str(r.at),
    blocks: [...raw.map(blockOf).filter((b) => b !== null), ...(details.length ? [{ kind: "details" as const, title: "Technical details", items: details }] : [])],
  };
}

/** The final report, else the latest one, else null. */
export const newest = (reports: ReadonlyArray<ReportFile>): ReportFile | null =>
  reports.findLast((r) => r.final) ?? reports.reduce<ReportFile | null>((a, b) => (a && a.at > b.at ? a : b), null);

/** How the verdict looks. Code wrote its words, and "but not everything" is how it says that something is unproven. */
export const verdictState = (r: Pick<Report, "ok" | "verdict">): NodeState =>
  r.ok === null ? "plain" : !r.ok ? "bad" : /\bbut not everything\b/.test(r.verdict) ? "unsure" : "ok";

/**
 * The boxes in rows from top to bottom: each comes right under the last one that leads to it.
 * In a circle everybody waits for somebody, so there the first one goes.
 */
export function layers(nodes: ReadonlyArray<FlowNode>, edges: ReadonlyArray<FlowEdge>): FlowNode[][] {
  const rows: FlowNode[][] = [];
  for (let left = [...nodes]; left.length; ) {
    const waiting = new Set(left.map((n) => n.id));
    const held = new Set(edges.filter((e) => e.from !== e.to && waiting.has(e.from)).map((e) => e.to));
    const free = left.filter((n) => !held.has(n.id));
    const row = free.length ? free : left.slice(0, 1);
    rows.push(row);
    left = left.filter((n) => !row.includes(n));
  }
  return rows;
}

/** What hangs together is one picture, so a "Before" stays with its "Now". Boxes without any arrow share the last one. */
export function pictures(nodes: ReadonlyArray<FlowNode>, edges: ReadonlyArray<FlowEdge>): FlowNode[][][] {
  const of = new Map(nodes.map((n, i) => [n.id, i]));
  for (const e of edges) {
    const a = of.get(e.from), b = of.get(e.to);
    if (a === undefined || b === undefined || a === b) continue;
    for (const [id, g] of of) if (g === b) of.set(id, a);
  }
  const groups = new Map<number, FlowNode[]>();
  for (const n of nodes) groups.set(of.get(n.id)!, [...(groups.get(of.get(n.id)!) ?? []), n]);
  const all = [...groups.values()], alone = all.filter((g) => g.length === 1).flat();
  return [...all.filter((g) => g.length > 1), ...(alone.length ? [alone] : [])].map((g) => layers(g, edges));
}

/** The words on the arrow into a box. Where the row above doesn't show by itself what leads here, they name it. */
export function wordsInto(node: FlowNode, above: ReadonlyArray<FlowNode>, nodes: ReadonlyArray<FlowNode>, edges: ReadonlyArray<FlowEdge>): string[] {
  const into = edges.filter((e) => e.to === node.id && e.from !== e.to);
  const name = (id: string) => nodes.find((n) => n.id === id)?.label ?? id;
  const from = new Set(into.map((e) => e.from));
  const clear = from.size === above.length && above.every((n) => from.has(n.id));
  const said = into.filter((e) => e.label).map((e) => (clear && from.size === 1 ? e.label! : `${name(e.from)}: ${e.label}`));
  const silent = [...new Set(into.filter((e) => !e.label).map((e) => name(e.from)))];
  return clear || !silent.length ? said : [...said, `After ${silent.join(", ")}`];
}
