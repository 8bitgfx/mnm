// Show & Tell: the button for a job's report, and the sheet that draws its blocks. No chart library: boxes, arrows and bars are plain HTML. The logic is in report.ts.
import { ArrowDownIcon, CheckIcon, ChevronRightIcon, HourglassIcon, PresentationIcon, XIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { api } from "./api";
import { Fold } from "./Fold";
import { when } from "./plain";
import type { ReportFile } from "./reducer";
import { newest, pictures, tidyReport, verdictState, wordsInto, type BarItem, type Block, type FlowNode, type NodeState, type Report } from "./report";
import { Sheet } from "./Sheet";
import { useInspectorUi } from "./store";
import { Copy, Long, Rows } from "./ui";
import { useMountEffect } from "./useMountEffect";

export function ReportDoor({ reports, onOpen }: { reports: ReadonlyArray<ReportFile>; onOpen: () => void }) {
  const first = newest(reports);
  return first ? (
    <button type="button" className="m-row" onClick={onOpen}>
      <PresentationIcon className="lead" aria-hidden />
      <span className="grow">{first.final ? "Report" : "Report so far"}</span>
      <ChevronRightIcon className="chev" aria-hidden />
    </button>
  ) : null;
}

/** A sign, so that nobody needs the colour. */
const SIGN = {
  ok: { mark: <CheckIcon />, says: "Good" },
  bad: { mark: <XIcon />, says: "Went wrong" },
  unsure: { mark: "?", says: "Not certain" },
};
function Sign({ state }: { state: NodeState }) {
  if (state === "plain") return null;
  const { mark, says } = SIGN[state];
  return (
    <span className="m-rsign" data-state={state} role="img" aria-label={says}>
      {mark}
    </span>
  );
}

function Box({ node }: { node: FlowNode }) {
  const [, name, rest] = /^(Before|Now|Decided|Asked for): ([\s\S]+)$/.exec(node.label) ?? [];
  return (
    <div className="m-node" data-state={node.state}>
      <Sign state={node.state} />
      <div>
        {name ? <small>{name}</small> : null}
        <Long lines={8}>{rest ?? node.label}</Long>
      </div>
    </div>
  );
}

function Arrow({ words = [] }: { words?: ReadonlyArray<string> }) {
  return (
    <div className="m-arrow" data-words={words.length > 0 || undefined}>
      <ArrowDownIcon role="img" aria-label="leads to" />
      {words.length ? <div>{words.map((w, i) => <p key={i}>{w}</p>)}</div> : null}
    </div>
  );
}

/**
 * What hangs together is one card, with its boxes from top to bottom and the words on the arrow between them.
 * Boxes side by side share a frame: when they wrap, the second line must not look like a later step.
 */
function Flow({ nodes, edges }: Extract<Block, { kind: "flow" }>) {
  return pictures(nodes, edges).map((rows) => (
    <div key={rows[0]![0]!.id} className="m-card m-flow">
      {rows.map((row, i) => {
        const words = row.map((n) => wordsInto(n, rows[i - 1] ?? [], nodes, edges)), each = words.some((w) => w.length);
        return (
          <div key={row[0]!.id}>
            {i && !each ? <Arrow /> : null}
            <div className="m-flow-row" data-many={row.length > 1 || undefined}>
              {row.map((n, k) => (
                <div key={n.id} className="m-flow-step">
                  {each && (i || words[k]!.length) ? <Arrow words={words[k]!} /> : null}
                  <Box node={n} />
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  ));
}

/** The number is in the words beside it, so the bar itself is only for the eye. Grey behind it is the rest of a whole. */
function Bars({ items, note }: { items: ReadonlyArray<BarItem>; note?: string | undefined }) {
  const most = Math.max(...items.map((x) => x.value));
  return (
    <div className="m-card">
      <ul className="m-lines m-bars">
        {items.map((x, i) => (
          <li key={i}>
            <p>
              <span>{x.label}</span>
              <b>{x.say}</b>
            </p>
            <div data-whole={x.of ? "" : undefined} aria-hidden>
              {x.value ? <i style={{ width: `${Math.min(100, (x.value / (x.of ?? most)) * 100)}%` }} /> : null}
            </div>
          </li>
        ))}
      </ul>
      {note ? <p className="m-note left small">{note}</p> : null}
    </div>
  );
}

/** The report's files mark a result with an emoji; here it gets the same sign as everywhere else. */
const MARKS: ReadonlyArray<readonly [string, NodeState]> = [["✅", "ok"], ["❌", "bad"], ["⚠️", "unsure"]];
function Cell({ text }: { text: string }) {
  const [emoji, state] = MARKS.find(([m]) => text.startsWith(m)) ?? [];
  return emoji && state ? (
    <span className="m-cell">
      <Sign state={state} />
      {text.slice(emoji.length).trim()}
    </span>
  ) : (
    text
  );
}

function Grid({ title, head, rows }: Extract<Block, { kind: "table" }>) {
  return (
    <div className="m-card m-grid">
      <table aria-label={title}>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, k) => (
                <td key={k}>
                  <Cell text={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Drawn({ block }: { block: Block }): ReactNode {
  switch (block.kind) {
    case "text":
      return (
        <div className="m-card">
          {block.text ? <Long lines={10}>{block.text}</Long> : null}
          {block.items ? (
            <ul className="m-why">
              {block.items.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          ) : null}
        </div>
      );
    case "flow":
      return <Flow {...block} />;
    case "bars":
      return <Bars items={block.items} note={block.note} />;
    case "table":
      return <Grid {...block} />;
    case "details":
      return block.items.map((x, i) => (
        <div key={i} className="m-tell-more">
          <h4>{x.title}</h4>
          <Rows all={x.lines} first={8} row={(line, k) => <li key={k} className="m-long">{line}</li>} />
        </div>
      ));
  }
}

export function Page({ report }: { report: Report }) {
  const state = verdictState(report);
  return (
    <article className="m-report-page">
      <h3 className="m-q">{report.title || "What happened"}</h3>
      <p className="m-verdict">
        {state === "plain" ? <HourglassIcon aria-hidden /> : <Sign state={state} />}
        {report.verdict}
      </p>
      {report.blocks.map((b, i) =>
        b.kind === "details" ? (
          <Fold key={i} name={b.title}>
            {() => <Drawn block={b} />}
          </Fold>
        ) : (
          <section key={i} aria-label={b.title}>
            <h3 className="m-group">{b.title}</h3>
            <Drawn block={b} />
          </section>
        ),
      )}
    </article>
  );
}

const nameOf = (r: ReportFile) => r.title ?? (r.final ? "The final report" : "The work so far");

type Got = { readonly markdown: string; readonly path: string; readonly report: Report };

/** What is being read stays when a newer report comes in. The user switches when they like. */
export function ReportSheet({ runId, reports, onClose }: { runId: string; reports: ReadonlyArray<ReportFile>; onClose: () => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const latest = newest(reports);
  const [at, setAt] = useState(latest);
  const [seen, setSeen] = useState(latest);
  const [got, setGot] = useState<Got | "failed" | null>(null);
  const asked = useRef(0);
  const load = async (r: ReportFile | null) => {
    const n = ++asked.current;
    let page: Got | "failed" = "failed";
    try {
      const { markdown, path, report } = await api.report(base, runId, r?.file);
      const tidied = tidyReport(report);
      if (tidied) page = { markdown, path, report: tidied };
    } catch {
      // Said in the sheet.
    }
    // A tap on another one meanwhile wins.
    if (asked.current === n) setGot(page);
  };
  useMountEffect(() => void load(at));
  const open = (r: ReportFile | null, from: Element) => {
    from.closest(".m-scroll")?.scrollTo(0, 0);
    setAt(r);
    setSeen(latest);
    setGot(null);
    void load(r);
  };
  const news = latest && (latest.file !== seen?.file || latest.at !== seen.at) ? latest : null;
  const path = got && got !== "failed" ? got.path : at?.path;
  return (
    <Sheet
      full
      title={at?.final ? "Report" : "Report so far"}
      onClose={onClose}
      foot={
        path ? (
          <div className="m-report-foot">
            {got && got !== "failed" ? <Copy text={got.markdown} name="Copy the report" /> : null}
            <Copy text={path} name="Copy where it is" />
          </div>
        ) : null
      }
    >
      <div role="status">
        {news ? (
          <div className="m-card m-report-news">
            <p>{news.final ? "The final report is ready." : "A newer report is ready."}</p>
            <button type="button" className="m-done" onClick={(e) => open(news, e.currentTarget)}>
              Open it
            </button>
          </div>
        ) : null}
      </div>
      {got === null ? (
        <p className="m-note">One moment.</p>
      ) : got === "failed" ? (
        <div className="m-card" role="alert">
          <p>This report can't be opened right now. MnM may be offline, or the file is gone.</p>
          <button type="button" className="m-btn" style={{ marginTop: 14 }} onClick={(e) => open(at, e.currentTarget)}>
            Try again
          </button>
        </div>
      ) : (
        <Page key={`${at?.file} ${at?.at}`} report={got.report} />
      )}
      {reports.length > 1 ? (
        <>
          <div className="m-group" id="m-reports">All reports of this job</div>
          <div className="m-list" role="radiogroup" aria-labelledby="m-reports">
            {reports.toReversed().map((r) => (
              <button key={r.file} type="button" role="radio" aria-checked={r.file === at?.file} className="m-row m-choice" onClick={(e) => open(r, e.currentTarget)}>
                <span className="grow">
                  {nameOf(r)}
                  <small>{[r.final ? "Final" : "So far", when(r.at)].filter(Boolean).join(" · ")}</small>
                </span>
                <CheckIcon className="m-tick" />
              </button>
            ))}
          </div>
        </>
      ) : null}
    </Sheet>
  );
}
