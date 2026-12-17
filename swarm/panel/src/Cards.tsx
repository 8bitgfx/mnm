// The one card under the swarm: a question, the latest news, or the result.
import { ArrowUpIcon } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";

import { Answer } from "./Answer";
import { Checking, soFar, useNow } from "./Checking";
import { Simple, useSimple, View } from "./Simple";
import { SpendLine } from "./Spend";
import { api } from "./api";
import { modelName, paletteOf } from "./brands";
import { roleOf, workByModel } from "./cast";
import { endedEarly } from "./ended";
import { whyNot } from "./failed";
import { ownWords, plainLine, roughly } from "./plain";
import { elapsedSeconds, jobCounts, openQuestions, type Question, type RunState } from "./reducer";
import { useDraft, useInspectorData, useInspectorUi } from "./store";
import { ToChat } from "./ToChat";
import type { SwarmEvent } from "./types";
import { AiLogo, Copy, intoView, Long } from "./ui";

/** Answering this leaves it to the team. From the Questioner it also ends the talk. */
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
    <section className="m-card m-ask m-rise" aria-label="Question for you" ref={intoView}>
      <p className="m-q">{q.title}</p>
      <p className="m-sub" role="status" style={{ marginTop: 6 }}>{sent ? "Sent. The team goes on with it." : `No answer in ${q.timeout ?? usual ?? "time"}? Then the team decides.`}</p>
      <div className="m-stackv">
        {q.choices.filter((c) => c.value !== SKIP && c.value !== OWN_WORDS).map((c, i) => (
          <button
            key={c.value}
            type="button"
            // The Questioner doesn't lean to any answer, so none of his stands out.
            className={i === 0 && !talking ? "m-btn main" : "m-btn"}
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
  const { done, total } = jobCounts(run);
  const checks = run.gates.at(-1)?.results ?? [];
  const work = workByModel(run);
  const most = Math.max(1, ...work.map((w) => w.done + w.failed));
  const issues = issuesOf(run).length;
  const gaps = gapsOf(run).length;
  const branch = run.branch;
  const summary = !early && typeof run.end?.summary === "string" ? run.end.summary : "";
  return (
    <>
      {summary && config ? <View config={config} /> : null}
      {summary && simple ? <Simple run={run} runId={runId} short={summary} /> : null}
      {summary && !simple ? (
        <section className="m-card" aria-label="What was made">
          <Long lines={8}>{summary}</Long>
        </section>
      ) : null}
      <SpendLine runId={runId} time={roughly(elapsedSeconds(run, 0))} />
      {total || checks.length ? (
        <section className="m-card m-tiles two" aria-label="Result">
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
      ) : null}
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
        {branch ? <Copy text={branch} name="Copy branch name" main={!issues && !early} /> : null}
      </div>
      {branch ? <p className="m-note">{early ? "What was finished is on this branch." : "Your project is unchanged so far. To get the work in, ask your agent to merge this branch."}</p> : null}
    </>
  );
}

const Item = ({ model, who, children }: { model: string | null; who: string; children: ReactNode }) => (
  <section className="m-card m-news m-rise">
    <AiLogo model={model} size={42} />
    <div style={{ minWidth: 0 }}>
      <p>{who}</p>
      {typeof children === "string" ? <p>{children}</p> : children}
    </div>
  </section>
);

/** Who is at it right now, since when and on what. Without it, the last thing said stands there for minutes and looks stuck. */
function Busy({ run }: { run: RunState }) {
  const now = useNow(), long = run.thinking.filter((t) => now - Date.parse(t.at) >= 60000);
  return long.length ? (
    <p className="m-note small">
      {long.map((t) => (
        <span key={t.who} style={{ display: "block" }}>
          {t.who} has been {t.about ? `testing this for ${soFar(t.at, now)}: ${t.about}` : `working for ${soFar(t.at, now)}`}
        </span>
      ))}
    </p>
  ) : null;
}

export function News(props: {
  run: RunState;
  events: ReadonlyArray<SwarmEvent>;
  runId: string;
  onIssues: () => void;
}) {
  const { run, events } = props;
  if (run.end?.answer) return <Answer key={props.runId} answer={run.end.answer} run={run} runId={props.runId} />;
  const early = endedEarly(run);
  if (early) {
    return (
      <>
        <section className="m-card m-early m-rise" aria-label={early.title}>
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

  const e = events.findLast((x) => (x.type === "said" && !x.quiet) || x.type === "debate" || x.type === "job");
  if (!e) {
    // Nobody has said anything yet: say who is at work and on what, so that it doesn't look stuck.
    const t = run.thinking.at(-1);
    return t ? <Item key={t.who} model={t.model ?? null} who={t.who}>{roleOf(t.who)}</Item> : null;
  }
  const who = e.type === "said" ? e.who : e.type === "debate" ? e.from : "";
  const model =
    e.type === "said" || e.type === "job"
      ? e.model
      : (run.said.findLast((s) => s.who === who) ?? run.thinking.find((t) => t.who === who))?.model;
  return (
    <>
      <Item key={`${e.at}${e.type}`} model={model ?? null} who={who || modelName(model)}>
        <Long lines={3}>{ownWords(e) ?? plainLine(e)}</Long>
      </Item>
      <Busy run={run} />
    </>
  );
}
