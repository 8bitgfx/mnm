// The stage: the team round a table with the progress in the middle. Who is at work, who talks to whom, who is done.
import { LayersIcon } from "lucide-react";
import { useId, useState, type CSSProperties, type FocusEvent, type PointerEvent } from "react";

import { modelName } from "./brands";
import { standing, type Orb, type Talk } from "./cast";
import { Dial } from "./Dial";
import type { Milestone, Progress } from "./milestones";
import { Peek } from "./Peek";
import { along, arrange, crewDrop, GAP, handOver, NAME_HIGH, SMALL, table, voice, type Hole } from "./seats";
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
/** The name under a seat. A part whose title is too long goes by its short name in the plan: "Deadlines" says more than "Hard…". */
export function tagOf(name: string, key: string, room: number): string {
  const short = /^part \d+-(.+)$/.exec(key)?.[1]?.replace(/-/g, " ");
  return shorten(short && name.length > room ? short.charAt(0).toUpperCase() + short.slice(1) : name, room);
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
  // When the talk moves on, the old line fades out under the new one. The first drawing stands still.
  const [last, setLast] = useState<Talk | null>(talk ?? null);
  const [gone, setGone] = useState<Talk | null>(null);
  const [moved, setMoved] = useState(false);
  if (handOver(last, talk) || (!last && talk)) {
    if (last) setGone(last);
    setLast(talk ?? null);
    setMoved(true);
  }
  const was = gone && at.get(gone.from), wasTo = gone && at.get(gone.to);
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
  const nameOf = (o: Orb) => tagOf(o.name || modelName(o.model), o.key, room);
  // The table passes under the names and the rows, not through them.
  const cut = useId();
  const boxes = seated.filter(({ o }) => !o.boss && o.state !== "ghost").flatMap(({ o, p }) => {
    const row = orbs.some((x) => x.boss === o.key);
    return [
      { x: p.x - wide / 2, y: p.y + p.size / 2 + GAP, w: wide, h: NAME_HIGH },
      ...(row ? [{ x: p.x - wide / 2, y: p.y + crewDrop(p.size) - SMALL / 2 - 0.4, w: wide, h: SMALL + 0.8 }] : []),
    ];
  });
  // The table also stops short of each logo.
  const holes: Hole[] = [...boxes, ...seated.map(({ p }) => ({ x: p.x, y: p.y, r: p.size / 2 + 1.5 }))];
  // Who leads a part but has no AI of its own yet wears the Lead's.
  const lead = orbs.find((o) => o.key === "Lead")?.model ?? null;
  return (
    <>
      <div className="m-stage" data-mood={mood} data-testing={testing || undefined} data-team={over && orbs.some((o) => o.boss === over) ? "" : undefined} style={{ "--tall": tall, "--top": top, "--wide": wide } as CSSProperties}>
        <svg viewBox="0 0 100 100" aria-hidden>
          <mask id={cut} maskUnits="userSpaceOnUse" x={-20} y={-40} width={140} height={180}>
            <rect x={-20} y={-40} width={140} height={180} fill="#fff" />
            <g fill="#000">
              {boxes.map((h) => (
                <rect key={`${h.x} ${h.y}`} x={h.x} y={h.y} width={h.w} height={h.h} rx={1} />
              ))}
            </g>
          </mask>
          <path className="m-table" d={table(holes, orbit)} />
          <g mask={`url(#${cut})`}>
            {was && wasTo ? <path key={`out ${gone.from} ${gone.to}`} className="m-talk" data-out="" d={along(was, wasTo, orbit)} onAnimationEnd={() => setGone(null)} /> : null}
            {from && to ? <path key={`${talk.from} ${talk.to}`} className="m-talk" data-new={moved || undefined} d={along(from, to, orbit)} /> : null}
          </g>
          <Dial steps={steps} value={value} counted={counted} size={size} mood={mood} />
        </svg>
        {testing ? <Scan r={size + 2.4} /> : null}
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
              talk && voice(o.key, talk) === "speaks" ? `talking to ${names.get(talk.to) || talk.to}` : "",
              talk && voice(o.key, talk) === "hears" ? `thinking about what ${names.get(talk.from) || talk.from} said` : "",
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
                data-voice={voice(o.key, talk)}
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
                  <span className="m-voice" />
                  <span className="m-whirl" />
                  {o.state === "part" && !lead ? (
                    <span className="m-part">
                      <LayersIcon />
                    </span>
                  ) : (
                    <AiLogo model={o.state === "part" ? lead : o.model} />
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
