// The checks behind a result, for people who don't read logs: one row for each kind, how it ended, how it went round by round, and the raw commands only on request.
import { CheckIcon, MinusIcon, XIcon } from "lucide-react";

import { Bar, COLOR, Rounds, Strip } from "./Charts";
import { headlineOf, ranLine, type Check, type Outcome, type Proof } from "./proofs";
import type { Readable } from "./testnames";

const ICON = { passed: CheckIcon, failed: XIcon, known: MinusIcon, broken: MinusIcon } as const;
export function Mark({ outcome, label }: { outcome: Outcome; label: string }) {
  const Icon = ICON[outcome];
  return (
    <span className="m-badge flat" style={{ background: COLOR[outcome] }} role="img" aria-label={label}>
      <Icon />
    </span>
  );
}

/** Readable names, each with where it is in small type. */
export function Names({ all, most = 8 }: { all: ReadonlyArray<Readable>; most?: number }) {
  return (
    <ul className="m-names">
      {all.slice(0, most).map((n, i) => (
        <li key={i}>
          {n.text}
          {n.where ? <small>{n.where}</small> : null}
        </li>
      ))}
      {all.length > most ? <li className="m-dim">{`and ${all.length - most} more`}</li> : null}
    </ul>
  );
}

function Technical({ c }: { c: Check }) {
  const text = c.ran
    .map((r) => [r.cmd && `$ ${r.cmd}`, r.said, r.failing.length ? `Failing:\n${r.failing.join("\n")}` : ""].filter(Boolean).join("\n") || r.name)
    .join("\n\n");
  return text.trim() ? (
    <details className="m-tech">
      <summary>Technical details</summary>
      <pre>{text}</pre>
    </details>
  ) : null;
}

function Row({ c }: { c: Check }) {
  const said = c.outcome === "passed" ? "Passed" : c.outcome === "known" ? "Failed before this work too" : c.outcome === "broken" ? "Could not run" : "Failed";
  return (
    <li className="m-kind">
      <Mark outcome={c.outcome} label={said} />
      <div>
        <p className="m-kind-head">
          <b>{c.title}</b>
          <span>{headlineOf(c)}</span>
        </p>
        {c.counts && (c.kind === "tests" || c.kind === "hidden") ? <Bar passed={c.counts.passed} failed={c.counts.failed} /> : null}
        {c.rounds.length > 1 ? (
          <p className="m-kind-rounds">
            <Strip rounds={c.rounds} />
            <small>{c.rounds.map((r) => (r === "passed" ? "passed" : r === "broken" ? "could not run" : "failed")).join(", ")}</small>
          </p>
        ) : null}
        <details className="m-proof">
          <summary>What was checked</summary>
          <p className="m-sub">{c.about}</p>
          <p>{ranLine(c)}</p>
          {c.items.length ? (
            <ul className="m-names">
              {c.items.map((x, i) => (
                <li key={i} data-bad={!x.ok || undefined}>
                  {x.ok ? "Held: " : "Didn't hold: "}
                  {x.text}
                  {x.said ? <small>{`It printed: ${x.said}`}</small> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {c.failing.length && !c.items.length ? (
            <>
              <p>{c.outcome === "known" ? "These failed, as they did before this work:" : "These failed:"}</p>
              <Names all={c.failing} />
            </>
          ) : null}
          {c.excused.length ? (
            <>
              <p>The Checker ruled these hidden tests wrong, so they didn't count:</p>
              <Names all={c.excused} />
            </>
          ) : null}
          <Technical c={c} />
        </details>
      </div>
    </li>
  );
}

export function ProofCard({ proof }: { proof: Proof }) {
  const { checks, rounds, tally, parts, summary } = proof;
  return (
    <>
      <div className="m-proof-top">
        <p>{summary}</p>
        {rounds > 1 ? (
          <figure>
            <Rounds tally={tally} />
            <figcaption>Rounds</figcaption>
          </figure>
        ) : null}
      </div>
      {checks.length ? (
        <ul className="m-lines">
          {checks.map((c) => (
            <Row key={c.kind} c={c} />
          ))}
        </ul>
      ) : null}
      {parts.length ? (
        <details className="m-more">
          <summary>
            Checks on each part as it was built <span>{parts.length}</span>
          </summary>
          <p className="m-sub">Each part was checked on its own before the parts were put together. A red square is a try that failed and was done again.</p>
          <ul className="m-parts">
            {parts.map((p) => (
              <li key={p.label}>
                <span>{p.label}</span>
                <Strip rounds={p.tries} name="Try" />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}
