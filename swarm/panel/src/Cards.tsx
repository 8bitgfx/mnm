// The one card for the moment: a question, the checks, or the result.
import { ArrowUpIcon, CheckIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Answer } from "./Answer";
import { GoOn } from "./GoOn";
import { Checking } from "./Checking";
import { formatLead, withLead } from "./lead";
import { Explain, Simple, useSimple, View } from "./Simple";
import { SpendLine } from "./Spend";
import { api } from "./api";
import { endedEarly } from "./ended";
import { whyNot } from "./failed";
import { roughly } from "./plain";
import { elapsedSeconds, openQuestions, type Question, type RunState } from "./reducer";
import { useDraft, useInspectorData, useInspectorUi } from "./store";
import { ToChat } from "./ToChat";
import { Copy, intoView, Long } from "./ui";

/** Answering this leaves it to the team, and ends the questions about the work. */
const SKIP = "You decide";
/** With this choice, the answer itself goes along as the reason. */
const OWN_WORDS = "In my own words";

function Ask({ q, runId }: { q: Question; runId: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const usual = useInspectorData((s) => s.config?.askTimeout);
  const [words, setWords] = useDraft(`${runId} ${q.wait}`);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const can = (choice: string) => q.choices.some((c) => c.value === choice);
  const talking = can(OWN_WORDS);
  const answer = async (choice: string, reason?: string) => {
    if (!q.wait || sent) return;
    setSent(true);
    setError(null);
    try {
      await api.answer(base, runId, q.wait, choice, reason);
      setWords("");
    } catch (e) {
      setSent(false);
      setError(whyNot(e));
    }
  };
  const say = () => void (words.trim() && answer(OWN_WORDS, words.trim()));
  return (
    <section className="m-card m-ask" aria-label="Question for you" ref={intoView}>
      {q.context ? <p className="m-context">{q.context}</p> : null}
      <p className="m-q">{q.title}</p>
      <p className="m-sub" role="status" style={{ marginTop: 6 }}>{sent ? "Sent. The team goes on with it." : `No answer in ${q.timeout ?? usual ?? "time"}? Then the team decides.`}</p>
      <div className="m-stackv">
        {q.choices.filter((c) => c.value !== SKIP && c.value !== OWN_WORDS).map((c) => (
          <button
            key={c.value}
            type="button"
            // No answer stands out: it is the user's to pick.
            className="m-btn pill"
            disabled={sent || !q.wait}
            onClick={() => void answer(c.value)}
          >
            {c.label}
          </button>
        ))}
        {talking ? (
          <form
            className="m-box"
            onSubmit={(e) => {
              e.preventDefault();
              say();
            }}
          >
            <textarea
              rows={1}
              maxLength={2000}
              aria-label={OWN_WORDS}
              placeholder={OWN_WORDS}
              value={words}
              disabled={sent}
              onChange={(e) => setWords(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                say();
              }}
            />
            <button type="submit" className="m-send" aria-label="Answer" disabled={sent || !words.trim()}>
              <ArrowUpIcon />
            </button>
          </form>
        ) : null}
      </div>
      {can(SKIP) ? (
        <button type="button" className="m-link" disabled={sent} onClick={() => void answer(SKIP)}>
          {talking ? "Enough questions, you decide" : "Skip, you decide"}
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="m-err" ref={intoView}>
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

/** `early`: it was stopped, so its last words are why, not what came out. */
function Result({ run, runId, early = false, onIssues }: { run: RunState; runId: string; early?: boolean; onIssues: () => void }) {
  const config = useInspectorData((s) => s.config);
  const simple = useSimple();
  const issues = issuesOf(run).length;
  const gaps = gapsOf(run).length;
  const checks = run.gates.at(-1)?.results ?? [];
  const failed = checks.filter((c) => !c.ok).length;
  const branch = run.branch;
  const said = !early && typeof run.end?.summary === "string" ? run.end.summary : "";
  // A summary that only says "Done" repeats the title: it gets no card.
  const summary = /^done\.?$/i.test(said.trim()) && !run.end?.bestLead && !run.simple ? "" : said;
  const headline = summary ? withLead(summary, run.end?.askedStatus, run.end?.bestLead) : "";
  const lead = !early ? run.end?.bestLead : undefined;
  return (
    <>
      {!summary ? null : run.simple && config ? <View config={config} /> : <Explain run={run} runId={runId} />}
      {summary && simple ? <Simple run={run} short={headline} /> : null}
      {summary && !(simple && run.simple) ? (
        <section className="m-card" aria-label="What was made">
          <Long lines={8}>{headline}</Long>
          {lead ? (
            <p className="m-first">
              <small>Promising lead ({lead.strength})</small>
              {formatLead(lead)}
            </p>
          ) : null}
        </section>
      ) : null}
      <div className="m-outcome">
      {checks.length ? (
        <p className="m-held" data-failed={failed || undefined}>
          {failed ? <XIcon aria-hidden /> : <CheckIcon aria-hidden />}
          {`${checks.length - failed} of ${checks.length} checks held${failed ? ` · ${failed} failed` : ""}`}
        </p>
      ) : null}
      <SpendLine runId={runId} time={roughly(elapsedSeconds(run, 0))} />
      </div>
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
          <>
            <Copy text={branch} name="Copy branch name" main={!issues && !early} />
            <p className="m-note">{early ? "What was finished is on this branch." : "Your project is unchanged so far. To get the work in, ask your agent to merge this branch."}</p>
          </>
        ) : null}
        {early ? null : <GoOn runId={runId} />}
      </div>
    </>
  );
}

export function News(props: { run: RunState; runId: string; onIssues: () => void }) {
  const { run } = props;
  if (run.end?.answer) return <Answer key={props.runId} answer={run.end.answer} run={run} runId={props.runId} />;
  const early = endedEarly(run);
  if (early) {
    return (
      <>
        <section className="m-card m-early" aria-label={early.title}>
          <p style={{ fontWeight: 600 }}>{early.title}</p>
          <Long className="m-sub" lines={6}>{early.text}</Long>
          {run.goal ? (
            <div className="m-stackv">
              <ToChat className="m-btn" text={run.goal} mode={run.mode} project={run.project}>
                Put it back in the chat
              </ToChat>
            </div>
          ) : null}
        </section>
        {run.jobs.length ? <Result key={props.runId} run={run} runId={props.runId} early onIssues={props.onIssues} /> : <SpendLine key={props.runId} runId={props.runId} time={roughly(elapsedSeconds(run, 0))} />}
      </>
    );
  }
  if (run.endedAt) return <Result key={props.runId} run={run} runId={props.runId} onIssues={props.onIssues} />;
  const first = openQuestions(run)[0];
  if (first) return <Ask key={first.id} q={first} runId={props.runId} />;
  if (run.checking) return <Checking {...run.checking} />;
  return null;
}
