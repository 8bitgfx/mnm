// What stands behind a result: the steps, then the checks, what didn't work, the team, the cost and what was saved, one line each until you want them.
import { CheckIcon, MinusIcon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { tokens } from "./activity";
import { Fold } from "./Fold";
import { milestones, type Milestone } from "./milestones";
import { notesOnce, recordOf, type RunRecord } from "./record";
import { proofOf } from "./proofs";
import { ProofCard } from "./Proof";
import { stepNote } from "./steps";
import { Trouble } from "./Trouble";
import { Person } from "./Person";
import type { RunState } from "./reducer";
import { Sheet } from "./Sheet";
import { SpendList, useSpend, worthOf } from "./Spend";
import { mates, teamOf, usedBy } from "./mates";
import { Team, teamCount } from "./Team";
import type { SwarmEvent } from "./types";
import { Long } from "./ui";

const Nothing = ({ children }: { children: ReactNode }) => <p className="m-note left">{children}</p>;

const MARK = {
  done: { color: "var(--m-done)", Icon: CheckIcon, label: "Done" },
  now: { color: "var(--m-work)", Icon: MinusIcon, label: "Going on now" },
  todo: { color: "var(--m-on)", Icon: MinusIcon, label: "Not yet" },
  failed: { color: "var(--m-fail)", Icon: XIcon, label: "Failed" },
} satisfies Record<Milestone["state"], object>;
function Badge({ state, label }: { state: Milestone["state"]; label?: string }) {
  const { color, Icon, label: usual } = MARK[state];
  return (
    <span className="m-badge flat" style={{ background: color }} role="img" aria-label={label ?? usual}>
      <Icon />
    </span>
  );
}

function Context({ record }: { record: RunRecord }) {
  const { saved, cached, knowledge } = record;
  const notes = knowledge.filter((k) => k.notes.length);
  const found = [...new Set(knowledge.flatMap((k) => k.found))];
  const facts = [
    ["Reading saved", saved.times ? `about ${tokens(saved.characters / 4)} tokens, in ${saved.times} long ${saved.times === 1 ? "output" : "outputs"}` : "nothing yet"],
    ["Checks that didn't run twice", cached],
    ["Notes from earlier runs", new Set(notes.flatMap((k) => k.notes)).size],
  ] as const;
  return (
    <>
      <dl className="m-facts">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {notes.length ? (
        <details className="m-more">
          <summary>Read the notes</summary>
          {notesOnce(knowledge).map(({ note, who }) => (
            <div key={note} className="m-quote">
              <Long lines={8}>{note}</Long>
              <small>{who.length > 2 ? `Read by ${who.length} AIs` : `Read by: ${who.join(", ")}`}</small>
            </div>
          ))}
        </details>
      ) : null}
      {found.length ? (
        <details className="m-more">
          <summary>Existing code they were shown</summary>
          <div className="m-quote">
            {found.map((f) => (
              <p key={f}>{f}</p>
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}

export function Details({ run, runId, events, onClose }: { run: RunState; runId: string | null; events: ReadonlyArray<SwarmEvent>; onClose: () => void }) {
  const steps = milestones(run);
  const record = recordOf(run, events);
  const spend = useSpend(runId, !run.endedAt);
  const { failures, disputes } = record;
  const proof = proofOf(events);
  const passing = proof.checks.filter((c) => c.outcome !== "failed").length;
  const all = mates(run, events, spend);
  const [picked, setPicked] = useState<string | null>(null);
  const person = all.find((m) => m.key === picked);
  return (
    <>
    <Sheet title="Details" full onClose={onClose}>
      <div className="m-folder">
      <Fold name="Steps" count={`${steps.filter((s) => s.state === "done").length} of ${steps.length} done`} start={steps.length <= 12}>
        {() => (
          <ul className="m-lines">
            {steps.map((s, i) => (
              <li key={i} data-state={s.state}>
                <Badge state={s.state} />
                <details className="m-stepline">
                  <summary>{s.label}</summary>
                  <small>{stepNote(s, run, events)}</small>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Fold>
      <Fold name="Checks" count={proof.checks.length ? `${passing} of ${proof.checks.length} pass` : proof.parts.length ? "on the parts" : "none yet"}>
        {() =>
          proof.checks.length || proof.parts.length ? <ProofCard proof={proof} /> : <Nothing>Nothing was checked by running it yet.</Nothing>
        }
      </Fold>
      {/* Only there when there is something in it. */}
      {failures.length ? (
        <Fold name="What didn't work" count={String(failures.length)}>
          {() => failures.map((f, i) => <Trouble key={i} f={f} />)}
        </Fold>
      ) : null}
      {disputes.length ? (
      <Fold name="Disagreements" count={String(disputes.length)}>
        {() =>
            disputes.map((d, i) => (
              <div key={i} className="m-quote">
                <small>
                  {d.from}
                  {d.about ? `, on ${d.about}` : ""}
                </small>
                <Long lines={8}>{d.text}</Long>
                <small>{d.reply ? `${d.reply.from} ${d.reply.agreed ? "agreed" : "did not agree"}` : "Not answered"}</small>
                {d.reply ? <Long lines={8}>{d.reply.text}</Long> : null}
              </div>
            ))
        }
      </Fold>
      ) : null}
      {all.length ? (
        <Fold name="Team" count={teamCount(all)}>
          {() => <Team groups={teamOf(run, all)} used={usedBy(spend, all)} onPick={setPicked} />}
        </Fold>
      ) : null}
      <Fold name="Cost" count={spend?.models.length ? worthOf(spend) : ""}>
        {() => <SpendList spend={spend} />}
      </Fold>
      <Fold name="Saved work and notes" count={record.saved.times ? `${tokens(record.saved.characters / 4)} saved` : ""}>
        {() => <Context record={record} />}
      </Fold>
      </div>
    </Sheet>
    {person ? <Person orb={person} run={run} runId={runId} onClose={() => setPicked(null)} /> : null}
    </>
  );
}
