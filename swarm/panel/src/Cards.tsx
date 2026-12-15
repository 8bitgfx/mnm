// The one card under the swarm: a question, the latest news, or the result.
import { useState, type CSSProperties } from "react";

import { Answer } from "./Answer";
import { api } from "./api";
import { modelName, paletteOf } from "./brands";
import { workByModel } from "./cast";
import { formatDuration, plainLine } from "./plain";
import { elapsedSeconds, jobCounts, openQuestions, type Question, type RunState } from "./reducer";
import { useInspectorUi } from "./store";
import type { SwarmEvent } from "./types";
import { AiLogo } from "./ui";

/** Answering this leaves it to the team, which then goes with its own first choice. */
const SKIP = "You decide";
const canSkip = (q: Question) => Boolean(q.wait) && q.choices.some((c) => c.value === SKIP);

function Ask({ open, runId }: { open: ReadonlyArray<Question>; runId: string }) {
  const q = open[0]!;
  const left = open.length - 1;
  const skippable = open.filter(canSkip);
  const base = useInspectorUi((s) => s.baseUrl);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = async (choice: string, to: ReadonlyArray<Question> = [q]) => {
    setSent(true);
    setError(null);
    const all = await Promise.allSettled(
      to.map((x) => (x.wait ? api.answer(base, runId, x.wait, choice) : Promise.reject())),
    );
    if (all.some((r) => r.status === "rejected")) {
      setSent(false);
      setError("That didn't go through. Try again.");
    }
  };
  return (
    <section className="m-card m-ask m-rise" aria-label="Question for you">
      <p className="m-q">{q.title}</p>
      <div className="m-stackv">
        {q.choices.filter((c) => c.value !== SKIP).map((c, i) => (
          <button
            key={c.value}
            type="button"
            className={i === 0 ? "m-btn main" : "m-btn"}
            disabled={sent || !q.wait}
            onClick={() => void answer(c.value)}
          >
            {c.label}
          </button>
        ))}
      </div>
      {canSkip(q) ? (
        <button type="button" className="m-link" disabled={sent} onClick={() => void answer(SKIP)}>
          Skip, use the best option
        </button>
      ) : null}
      {skippable.length > 1 ? (
        <button
          type="button"
          className="m-link tight"
          disabled={sent}
          onClick={() => void answer(SKIP, skippable)}
        >
          Skip all {skippable.length}
        </button>
      ) : null}
      {left > 0 && skippable.length < 2 ? <p className="m-note">{left} more after this</p> : null}
      {error ? (
        <p role="alert" className="m-err">
          {error}
        </p>
      ) : null}
    </section>
  );
}

const asList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
export const issuesOf = (run: RunState) => [
  ...asList(run.end?.unfinished),
  ...asList(run.end?.openFindings),
];

export const gapsOf = (run: RunState) => asList(run.end?.unproven);

function Result({ run, onIssues }: { run: RunState; onIssues: () => void }) {
  const [copied, setCopied] = useState(false);
  const { done, total } = jobCounts(run);
  const checks = run.gates.at(-1)?.results ?? [];
  const work = workByModel(run);
  const most = Math.max(1, ...work.map((w) => w.done + w.failed));
  const issues = issuesOf(run).length;
  const gaps = gapsOf(run).length;
  const branch = run.branch;
  return (
    <>
      <section className="m-card m-tiles" aria-label="Result">
        <div>
          <b>{formatDuration(elapsedSeconds(run, 0)).split(" ")[0]}</b>
          <span>Time</span>
        </div>
        <div>
          <b>
            {done}/{total}
          </b>
          <span>Jobs</span>
        </div>
        <div>
          <b>{checks.length ? `${checks.filter((c) => c.ok).length}/${checks.length}` : "0"}</b>
          <span>Checks</span>
        </div>
      </section>
      {work.length ? (
        <section className="m-card" aria-label="Who did the work">
          <p style={{ fontWeight: 600 }}>Who did the work</p>
          {work.map((w, i) => (
            <div
              key={w.model}
              className="m-barrow"
              style={{ "--i": i } as CSSProperties}
              title={modelName(w.model)}
            >
              <AiLogo model={w.model} size={28} />
              <div className="m-bar" style={{ width: `${((w.done + w.failed) / most) * 100}%` }}>
                <i
                  style={{
                    width: `${(w.done / (w.done + w.failed)) * 100}%`,
                    background: `linear-gradient(90deg, ${paletteOf(w.model).join(", ")})`,
                  }}
                />
              </div>
              <span>{w.done}</span>
            </div>
          ))}
        </section>
      ) : null}
      <div className="m-stackv">
        {issues ? (
          <button type="button" className="m-btn main" onClick={onIssues}>
            See {issues} {issues === 1 ? "problem" : "problems"}
          </button>
        ) : gaps ? (
          <button type="button" className="m-btn" onClick={onIssues}>
            See what wasn't checked
          </button>
        ) : null}
        {branch ? (
          <button
            type="button"
            className={issues ? "m-btn" : "m-btn main"}
            onClick={() =>
              void navigator.clipboard.writeText(branch).then(
                () => setCopied(true),
                () => {},
              )
            }
          >
            {copied ? "Copied" : "Copy branch name"}
          </button>
        ) : null}
      </div>
    </>
  );
}

export function News(props: {
  run: RunState;
  events: ReadonlyArray<SwarmEvent>;
  runId: string;
  onIssues: () => void;
}) {
  const { run, events } = props;
  if (run.end?.answer) return <Answer answer={run.end.answer} run={run} />;
  if (run.endedAt) return <Result run={run} onIssues={props.onIssues} />;
  const open = openQuestions(run);
  const first = open[0];
  if (first) return <Ask key={first.id} open={open} runId={props.runId} />;

  const e = events.findLast((x) => x.type === "said" || x.type === "debate" || x.type === "job");
  if (!e) return null;
  const who = e.type === "said" ? e.who : e.type === "debate" ? e.from : "";
  const model =
    e.type === "said" || e.type === "job"
      ? e.model
      : run.said.findLast((s) => s.who === who)?.model;
  return (
    <section className="m-card m-news m-rise" key={`${e.at}${e.type}`} aria-live="polite">
      <AiLogo model={model ?? null} size={42} />
      <div style={{ minWidth: 0 }}>
        <p>{who || modelName(model)}</p>
        <p className="m-clamp">{plainLine(e)}</p>
      </div>
    </section>
  );
}
