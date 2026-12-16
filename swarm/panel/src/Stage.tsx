import { CheckIcon, ShieldCheckIcon, XIcon } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { colorOf, modelName, sweepOf } from "./brands";
import { standing, type Orb, type Talk } from "./cast";
import type { Progress } from "./milestones";
import { Peek } from "./Peek";
import { AiLogo, Mark, Ring, Scan, Total } from "./ui";

const busy = (o: Orb) => o.state === "working" || o.state === "retrying";

/** A line that flows from one place to another while something goes that way. It follows when the circle moves, and fades when it is over. */
function Flow({ d, color, on }: { d: string; color: string; on: boolean }) {
  return <path className="m-flow" data-on={on || undefined} d={d} style={{ d: `path("${d}")`, color } as CSSProperties} />;
}

/** From a logo to the ring: their work goes into it. */
function spoke(o: Orb) {
  const r = Math.hypot(o.x - 50, o.y - 50) || 1, at = (n: number) => `${50 + ((o.x - 50) / r) * n} ${50 + ((o.y - 50) / r) * n}`;
  return `M${at(r - 7.5)}L${at(18.5)}`;
}

/** From one logo to another, around the ring and never through it. */
export function between(a: { x: number; y: number }, b: { x: number; y: number }) {
  const mx = (a.x + b.x) / 2 - 50, my = (a.y + b.y) / 2 - 50, off = Math.hypot(mx, my);
  // Right across from each other there is no nearer side: take the left of the one who speaks.
  const [ux, uy] = off > 3 ? [mx / off, my / off] : [(b.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y), -(b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y)];
  const far = Math.max(24, off), cx = 50 + 2 * ux * far - mx, cy = 50 + 2 * uy * far - my;
  const edge = (p: { x: number; y: number }) => { const d = Math.hypot(cx - p.x, cy - p.y) || 1; return `${p.x + ((cx - p.x) / d) * 8} ${p.y + ((cy - p.y) / d) * 8}`; };
  return `M${edge(a)}Q${cx} ${cy} ${edge(b)}`;
}

/**
 * The swarm: the progress ring in the middle, every AI around it. Only work moves: who is busy has a running edge and a line
 * into the ring, or to the one they talk with. Everybody else rests.
 */
export function Stage(props: {
  orbs: ReadonlyArray<Orb>;
  value: Progress;
  mood: "idle" | "busy" | "done" | "rest";
  talk?: Talk | null;
  /** Code runs the checks now, so no AI moves. */
  testing?: boolean;
  onPick: (key: string) => void;
}) {
  const { orbs, value, mood, talk, testing, onPick } = props;
  const from = talk && orbs.find((o) => o.key === talk.from), to = talk && orbs.find((o) => o.key === talk.to);
  const crowded = orbs.length > 12;
  const counted = mood !== "idle" && value.total !== null;
  const [over, setOver] = useState<string | null>(null);
  const peek = orbs.find((o) => o.key === over && o.name);
  return (
    <div className="m-stage" data-mood={mood} data-testing={testing || undefined} data-crowded={crowded || undefined}>
      <svg viewBox="0 0 100 100" aria-hidden>
        {orbs.filter((o) => o.state !== "ghost").map((o) => (
          <Flow key={o.key} d={spoke(o)} color={colorOf(o.model)} on={busy(o) && o !== to} />
        ))}
        {from && to ? <Flow key={`${from.key} ${to.key}`} d={between(from, to)} color={colorOf(from.model)} on /> : null}
        <g className="m-rings">
          <Ring value={value} />
          {testing ? <Scan /> : null}
          <Mark on={!counted} />
          {counted ? <Total value={value} /> : null}
        </g>
        {mood === "done" ? <circle className="m-ripple" cx={50} cy={50} r={17} /> : null}
      </svg>
      <div className="m-orbit">
        {orbs.map((o, i) => {
          // In a narrow panel they shrink along with the circle.
          const size = o.big ? (crowded ? 44 : 54) : crowded ? 32 : 40, fit = `min(${size}px, ${size / 3.5}cqw)`;
          const style = {
            "--x": o.x,
            "--y": o.y,
            "--i": i,
            "--sweep": sweepOf(o.model),
            "--glow": colorOf(o.model),
            width: fit,
            height: fit,
          } as CSSProperties;
          if (o.state === "ghost") {
            return <span key={o.key} className="m-orb" data-state="ghost" style={style} title={o.name} />;
          }
          return (
            <button
              key={o.key}
              type="button"
              className="m-orb"
              data-state={o.state}
              style={style}
              onClick={() => {
                setOver(null);
                onPick(o.key);
              }}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") setOver(o.key);
              }}
              onPointerLeave={() => setOver(null)}
              onFocus={(e) => {
                if (e.currentTarget.matches(":focus-visible")) setOver(o.key);
              }}
              onBlur={() => setOver(null)}
              aria-label={`${o.name ? `${o.name}, ` : ""}${modelName(o.model)}, ${o.name ? standing(o) : "Ready"}`}
            >
              <span className="m-float">
                <AiLogo model={o.model} size={size} />
                {o.state === "done" && o.name && o.verdict !== "wrong" ? (
                  <span className="m-badge" style={{ background: o.verdict ? "var(--m-green)" : "var(--m-dim)" }}>
                    {o.verdict ? <ShieldCheckIcon /> : <CheckIcon />}
                  </span>
                ) : null}
                {o.state === "failed" || o.verdict === "wrong" ? (
                  <span className="m-badge" style={{ background: "var(--m-red)" }}>
                    <XIcon />
                  </span>
                ) : null}
                {/* With so many the names would lie on top of each other. They show on hover and on a tap. */}
                {crowded ? null : (
                  <span className={o.big ? "m-tag" : "m-tag small"}>
                    {o.name && o.big ? <b>{o.name}</b> : null}
                    {modelName(o.model)}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {peek ? <Peek key={peek.key} orb={peek} /> : null}
    </div>
  );
}
