// The stage: the team round a table with the progress in the middle. Who is at work, who talks to whom, who is done.
import { LayersIcon } from "lucide-react";
import { useId, useState, type CSSProperties, type FocusEvent, type PointerEvent } from "react";

import { colorOf, modelName } from "./brands";
import { standing, type Orb, type Talk } from "./cast";
import { Dial } from "./Dial";
import type { Milestone, Progress } from "./milestones";
import { Peek } from "./Peek";
import { along, arrange, crewDrop, GAP, NAME_HIGH, onTable, SMALL, stretch, type Orbit, type Place } from "./seats";
import { AiLogo } from "./ui";

/** What somebody is doing, in one word. */
export function word(o: Orb): string {
  if (o.state === "working") return "Working";
  if (o.state === "retrying") return "Fixing";
  if (o.state === "failed") return "Failed";
  if (o.state === "stopped") return "Stopped";
  if (o.state === "waiting") return "Waiting";
  if (o.state !== "done") return "";
  return o.verdict === "passed" ? "Checked" : o.verdict === "wrong" ? "Didn't hold" : "Done";
}

/** The states the stage shows. Each looks different without colour too: working turns, failed has a mark, waiting is faded, done is simply calm. */
export type Look = "working" | "done" | "failed" | "waiting" | "stopped";
export function lookOf(o: Orb): Look | null {
  if (o.state === "working" || o.state === "retrying") return "working";
  if (o.state === "failed" || o.verdict === "wrong") return "failed";
  if (o.state === "done") return "done";
  if (o.state === "stopped") return "stopped";
  if (o.state === "ghost" || o.state === "waiting") return "waiting";
  return null;
}

/** A name short enough for its seat: whole words, and a long role by its usual short name. The full name is in the sheet. */
export function shorten(name: string, room: number): string {
  const n = name.replace(/^Harsh test writer$/, "Tester").replace(/ manager$/, "");
  if (n.length <= room) return n;
  let out = "";
  for (const w of n.split(" ")) {
    if ((out ? `${out} ${w}` : w).length > room - 1) break;
    out = out ? `${out} ${w}` : w;
  }
  return `${out || n.slice(0, room - 1)}…`;
}

/**
 * Everybody sits round a round table: those with a role on its edge, each with their name under them and the people
 * who work for them in one row under that. Who works has a turning arc round their logo; who failed a small red mark.
 * The first drawing stands still: only who joins later comes in.
 */
export function Stage(props: {
  orbs: ReadonlyArray<Orb>;
  mode: "plan" | "build";
  value: Progress;
  /** The steps behind `value`, one piece of the dial each. */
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
  const scene = arrange(orbs, team ? "team" : mode);
  const { tall, top, at, more, orbit, wide, ring: size } = scene;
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
  const room = Math.max(6, Math.floor(wide * 0.55));
  const nameOf = (o: Orb) => shorten(o.name || modelName(o.model), room);
  // The table passes under the names and the rows, not through them.
  const cut = useId();
  const holes: Hole[] = seated.filter(({ o }) => !o.boss && o.state !== "ghost").flatMap(({ o, p }) => {
    const row = orbs.some((x) => x.boss === o.key);
    return [
      { key: o.key, x: p.x - wide / 2, y: p.y + p.size / 2 + GAP, w: wide, h: NAME_HIGH },
      ...(row ? [{ key: `${o.key} row`, x: p.x - wide / 2, y: p.y + crewDrop(p.size) - SMALL / 2 - 0.4, w: wide, h: SMALL + 0.8 }] : []),
    ];
  });
  const talker = colorOf(orbs.find((o) => o.key === talk?.from)?.model);
  return (
    <>
      <div className="m-stage" data-mood={mood} data-testing={testing || undefined} data-team={over && orbs.some((o) => o.boss === over) ? "" : undefined} style={{ "--tall": tall, "--top": top, "--wide": wide } as CSSProperties}>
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
            <circle className="m-table" cx={50} cy={50} r={orbit.rx} />
            {from && to ? <Line key={`${talk.from} ${talk.to}`} d={along(from, to, orbit)} color={talker} fresh={said !== `${talk.from} ${talk.to}`} /> : null}
          </g>
          <Dial steps={steps} value={value} counted={counted} size={size} mood={mood} />
        </svg>
        {testing ? <Scan r={size + 2.4} /> : null}
        {from && to ? <Run key={`${talk.from} ${talk.to}`} a={from} b={to} orbit={orbit} holes={holes} color={talker} /> : null}
        <div className="m-orbit">
          {seated.map(({ o, p }) => {
            const style = { "--x": p.x, "--y": p.y, "--size": p.size } as CSSProperties;
            const fresh = first.has(o.key) ? undefined : "";
            const look = team ? null : lookOf(o);
            if (o.state === "ghost") return <span key={o.key} className="m-orb" data-state="ghost" data-look="waiting" data-small={o.boss ? "" : undefined} data-new={fresh} style={style} title={o.name ? `${o.name}: waiting` : "Waiting"} />;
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
                data-look={look ?? undefined}
                data-lane={o.lane ?? undefined}
                data-small={o.boss ? "" : undefined}
                data-quiet={o.quiet || undefined}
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
                  {look === "failed" ? <span className="m-sign" /> : null}
                </span>
                {o.boss ? null : <span className="m-tag">{nameOf(o)}</span>}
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
    </>
  );
}

/** Who talks to whom: a faint line along the table, drawn once from the one who spoke. */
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

/** A thin line that goes round outside the dial while code runs the checks. Turned as a whole, so the compositor plays it on its own. */
function Scan({ r }: { r: number }) {
  return (
    <div className="m-scan" aria-hidden>
      <svg viewBox="0 0 100 100">
        <circle cx={50} cy={50} r={r} pathLength={100} strokeDasharray="16 84" />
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
  const dash = `M${onTable(from - 0.08 * turn, orbit)}A${orbit.rx} ${orbit.rx} 0 0 ${dir > 0 ? 1 : 0} ${onTable(from, orbit)}`;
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
      <div className="m-run-turn" style={{ "--turn": `${((turn * 180) / Math.PI).toFixed(2)}deg` } as CSSProperties}>
        <svg viewBox="0 0 100 100">
          <path d={dash} />
        </svg>
      </div>
    </div>
  );
}
