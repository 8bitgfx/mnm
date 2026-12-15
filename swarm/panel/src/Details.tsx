// What stands behind a result, folded away until you want it: steps, proof, failures, disagreements and context.
import { CheckIcon, MinusIcon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { tokens } from "./activity";
import { modelName } from "./brands";
import { useHost } from "./host";
import { milestones, type Milestone } from "./milestones";
import { recordOf, type Receipt, type RunRecord } from "./record";
import type { RunState } from "./reducer";
import { Sheet } from "./Sheet";
import type { SwarmEvent } from "./types";
import { AiLogo } from "./ui";

/** Its content is only made while it is open. */
function Fold({ name, count, start = false, children }: { name: string; count: string; start?: boolean; children: () => ReactNode }) {
  const [on, setOn] = useState(start);
  return (
    <details className="m-more card" open={on} onToggle={(e) => setOn(e.currentTarget.open)}>
      <summary>
        {name} <span>{count}</span>
      </summary>
      {on ? children() : null}
    </details>
  );
}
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

/** Following a thread costs T3 Code something, so only the latest are followed. */
const FOLLOWED = 12;
function Contexts({ run }: { run: RunState }) {
  const { Follow } = useHost();
  const by = new Map<string, { who: string; model: string | null }>();
  const add = (x: { thread?: string | null; step?: string | null }, who: string, model: string | null | undefined) => {
    const thread = x.thread ?? (x.step ? run.threads[x.step] : undefined);
    if (thread) by.set(thread, { who, model: model ?? null });
  };
  for (const s of run.said) add(s, s.who, s.model);
  for (const j of run.jobs) add(j, j.label, j.model);
  for (const t of run.thinking) add(t, t.who, t.model);
  const all = [...by].slice(-FOLLOWED);
  if (!Follow) return <Nothing>Open MnM inside T3 Code to see how full each AI's context is.</Nothing>;
  if (!all.length) return <Nothing>No AI has started yet.</Nothing>;
  return (
    <Follow threads={all.map(([thread]) => thread)}>
      {(now) => (
        <ul className="m-lines">
          {all.map(([thread, { who, model }]) => {
            const a = now.get(thread);
            const c = a?.context;
            const size = c ? `${tokens(c.used)}${c.max ? ` of ${tokens(c.max)}` : ""} tokens` : a ? "this provider gives no numbers" : "loading";
            return (
              <li key={thread}>
                <AiLogo model={model} size={28} />
                <div>
                  <p>{who}</p>
                  <small>
                    {modelName(model)}, {size}
                    {a && a.cached !== null ? `, ${Math.round(a.cached * 100)}% of the latest request from cache` : ""}
                  </small>
                  {c?.max ? (
                    <div className="m-fill">
                      <i style={{ width: `${Math.min(100, (c.used / c.max) * 100)}%` }} />
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Follow>
  );
}

function Context({ run, record }: { run: RunState; record: RunRecord }) {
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
          {notes.map((k, i) => (
            <div key={i} className="m-quote">
              <small>{k.who} got</small>
              {k.notes.map((n) => (
                <p key={n}>{n.replace(/^- /, "")}</p>
              ))}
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
      <Contexts run={run} />
    </>
  );
}

export function Details({ run, events, onClose }: { run: RunState; events: ReadonlyArray<SwarmEvent>; onClose: () => void }) {
  const steps = milestones(run);
  const record = recordOf(run, events);
  const { receipts, failures, disputes } = record;
  return (
    <Sheet title="Details" full onClose={onClose}>
      <Fold name="Steps" count={`${steps.filter((s) => s.state === "done").length} done`} start>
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
            <ul className="m-lines">
              {receipts.toReversed().map((r, i) => (
                <Proof key={receipts.length - i} r={r} />
              ))}
            </ul>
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
                <p>{f.why}</p>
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
                <p>{d.text}</p>
                <small>{d.reply ? `${d.reply.from} ${d.reply.agreed ? "agreed" : "did not agree"}` : "Not answered"}</small>
                {d.reply ? <p>{d.reply.text}</p> : null}
              </div>
            ))
          ) : (
            <Nothing>Nobody disagreed so far.</Nothing>
          )
        }
      </Fold>
      <Fold name="Context and memory" count={record.saved.times ? `${tokens(record.saved.characters / 4)} saved` : ""}>
        {() => <Context run={run} record={record} />}
      </Fold>
    </Sheet>
  );
}
