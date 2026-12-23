// The team of a run: small tiles in groups by what they do. A tap opens the AI's own sheet.
import { CheckIcon, ShieldCheckIcon, XIcon } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { colorOf, modelName, sweepOf } from "./brands";
import { standing } from "./cast";
import { useNow } from "./Checking";
import { roughly } from "./plain";
import { dollars } from "./Spend";
import { builds, upFront, widths, type Group, type Mate, type Used } from "./mates";
import { AiLogo } from "./ui";

const ROW = 4;

/** One small number: for how long already, else what it was worth, else how long it took. */
function numberOf(m: Mate, used: Used | undefined, now: number): string {
  if (m.since) return roughly((now - Date.parse(m.since)) / 1000);
  if (used?.usd) return `${dollars(used.usd)}${used.missing ? "+" : ""}`;
  if (used?.usd === 0 && used.tokens && !used.missing) return "free";
  return m.seconds ? roughly(m.seconds) : "";
}

function Badge({ m }: { m: Mate }) {
  const bad = m.state === "failed" || m.verdict === "wrong";
  if (!bad && m.state !== "done") return null;
  return (
    <span className="m-badge" style={{ background: bad ? "var(--m-fail)" : m.verdict ? "var(--m-done)" : "var(--m-dim)" }}>
      {bad ? <XIcon /> : m.verdict ? <ShieldCheckIcon /> : <CheckIcon />}
    </span>
  );
}

function Tile({ m, number, onPick }: { m: Mate; number: string; onPick: () => void }) {
  const busy = m.state === "working" || m.state === "retrying";
  return (
    <button type="button" className="m-mate" title={m.name} onClick={onPick} aria-label={[m.name, modelName(m.model), standing(m), number].filter(Boolean).join(", ")}>
      <span className="face" data-busy={busy || undefined} style={{ "--sweep": sweepOf(m.model), "--glow": colorOf(m.model) } as CSSProperties}>
        {busy ? <span className="m-sweep" /> : null}
        <AiLogo model={m.model} size={36} />
        <Badge m={m} />
      </span>
      <b>{m.name}</b>
      <small>{number}</small>
    </button>
  );
}

function Card({ group, wide, used, now, onPick }: { group: Group; wide: number; used: ReadonlyMap<string, Used>; now: number; onPick: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const { title, mates } = group;
  // A part is one row, so that many parts still fit. The last place is the folder with the others.
  const room = builds(group) ? ROW : ROW * 2;
  const shown = open || mates.length <= room ? mates : upFront(mates, room - 1);
  const rest = mates.filter((m) => !shown.includes(m));
  return (
    <section className="m-crew" style={{ "--wide": wide, "--seats": builds(group) ? Math.min(wide, shown.length + (rest.length ? 1 : 0)) : wide } as CSSProperties} aria-label={title}>
      <h3 title={title}>
        {title}
      </h3>
      <div>
        {shown.map((m) => (
          <Tile key={m.key} m={m} number={numberOf(m, used.get(m.key), now)} onPick={() => onPick(m.key)} />
        ))}
        {rest.length ? (
          <button type="button" className="m-mate" aria-expanded={false} onClick={() => setOpen(true)} aria-label={`Show ${rest.length} more: ${title}`}>
            <span className="face folder">
              {rest.slice(0, 4).map((m) => (
                <AiLogo key={m.key} model={m.model} size={14} />
              ))}
            </span>
            <b>{rest.length} more</b>
          </button>
        ) : null}
      </div>
      {open ? (
        <button type="button" className="m-rest" aria-expanded onClick={() => setOpen(false)}>
          Show less
        </button>
      ) : null}
    </section>
  );
}

export function Team({ groups, used, onPick }: { groups: ReadonlyArray<Group>; used: ReadonlyMap<string, Used>; onPick: (key: string) => void }) {
  const now = useNow();
  const all = groups.flatMap((g) => g.mates), busy = all.filter((m) => m.state === "working" || m.state === "retrying").length;
  const parts = groups.filter(builds);
  const cards = (some: ReadonlyArray<Group>) =>
    some.length ? (
      <div className="m-team">
        {widths(some, ROW).map(({ group, wide }) => (
          <Card key={group.key} group={group} wide={wide} used={used} now={now} onPick={onPick} />
        ))}
      </div>
    ) : null;
  return (
    <section className="m-crews" aria-label="Team">
      <p className="m-team-head">
        Team <span>{`${all.length} ${all.length === 1 ? "AI" : "AIs"}${busy ? `, ${busy} working` : ""}`}</span>
      </p>
      {cards(groups.filter((g) => !builds(g)))}
      {parts.length > 1 ? <p className="m-team-head sub">Builds</p> : null}
      {cards(parts)}
    </section>
  );
}
