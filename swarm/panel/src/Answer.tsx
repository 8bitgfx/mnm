// What the council decided in plan mode. Simple: a few plain sentences. Full: the decision, and everything behind it folded away.
import { CheckIcon, MinusIcon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { api } from "./api";
import { whyNotStarted } from "./failed";
import { Fold } from "./Fold";
import { refreshRuns, showRun } from "./live";
import { formatDuration } from "./plain";
import { elapsedSeconds, type RunState } from "./reducer";
import { Simple, useSimple, View } from "./Simple";
import { SpendLine } from "./Spend";
import { useInspectorData, useInspectorUi } from "./store";
import type { Answer as Decision } from "./types";

type Claim = Decision["claims"][number];
const MARK = {
  checked: { Icon: CheckIcon, color: "var(--m-green)", label: "Held when tested" },
  wrong: { Icon: XIcon, color: "var(--m-red)", label: "Turned out false" },
  unsure: { Icon: MinusIcon, color: "var(--m-orange)", label: "Not confirmed" },
};

const points = (title: string, xs: ReadonlyArray<string>) => (xs.length ? `\n${title}\n${xs.map((x) => `- ${x}`).join("\n")}\n` : "");
/** The same as text, to paste elsewhere or to hand to the builders. */
export const asText = (a: Decision) =>
  `${a.decision}\n\n${a.why}\n${points("Stands on:", a.claims.map((c) => `${c.text} (${c.mark ?? MARK[c.state].label.toLowerCase()}: ${c.how})`))}${points("Not chosen:", a.rejected.map((r) => `${r.option}: ${r.why}`))}${points("Not shown:", a.unsure)}${points("Next:", a.next)}`;

/** How far the reasons were checked, in one sentence. */
export function sureness(claims: ReadonlyArray<Pick<Claim, "state">>): string {
  const n = claims.length, held = claims.filter((c) => c.state === "checked").length, wrong = claims.filter((c) => c.state === "wrong").length;
  if (!n) return "It gives no reasons that could be tested.";
  if (wrong) return `Careful: ${wrong} of ${n} reasons turned out false.`;
  if (held === n) return n === 1 ? "The reason held when another AI tested it." : `All ${n} reasons held when another AI tested them.`;
  return held ? `${held} of ${n} reasons held when tested. Nobody confirmed the rest.` : `Nobody double-checked ${n === 1 ? "the reason" : `the ${n} reasons`} yet, so treat it as a good guess.`;
}

/** One piece for each reason, in the colour of what testing it showed. */
function Sure({ claims }: { claims: ReadonlyArray<Claim> }) {
  const order = { checked: 0, unsure: 1, wrong: 2 };
  return (
    <section className="m-card m-sure" aria-label="How well it was checked">
      {claims.length ? (
        <div aria-hidden>
          {claims.toSorted((a, b) => order[a.state] - order[b.state]).map((c, i) => (
            <i key={i} style={{ background: MARK[c.state].color }} />
          ))}
        </div>
      ) : null}
      <p>{sureness(claims)}</p>
    </section>
  );
}

/** Long text shows its first lines, and the rest on a tap. */
function Long({ className = "", lines, children }: { className?: string; lines: number; children: string }) {
  const [open, setOpen] = useState(false);
  const long = children.length > lines * 42;
  return (
    <>
      <p className={`${className}${long && !open ? " m-clamp" : ""}`} style={{ WebkitLineClamp: lines }}>
        {children}
      </p>
      {long ? (
        <button type="button" className="m-rest" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show all"}
        </button>
      ) : null}
    </>
  );
}

function Reason({ c }: { c: Claim }) {
  const { Icon, color, label } = MARK[c.state];
  const mark = c.mark && c.state === "unsure" ? `${c.mark.charAt(0).toUpperCase()}${c.mark.slice(1)}` : label;
  return (
    <li>
      <span className="m-badge flat" style={{ background: color }} role="img" aria-label={label}>
        <Icon />
      </span>
      <details className="m-reason">
        <summary>
          <span>{c.text}</span>
          <small>{mark}</small>
        </summary>
        <p>{c.how}</p>
      </details>
    </li>
  );
}

const Item = ({ title, children }: { title: string; children?: ReactNode }) => (
  <details className="m-reason m-quote">
    <summary>
      <span>{title}</span>
    </summary>
    {children}
  </details>
);

function Full({ a }: { a: Decision }) {
  return (
    <>
      <section className="m-card m-rise" aria-label="The decision">
        <Long className="m-q" lines={4}>{a.decision}</Long>
      </section>
      <Sure claims={a.claims} />
      <div className="m-folds">
        <Fold name="Why" count="">
          {() => <p>{a.why}</p>}
        </Fold>
        {a.claims.length ? (
          <Fold name="Reasons" count={`${a.claims.filter((c) => c.state === "checked").length} of ${a.claims.length} confirmed`}>
            {() => (
              <ul className="m-lines">
                {a.claims.map((c) => (
                  <Reason key={c.text} c={c} />
                ))}
              </ul>
            )}
          </Fold>
        ) : null}
        {a.next.length ? (
          <Fold name="What to do next" count={String(a.next.length)}>
            {() => (
              <ol className="m-steps">
                {a.next.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ol>
            )}
          </Fold>
        ) : null}
        {a.rejected.length ? (
          <Fold name="Not chosen" count={String(a.rejected.length)}>
            {() =>
              a.rejected.map((r) => (
                <Item key={r.option} title={r.option}>
                  <p>{r.why}</p>
                </Item>
              ))
            }
          </Fold>
        ) : null}
        {a.unsure.length ? (
          <Fold name="Nobody knows yet" count={String(a.unsure.length)}>
            {() => a.unsure.map((u) => <Item key={u} title={u} />)}
          </Fold>
        ) : null}
      </div>
    </>
  );
}

export function Answer({ answer, run, runId }: { answer: Decision; run: RunState; runId: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const config = useInspectorData((s) => s.config);
  const simple = useSimple();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const build = async () => {
    if (!run.project || !run.goal) return;
    setBusy(true);
    setError(null);
    try {
      await api.start(base, run.project, run.goal, { mode: "build" }, asText(answer));
      showRun(null);
      await refreshRuns().catch(() => {});
    } catch (e) {
      setError(whyNotStarted(e, "start building"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {config ? <View config={config} /> : null}
      {simple ? (
        <>
          <Simple run={run} runId={runId} short={answer.decision} />
          <Sure claims={answer.claims} />
        </>
      ) : (
        <Full a={answer} />
      )}
      <SpendLine runId={runId} time={formatDuration(elapsedSeconds(run, 0)).replace(/ \d+s$/, "")} />
      <div className="m-stackv">
        <button type="button" className={simple && !run.simple ? "m-btn" : "m-btn main"} disabled={busy} onClick={() => void build()}>
          Build this
        </button>
        <button
          type="button"
          className="m-btn"
          onClick={() =>
            void navigator.clipboard.writeText(asText(answer)).then(
              () => setCopied(true),
              () => {},
            )
          }
        >
          {copied ? "Copied" : "Copy the full answer"}
        </button>
      </div>
      {error ? (
        <p role="alert" className="m-err">
          {error}
        </p>
      ) : null}
    </>
  );
}
