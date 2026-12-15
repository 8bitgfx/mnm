// What an AI is working on this moment: its own objective, the tool it uses, and how full its context is.
import { tokens, type Activity } from "./activity";
import type { Orb } from "./cast";
import { useHost } from "./host";

const isBusy = (o: Orb) => o.state === "working" || o.state === "retrying";

function Lines({ orb, now, full }: { orb: Orb; now: Activity | undefined; full: boolean }) {
  const busy = isBusy(orb);
  const objective = now?.objective ?? (orb.big ? null : orb.doing);
  const context = now?.context;
  return (
    <>
      {busy && objective ? (
        <p className="m-now">
          <small>Objective</small>
          {objective}
        </p>
      ) : null}
      {busy && now?.now ? (
        <p className="m-now">
          <small>Right now</small>
          {now.now}
        </p>
      ) : null}
      {full && now?.actions.length ? (
        <details className="m-more">
          <summary>
            What it did <span>latest {now.actions.length}</span>
          </summary>
          <ul className="m-acts">
            {now.actions.map((a, i) => (
              <li key={i} data-state={a.state}>
                {a.text}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {full && context ? (
        <p className="m-note left">
          Context: {tokens(context.used)}
          {context.max ? ` of ${tokens(context.max)}` : ""} tokens.
          {now && now.cached !== null ? ` ${Math.round(now.cached * 100)}% of its latest request came from the cache.` : ""}
        </p>
      ) : null}
    </>
  );
}

export function Doing({ orb, full = false }: { orb: Orb; full?: boolean }) {
  const { Follow } = useHost();
  const { thread } = orb;
  if (!Follow || !thread) return <Lines orb={orb} now={undefined} full={full} />;
  return <Follow threads={[thread]}>{(all) => <Lines orb={orb} now={all.get(thread)} full={full} />}</Follow>;
}
