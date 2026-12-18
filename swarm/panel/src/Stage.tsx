// The stage: the team round a table with the progress in the middle. Who is at work, who talks to whom, who is done.
import { LayersIcon } from "lucide-react";
import { useId, useState, type CSSProperties, type FocusEvent, type PointerEvent } from "react";

import { colorOf, modelName } from "./brands";
import { standing, type Orb, type Talk } from "./cast";
import { Dial } from "./Dial";
import type { Milestone, Progress } from "./milestones";
import { Peek } from "./Peek";
import { along, arrange, onTable, stretch, type Orbit, type Place } from "./seats";
import { AiLogo, R } from "./ui";

/** What somebody is doing, in one word under their name. */
export function word(o: Orb): string {
  if (o.state === "working") return "Working";
  if (o.state === "retrying") return "Fixing";
  if (o.state === "failed") return "Failed";
  if (o.state === "stopped") return "Stopped";
  if (o.state === "waiting") return "Waiting";
  if (o.state !== "done") return "";
  return o.verdict === "passed" ? "Checked" : o.verdict === "wrong" ? "Didn't hold" : "Done";
}

/**
 * Everybody sits round the table: those with a role on its edge, the ones who work for them in rows behind them.
 * Only real changes move. Who works has a turning arc round their logo; who talks to whom, a line along the table.
 * The first drawing stands still: only who joins later comes in.
 */
export function Stage(props: {
  orbs: ReadonlyArray<Orb>;
  mode: "plan" | "build";
  value: Progress;
  /** The steps behind `value`, one piece of the ring each. */
  steps?: ReadonlyArray<Milestone>;
  mood: "idle" | "busy" | "done" | "rest";
  talk?: Talk | null;
  /** Code runs the checks now, so no AI moves. */
  testing?: boolean;
  onPick: (key: string) => void;
  /** Everybody who works for this one. */
  onCrew: (boss: string) => void;
}) {
  const { orbs, mode, value, steps = [], mood, talk, testing, onPick, onCrew } = props;
  const team = orbs.every((o) => !o.name);
  const { tall, at, more, orbit, ring: size } = arrange(orbs, team ? "team" : mode);
  const round = orbit.rx === orbit.ry;
  const from = talk && at.get(talk.from), to = talk && at.get(talk.to);
  const counted = mood !== "idle" && value.total !== null;
  const [over, setOver] = useState<string | null>(null);
  // Who was there when the stage was first drawn stands still; only who joins later comes in.
  const [first] = useState(() => new Set(orbs.map((o) => o.key)));
  const [said] = useState(() => (talk ? `${talk.from} ${talk.to}` : null));
  const names = new Map(orbs.map((o) => [o.key, o.name]));
  const peek = orbs.find((o) => o.key === over && o.name && at.has(o.key));
  const seated = orbs.flatMap((o) => (at.has(o.key) ? [{ o, p: at.get(o.key)! }] : []));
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
  // Once the run is over everybody is done: then only what stands out is said.
  const nowOf = (o: Orb) => (o.name && round ? (mood === "busy" || o.state !== "done" || o.verdict ? word(o) : "") : "");
  const nameOf = (o: Orb) => o.name || modelName(o.model);
  // The table and the talk on it pass under the names, not through them.
  const cut = useId();
  const holes: Hole[] = seated.filter(({ o }) => !o.boss && o.state !== "ghost").map(({ o, p }) => {
    const wide = Math.min(round || o.lane !== null ? 27 : 21, Math.max(nameOf(o).length, nowOf(o).length) * 1.8 + 2), high = round ? (nowOf(o) ? 9 : 5) : 5.2;
    return { key: o.key, x: p.x - wide / 2, y: p.y + p.size / 2 + 0.6, w: wide, h: high };
  });
  const talker = colorOf(orbs.find((o) => o.key === talk?.from)?.model);
  const ring = round ? <circle className="m-table" cx={50} cy={50} r={orbit.rx} /> : <ellipse className="m-table" cx={50} cy={50} rx={orbit.rx} ry={orbit.ry} />;
  return (
    <div className="m-stage" data-mood={mood} data-testing={testing || undefined} data-round={round || undefined} data-team={over && orbs.some((o) => o.boss === over) ? "" : undefined} style={{ "--tall": tall } as CSSProperties}>
      <svg viewBox="0 0 100 100" aria-hidden>
        <mask id={cut} maskUnits="userSpaceOnUse" x={-20} y={-40} width={140} height={180}>
          <rect x={-20} y={-40} width={140} height={180} fill="#fff" />
          <g fill="#000">
            {holes.map((h) => (
              <rect key={h.key} x={h.x} y={h.y} width={h.w} height={h.h} rx={1} />
            ))}
          </g>
        </mask>
        <g mask={`url(#${cut})`}>
          {ring}
          {from && to ? <Line key={`${talk.from} ${talk.to}`} d={along(from, to, orbit)} color={talker} fresh={said !== `${talk.from} ${talk.to}`} /> : null}
        </g>
        <Dial steps={steps} value={value} counted={counted} size={size} />
      </svg>
      {testing ? <Scan /> : null}
      {from && to ? <Run key={`${talk.from} ${talk.to}`} a={from} b={to} orbit={orbit} holes={holes} color={talker} /> : null}
      <div className="m-orbit">
        {seated.map(({ o, p }) => {
          const style = { "--x": p.x, "--y": p.y, "--size": p.size, "--glow": colorOf(o.model) } as CSSProperties;
          const fresh = first.has(o.key) ? undefined : "";
          if (o.state === "ghost") return <span key={o.key} className="m-orb" data-state="ghost" data-small="" data-new={fresh} style={style} title={o.name} />;
          const works = orbs.filter((x) => x.boss === o.key).length;
          const what = [
            o.boss && names.get(o.boss) ? `works for ${names.get(o.boss)}` : "",
            o.state === "part" ? "" : modelName(o.model),
            o.state === "part" ? "" : o.name ? standing(o) : "Ready",
            works ? `${works} in this team` : "",
          ];
          const now = nowOf(o);
          return (
            <button
              key={o.key}
              type="button"
              className="m-orb"
              data-state={o.state}
              data-lane={o.lane ?? undefined}
              data-small={o.boss ? "" : undefined}
              data-quiet={o.quiet || undefined}
              data-verdict={o.verdict ?? undefined}
              data-mine={over && o.boss === over ? "" : undefined}
              data-new={fresh}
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
                <span className="m-whirl" />
                {o.state === "part" ? (
                  <span className="m-part">
                    <LayersIcon />
                  </span>
                ) : (
                  <AiLogo model={o.model} />
                )}
              </span>
              {o.boss ? null : (
                <span className="m-tag">
                  <span className="m-name">{nameOf(o)}</span>
                  {now ? <span className="m-word">{now}</span> : null}
                </span>
              )}
            </button>
          );
        })}
        {more.map((m) => (
          <button
            key={`more ${m.boss}`}
            type="button"
            className="m-orb"
            data-small=""
            data-state="more"
            style={{ "--x": m.x, "--y": m.y, "--size": m.size } as CSSProperties}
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

/** Who talks to whom: a faint line along the table, drawn from the one who spoke. */
function Line({ d, color, fresh }: { d: string; color: string; fresh: boolean }) {
  return (
    <g className="m-talk" data-new={fresh || undefined} style={{ color } as CSSProperties}>
      <path className="m-talk-line" d={d} pathLength={100} />
    </g>
  );
}

/** Where a name sits, so the table and the talk pass under it. In the stage's units. */
interface Hole {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A thin line that goes round outside the ring while code runs the checks. Turned as a whole, so the compositor plays it on its own. */
function Scan() {
  return (
    <div className="m-scan" aria-hidden>
      <svg viewBox="0 0 100 100">
        <circle cx={50} cy={50} r={R + 3.2} pathLength={100} strokeDasharray="16 84" />
      </svg>
    </div>
  );
}

/**
 * The light that runs along the talk to the one who thinks about it. A dash that moves along a line is drawn again on every
 * frame, and keeps the whole window drawing. This one is a short piece of the table that turns round its middle instead,
 * which the compositor plays by itself: clipped to the stretch between the two, and cut where the names are.
 */
function Run({ a, b, orbit, holes, color }: { a: Place; b: Place; orbit: Orbit; holes: ReadonlyArray<Hole>; color: string }) {
  const { from, turn, dir } = stretch(a, b, orbit);
  // On a circle as wide as the table; the oval round it squeezes it to the table's shape.
  const circle = { rx: orbit.rx, ry: orbit.rx };
  const dash = `M${onTable(from - 0.08 * turn, circle)}A${orbit.rx} ${orbit.rx} 0 0 ${dir > 0 ? 1 : 0} ${onTable(from, circle)}`;
  const wedge = Array.from({ length: 25 }, (_, i) => {
    const t = from + (turn * i) / 24;
    return `${(50 + 1.5 * orbit.rx * Math.sin(t)).toFixed(2)}% ${(50 - 1.5 * orbit.ry * Math.cos(t)).toFixed(2)}%`;
  });
  const cut = (f: (h: Hole) => string, all: string) => [all, ...holes.map(f)].join(", ");
  const style = {
    color,
    clipPath: `polygon(50% 50%, ${wedge.join(", ")})`,
    maskImage: cut(() => "linear-gradient(#000 0 0)", "linear-gradient(#000 0 0)"),
    maskSize: cut((h) => `calc(${h.w.toFixed(2)} * 1cqw) calc(${h.h.toFixed(2)} * 1cqw)`, "100% 100%"),
    maskPosition: cut((h) => `calc(${h.x.toFixed(2)} * 1cqw) calc(${h.y.toFixed(2)} * 1cqw)`, "0 0"),
    maskRepeat: "no-repeat",
    maskComposite: cut(() => "add", "subtract"),
  } as CSSProperties;
  return (
    <div className="m-run" style={style} aria-hidden>
      <div style={{ scale: `1 ${orbit.ry / orbit.rx}` }}>
        <div className="m-run-turn" style={{ "--turn": `${((turn * 180) / Math.PI).toFixed(2)}deg` } as CSSProperties}>
          <svg viewBox="0 0 100 100">
            <path d={dash} />
          </svg>
        </div>
      </div>
    </div>
  );
}
