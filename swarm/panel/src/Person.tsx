// One AI up close: who it is, what it did, and a box to talk to it.
import { colorOf, modelName } from "./brands";
import { standing, type Orb } from "./cast";
import { Doing } from "./Doing";
import { formatDuration } from "./plain";
import { tokens } from "./activity";
import type { RunState } from "./reducer";
import { Say } from "./Say";
import { Sheet } from "./Sheet";
import { dollars, useSpend } from "./Spend";
import { mates, usedBy } from "./mates";
import { AiLogo, Long } from "./ui";

function Talk({ who, busy, runId, talk }: { who: string; busy: boolean; runId: string; talk: RunState["talk"] }) {
  const said = talk.filter((t) => t.who === who || t.who === "all");
  const waiting = talk.findLast((t) => t.who === who)?.asked === true;
  return (
    <>
      {said.map((t, i) => (
        <div key={i} className={t.mine ? "m-msg me" : "m-msg"}>
          <div>
            {t.mine && t.from !== "The user" ? <small>{t.from}</small> : t.who === "all" ? <small>To everyone</small> : null}
            <Long lines={8}>{t.text}</Long>
          </div>
        </div>
      ))}
      {waiting ? (
        <div className="m-msg">
          <span className="m-typing" role="status" aria-label={`${who} is answering`}>
            <i />
            <i />
            <i />
          </span>
        </div>
      ) : null}
      <div style={{ marginTop: 16 }}>
        <Say to={who} name={who} runId={runId} note={busy ? "Busy right now. They read it at their next step." : "They answer here, and the team hears it too."} />
      </div>
    </>
  );
}

export function Person({ orb, run, runId, onClose }: { orb: Orb; run: RunState; runId: string | null; onClose: () => void }) {
  const why = orb.why?.split(":")[0];
  const spend = useSpend(runId, !run.endedAt);
  const used = usedBy(spend, mates(run, [], spend)).get(orb.key);
  const rows = [
    orb.name ? (["Model", modelName(orb.model)] as const) : null,
    orb.seconds ? (["Time", formatDuration(orb.seconds)] as const) : null,
    used?.tokens ? (["Tokens", `${used.missing ? "from " : ""}${tokens(used.tokens)}`] as const) : null,
    used?.context ? (["Context", `${tokens(used.context.used)}${used.context.max ? ` of ${tokens(used.context.max)}` : ""}`] as const) : null,
    used?.usd ? (["Worth at API prices", `${used.missing ? "from " : ""}${dollars(used.usd)}`] as const) : null,
    why ? (["Why this one", why] as const) : null,
  ].filter((r) => r !== null);
  return (
    <Sheet title={orb.name || modelName(orb.model)} tint={colorOf(orb.model)} onClose={onClose}>
      <div className="m-person">
        <AiLogo model={orb.model} size={84} />
        <p className="m-q">{orb.doing}</p>
        {orb.name ? <p className="m-sub">{standing(orb)}</p> : null}
      </div>
      {orb.said ? (
        <div className="m-words">
          <Long lines={6}>{orb.said}</Long>
        </div>
      ) : null}
      {rows.length ? (
        <div className="m-list">
          {rows.map(([name, value]) => (
            <div key={name} className="m-row">
              <span className="grow">{name}</span>
              <span style={{ color: "var(--m-dim)" }}>{value}</span>
            </div>
          ))}
        </div>
      ) : null}
      {orb.name ? <Doing orb={orb} full /> : null}
      {orb.to && runId ? <Talk who={orb.to} busy={orb.state === "working" || orb.state === "retrying"} runId={runId} talk={run.talk} /> : null}
    </Sheet>
  );
}
