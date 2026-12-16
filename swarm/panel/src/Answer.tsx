// What the council decided in plan mode: the decision first, then what it stands on and what nobody could show.
import { CheckIcon, MinusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { api } from "./api";
import { whyNotStarted } from "./failed";
import { refreshRuns, showRun } from "./live";
import type { RunState } from "./reducer";
import { useInspectorUi } from "./store";
import type { Answer as Decision } from "./types";

const MARK = {
  checked: { Icon: CheckIcon, color: "var(--m-green)", label: "Held when tested" },
  wrong: { Icon: XIcon, color: "var(--m-red)", label: "Did not hold" },
  unsure: { Icon: MinusIcon, color: "var(--m-orange)", label: "Not shown" },
};

const points = (title: string, xs: ReadonlyArray<string>) => (xs.length ? `\n${title}\n${xs.map((x) => `- ${x}`).join("\n")}\n` : "");
/** The same as text, to paste elsewhere or to hand to the builders. */
export const asText = (a: Decision) =>
  `${a.decision}\n\n${a.why}\n${points("Stands on:", a.claims.map((c) => `${c.text} (${c.mark ?? MARK[c.state].label.toLowerCase()}: ${c.how})`))}${points("Not chosen:", a.rejected.map((r) => `${r.option}: ${r.why}`))}${points("Not shown:", a.unsure)}${points("Next:", a.next)}`;

export function Answer({ answer, run }: { answer: Decision; run: RunState }) {
  const base = useInspectorUi((s) => s.baseUrl);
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
  const rest = [...answer.rejected.map((r) => [`Not ${r.option}`, r.why] as const), ...answer.unsure.map((u) => ["Nobody could show", u] as const)];
  return (
    <>
      <section className="m-card m-rise" aria-label="The decision">
        <p className="m-q">{answer.decision}</p>
        <p className="m-sub" style={{ marginTop: 8 }}>{answer.why}</p>
      </section>
      {answer.claims.length ? (
        <div className="m-list" style={{ marginTop: 12 }}>
          {answer.claims.map((c) => {
            const { Icon, color, label } = MARK[c.state];
            const mark = c.state === "unsure" && c.mark ? `${c.mark.charAt(0).toUpperCase()}${c.mark.slice(1)}. ` : "";
            return (
              <div key={c.text} className="m-row">
                <span className="m-badge flat" style={{ background: color }} role="img" aria-label={label}>
                  <Icon />
                </span>
                <span className="grow">
                  {c.text}
                  <small>
                    {mark}
                    {c.how}
                  </small>
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
      {answer.next.length ? (
        <section className="m-card" style={{ marginTop: 12 }}>
          <p style={{ fontWeight: 600 }}>Next</p>
          <ol className="m-steps">
            {answer.next.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ol>
        </section>
      ) : null}
      {rest.length ? (
        <div className="m-list" style={{ marginTop: 12 }}>
          {rest.map(([title, why]) => (
            <div key={`${title}${why}`} className="m-row">
              <span className="grow">
                {title}
                <small>{why}</small>
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="m-stackv">
        <button type="button" className="m-btn main" disabled={busy} onClick={() => void build()}>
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
          {copied ? "Copied" : "Copy the answer"}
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
