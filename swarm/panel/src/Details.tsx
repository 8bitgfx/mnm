// What stands behind a result: the team and what it used, then steps, proof, failures, disagreements and context, folded away until you want them.
import { CheckIcon, MinusIcon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { tokens } from "./activity";
import { Fold } from "./Fold";
import { milestones, type Milestone } from "./milestones";
import { notesOnce, recordOf, type Receipt, type RunRecord } from "./record";
import { Person } from "./Person";
import type { RunState } from "./reducer";
import { Sheet } from "./Sheet";
import { SpendList, useSpend, worthOf } from "./Spend";
import { mates, teamOf, usedBy } from "./mates";
import { Team } from "./Team";
import type { SwarmEvent } from "./types";
import { Long, Rows } from "./ui";

const Nothing = ({ children }: { children: ReactNode }) => <p className="m-note left">{children}</p>;

const MARK = {
  done: { color: "var(--m-green)", Icon: CheckIcon, label: "Done" },
  now: { color: "var(--m-plan)", Icon: MinusIcon, label: "Going on now" },
  todo: { color: "var(--m-on)", Icon: MinusIcon, label: "Not yet" },
  failed: { color: "var(--m-red)", Icon: XIcon, label: "Failed" },
} satisfies Record<Milestone["state"], object>;
function Badge({ state, label }: { state: Milestone["state"]; label?: string }) {
  const { color, Icon, label: usual } = MARK[state];
  return (
    <span className="m-badge flat" style={{ background: color }} role="img" aria-label={label ?? usual}>
      <Icon />
    </span>
  );
}

const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function Proof({ r }: { r: Receipt }) {
  const said = [r.said, ...(r.failing ?? [])].filter(Boolean).join("\n");
  const how = r.cached ? "passed earlier on the same files" : r.known ? "was already failing" : r.ok ? "passed" : "failed";
  return (
    <li>
      <Badge state={r.ok ? "done" : r.known ? "todo" : "failed"} label={how} />
      <div>
        <p>{r.name}</p>
        <small>
          {r.of}, {how}, {clock(r.at)}
        </small>
        {r.cmd || said ? (
          <details className="m-proof">
            <summary>Show proof</summary>
            <pre>{[r.cmd && `$ ${r.cmd}`, said].filter(Boolean).join("\n")}</pre>
          </details>
        ) : null}
      </div>
    </li>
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
  const { receipts, failures, disputes } = record;
  const all = mates(run, events, spend);
  const [picked, setPicked] = useState<string | null>(null);
  const person = all.find((m) => m.key === picked);
  return (
    <>
    <Sheet title="Details" full onClose={onClose}>
      {all.length ? <Team groups={teamOf(run, all)} used={usedBy(spend, all)} onPick={setPicked} /> : null}
      <Fold name="Cost" start count={spend?.models.length ? `${tokens(spend.total.tokens)} tokens, ${worthOf(spend)}` : ""}>
        {() => <SpendList spend={spend} />}
      </Fold>
      <Fold name="Steps" count={`${steps.filter((s) => s.state === "done").length} of ${steps.length} done`} start={steps.length <= 12}>
        {() => (
          <ul className="m-lines">
            {steps.map((s, i) => (
              <li key={i} data-state={s.state}>
                <Badge state={s.state} />
                <p>{s.label}</p>
              </li>
            ))}
          </ul>
        )}
      </Fold>
      <Fold name="Checks and proof" count={receipts.length ? `${receipts.filter((r) => r.ok).length} of ${receipts.length} passed` : "none yet"}>
        {() =>
          receipts.length ? (
            <Rows all={receipts.toReversed()} first={8} row={(r, i) => <Proof key={receipts.length - i} r={r} />} />
          ) : (
            <Nothing>Nothing was checked by running it yet.</Nothing>
          )
        }
      </Fold>
      <Fold name="What didn't work" count={String(failures.length)}>
        {() =>
          failures.length ? (
            failures.map((f, i) => (
              <div key={i} className="m-quote">
                <b>{f.what}</b>
                <Long lines={8}>{f.why}</Long>
              </div>
            ))
          ) : (
            <Nothing>No failed tries so far.</Nothing>
          )
        }
      </Fold>
      <Fold name="Disagreements" count={String(disputes.length)}>
        {() =>
          disputes.length ? (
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
          ) : (
            <Nothing>Nobody disagreed so far.</Nothing>
          )
        }
      </Fold>
      <Fold name="Saved work and notes" count={record.saved.times ? `${tokens(record.saved.characters / 4)} saved` : ""}>
        {() => <Context record={record} />}
      </Fold>
    </Sheet>
    {person ? <Person orb={person} run={run} runId={runId} onClose={() => setPicked(null)} /> : null}
    </>
  );
}
