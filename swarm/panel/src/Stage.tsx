import { CheckIcon, LayersIcon, ShieldCheckIcon, XIcon } from "lucide-react";
import { useState, type CSSProperties, type FocusEvent, type PointerEvent } from "react";

import { colorOf, modelName, sweepOf } from "./brands";
import { standing, type Orb, type Talk } from "./cast";
import type { Progress } from "./milestones";
import { Peek } from "./Peek";
import { arrange, NAME, type Place } from "./seats";
import { AiLogo, Mark, Ring, Scan, Total } from "./ui";

const busy = (o: Orb) => o.state === "working" || o.state === "retrying";

/** A line that flows from one place to another while something goes that way. It follows when the circle moves, and fades when it is over. */
function Flow({ d, color, on }: { d: string; color: string; on: boolean }) {
  return <path className="m-flow" data-on={on || undefined} d={d} style={{ d: `path("${d}")`, color } as CSSProperties} />;
}

/** From a logo to the ring: their work goes into it. It starts below the name when that is in the way. */
function spoke(p: Place) {
  const r = Math.hypot(p.x - 50, p.y - 50) || 1, ux = (50 - p.x) / r, uy = (50 - p.y) / r, half = p.size / 2 + 1.5;
  const out = uy > 0.7 ? (half + NAME.high) / uy : half / Math.max(Math.abs(ux), Math.abs(uy));
  const on = (n: number) => `${50 - ux * n} ${50 - uy * n}`;
  return `M${on(Math.max(20, r - out))}L${on(18.5)}`;
}

/** From somebody to the one they work for. */
function tie(a: Place, b: Place) {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
  const from = a.size / 2 + 1, to = d - Math.min(b.size / 2 + 1.5, d / 2 - 1);
  return `M${a.x + ux * from} ${a.y + uy * from}L${a.x + ux * to} ${a.y + uy * to}`;
}

/** From one logo to another, around the ring and never through it. */
export function between(a: { x: number; y: number }, b: { x: number; y: number }) {
  const mx = (a.x + b.x) / 2 - 50, my = (a.y + b.y) / 2 - 50, off = Math.hypot(mx, my);
  // Right across from each other there is no nearer side: go by the right, where nobody sits close to the Questioner or the Lead while they talk.
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, side = b.y > a.y ? 1 : -1;
  const [ux, uy] = off > 3 ? [mx / off, my / off] : [(side * (b.y - a.y)) / len, (-side * (b.x - a.x)) / len];
  const far = Math.max(24, off), cx = 50 + 2 * ux * far - mx, cy = 50 + 2 * uy * far - my;
  const edge = (p: { x: number; y: number }) => { const d = Math.hypot(cx - p.x, cy - p.y) || 1; return `${p.x + ((cx - p.x) / d) * 8} ${p.y + ((cy - p.y) / d) * 8}`; };
  return `M${edge(a)}Q${cx} ${cy} ${edge(b)}`;
}

/**
 * The swarm: the progress ring in the middle, those with a role around it, and by each of them the ones who work for them.
 * Only work moves: who is busy has a running edge and a line into the ring, to their boss, or to the one they talk with.
 */
export function Stage(props: {
  orbs: ReadonlyArray<Orb>;
  mode: "plan" | "build";
  value: Progress;
  mood: "idle" | "busy" | "done" | "rest";
  talk?: Talk | null;
  /** Code runs the checks now, so no AI moves. */
  testing?: boolean;
  onPick: (key: string) => void;
  /** Everybody who works for this one. */
  onCrew: (boss: string) => void;
}) {
  const { orbs, mode, value, mood, talk, testing, onPick, onCrew } = props;
  const { tall, at, more } = arrange(orbs, orbs.every((o) => !o.name) ? "team" : mode);
  const from = talk && at.get(talk.from), to = talk && at.get(talk.to);
  const counted = mood !== "idle" && value.total !== null;
  const [over, setOver] = useState<string | null>(null);
  const names = new Map(orbs.map((o) => [o.key, o.name]));
  const peek = orbs.find((o) => o.key === over && o.name && at.has(o.key));
  const seated = orbs.flatMap((o) => (at.has(o.key) ? [{ o, p: at.get(o.key)!, size: at.get(o.key)!.size * (o.quiet ? 0.8 : 1) }] : []));
  const seen = (key: string) => ({
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType === "mouse") setOver(key);
    },
    onPointerLeave: () => setOver(null),
    onFocus: (e: FocusEvent) => {
      if (e.currentTarget.matches(":focus-visible")) setOver(key);
    },
    onBlur: () => setOver(null),
  });
  return (
    <div className="m-stage" data-mood={mood} data-testing={testing || undefined} data-crowded={tall > 100 || undefined} style={{ "--tall": tall } as CSSProperties}>
      <svg viewBox="0 0 100 100" aria-hidden>
        {seated.map(({ o, p }) => {
          const boss = o.boss ? at.get(o.boss) : undefined;
          if (!boss || o.state === "ghost") return null;
          const d = tie(p, boss);
          return <path key={o.key} className="m-tie" d={d} style={{ d: `path("${d}")` } as CSSProperties} />;
        })}
        {seated.filter(({ o }) => o.model !== null).map(({ o, p }) => (
          <Flow key={o.key} d={o.boss && at.has(o.boss) ? tie(p, at.get(o.boss)!) : spoke(p)} color={colorOf(o.model)} on={busy(o) && o.key !== talk?.to} />
        ))}
        {from && to ? <Flow key={`${talk.from} ${talk.to}`} d={between(from, to)} color={colorOf(orbs.find((o) => o.key === talk.from)?.model)} on /> : null}
        <g className="m-rings">
          <Ring value={value} />
          {testing ? <Scan /> : null}
          <Mark on={!counted} />
          {counted ? <Total value={value} /> : null}
        </g>
        {mood === "done" ? <circle className="m-ripple" cx={50} cy={50} r={17} /> : null}
      </svg>
      <div className="m-orbit">
        {seated.map(({ o, p, size }, i) => {
          const style = { "--x": p.x, "--y": p.y, "--i": i, "--size": size, "--sweep": sweepOf(o.model), "--glow": colorOf(o.model) } as CSSProperties;
          const tag = o.boss ? null : <span className="m-tag">{o.name || modelName(o.model)}</span>;
          if (o.state === "ghost") return <span key={o.key} className="m-orb" data-state="ghost" style={style} title={o.name} />;
          const works = orbs.filter((x) => x.boss === o.key).length;
          const what = [
            o.boss && names.get(o.boss) ? `works for ${names.get(o.boss)}` : "",
            o.state === "part" ? "" : modelName(o.model),
            o.state === "part" ? "" : o.name ? standing(o) : "Ready",
            works ? `${works} in this team` : "",
          ];
          return (
            <button
              key={o.key}
              type="button"
              className="m-orb"
              data-state={o.state}
              data-lane={o.lane ?? undefined}
              data-small={o.boss ? "" : undefined}
              data-quiet={o.quiet || undefined}
              style={style}
              onClick={() => {
                setOver(null);
                if (o.state === "part") onCrew(o.key);
                else onPick(o.key);
              }}
              {...(o.state === "part" ? {} : seen(o.key))}
              aria-label={[o.name, ...what].filter(Boolean).join(", ")}
            >
              <span className="m-float">
                {o.state === "part" ? (
                  <span className="m-part">
                    <LayersIcon />
                  </span>
                ) : (
                  <AiLogo model={o.model} />
                )}
                {o.state === "done" && o.name && o.verdict !== "wrong" && !o.boss ? (
                  <span className="m-badge" style={{ background: o.verdict ? "var(--m-green)" : "var(--m-dim)" }}>
                    {o.verdict ? <ShieldCheckIcon /> : <CheckIcon />}
                  </span>
                ) : null}
                {o.state === "failed" || o.verdict === "wrong" ? (
                  <span className="m-badge" style={{ background: "var(--m-red)" }}>
                    <XIcon />
                  </span>
                ) : null}
                {tag}
              </span>
            </button>
          );
        })}
        {more.map((m) => (
          <button
            key={`more ${m.boss}`}
            type="button"
            className="m-orb"
            data-small=""
            style={{ "--x": m.x, "--y": m.y, "--i": 0, "--size": m.size } as CSSProperties}
            onClick={() => onCrew(m.boss)}
            aria-label={`${m.count} more work for ${names.get(m.boss)}`}
          >
            <span className="m-part">+{m.count}</span>
          </button>
        ))}
      </div>
      {peek ? <Peek key={peek.key} orb={peek} at={at.get(peek.key)!} boss={peek.boss ? names.get(peek.boss) : undefined} /> : null}
    </div>
  );
}
