// Where everybody on the stage sits. Pure. In units of a hundredth of the stage's width, with the ring's middle at 50, 50.
import type { Orb } from "./cast";

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}
/** The circle those with a role sit on: talk runs along it. */
export interface Orbit {
  readonly rx: number;
  readonly ry: number;
}
export interface Scene {
  /** The height of the stage, next to a width of 100. */
  readonly tall: number;
  readonly at: ReadonlyMap<string, Place>;
  /** Where a team is too big to show: how many more there are. */
  readonly more: ReadonlyArray<Place & { readonly boss: string; readonly count: number }>;
  readonly orbit: Orbit;
  /** How much room the words under a logo with a role take: its name, and when there is room what it is doing. */
  readonly high: number;
  /** The radius of the progress ring in the middle, out to its outer edge. */
  readonly ring: number;
}

/** The sizes of somebody with a role, of somebody who works for them, and the room a name under a logo needs. */
export const BIG = 11, SMALL = 7, NAME = { wide: 21, lane: 27, high: 5.5 };
/** Few on stage: larger, on a round table, each with a name and a word for what they are doing. */
const ROUND = { r: 35, size: 13, tall: 106, high: 9 };
/** How many fit in the arc behind somebody at a round table. */
const BEHIND = 7;
const TALL = 120, GAP = 7.75, REACH = 44, ELLIPSE = { rx: 31, ry: 40 };

/**
 * A plan's council sits evenly around the table in this order, the Lead on top and the Questioner next to them, as
 * they talk the most. Who joins takes their place in the order, and the others make room.
 */
const ORDER = ["Lead", "Questioner", "Referee", "Reviewer", "Judge", "Harsh test writer", "Scout", "Dispatcher", "Librarian"];
/**
 * A build has many more, so every role has its own seat for the whole run, in hours of a clock, and nobody moves when
 * somebody else joins. The four parts of a build sit towards the corners, where there is the most room for their people.
 */
const BUILD: Record<string, number> = { Lead: 12, Scout: 3, Questioner: 6, Dispatcher: 9, Reviewer: 0.95, Referee: 11.05, "Harsh test writer": 5.05, Judge: 6.95 };
const LANES = [2.1, 8.1, 9.9, 3.9];
/** How many parts of a build have a seat. A run has at most this many. */
export const PARTS = LANES.length;

const on = (hour: number, rx: number, ry: number) => {
  const a = (hour / 6) * Math.PI;
  return { x: 50 + rx * Math.sin(a), y: 50 - ry * Math.cos(a) };
};
const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The little places, on one even grid so a team lines up in rows: outside the table, and free of every seat and the
 * name under it. A seat that is free now may be taken later, so it counts as taken.
 */
function spots(seats: ReadonlyArray<{ hour: number; lane: boolean }>, tall: number) {
  const taken = seats.map((s) => ({ ...on(s.hour, ELLIPSE.rx, ELLIPSE.ry), half: (s.lane ? NAME.lane : NAME.wide) / 2 }));
  const free = (p: { x: number; y: number }) =>
    taken.every((s) => {
      const dx = Math.abs(p.x - s.x), dy = p.y - s.y;
      const logo = dx < (BIG + SMALL) / 2 + 1 && Math.abs(dy) < (BIG + SMALL) / 2 + 1;
      return !logo && !(dx < s.half + SMALL / 2 && dy > 0 && dy < BIG / 2 + NAME.high + SMALL / 2 + 0.5);
    });
  const out: { x: number; y: number }[] = [];
  for (let i = -6; i < 6; i++)
    for (let j = -8; j < 8; j++) {
      const p = { x: 50 + (i + 0.5) * GAP, y: 50 + (j + 0.5) * GAP };
      const inside = ((p.x - 50) / (ELLIPSE.rx + 1)) ** 2 + ((p.y - 50) / (ELLIPSE.ry + 1)) ** 2 < 1;
      if (p.x - SMALL / 2 >= 0.5 && p.x + SMALL / 2 <= 99.5 && Math.abs(p.y - 50) + SMALL / 2 <= tall / 2 - 0.5 && !inside && free(p)) out.push(p);
    }
  return out;
}
const BUILD_SPOTS = spots([...Object.values(BUILD).map((hour) => ({ hour, lane: false })), ...LANES.map((hour) => ({ hour, lane: true }))], TALL);

export const RANK: Record<Orb["state"], number> = { working: 0, retrying: 0, failed: 1, stopped: 1, done: 2, ghost: 3, part: 3, waiting: 3 };

/** Who gets which of the first `room` places: everyone at their own when they fit, else whoever is at work first. Who can keeps their place. */
function settle(team: ReadonlyArray<Orb>, room: number): Map<number, Orb> {
  const out = new Map<number, Orb>();
  if (team.every((o) => o.nth < room)) {
    for (const o of team) out.set(o.nth, o);
    return out;
  }
  const n = room - 1;
  const show = team.toSorted((a, b) => RANK[a.state] - RANK[b.state] || (a.state === "ghost" ? a.nth - b.nth : b.nth - a.nth)).slice(0, n);
  const rest = show.filter((o) => (out.has(o.nth % n) ? true : (out.set(o.nth % n, o), false)));
  for (let i = 0; i < n; i++) if (!out.has(i) && rest.length) out.set(i, rest.shift()!);
  return out;
}

const role = (o: Orb) => o.key.replace(/ \d+$/, "");
const rank = (o: Orb) => {
  const i = ORDER.indexOf(role(o));
  return i < 0 ? ORDER.length : i;
};

export function arrange(orbs: ReadonlyArray<Orb>, mode: "plan" | "build" | "team"): Scene {
  const at = new Map<string, Place>(), more: (Place & { boss: string; count: number })[] = [];
  const bosses = orbs.filter((o) => !o.boss), teams = new Map<string, Orb[]>();
  for (const o of orbs) if (o.boss) teams.set(o.boss, [...(teams.get(o.boss) ?? []), o]);
  // A plan's council is small, so it keeps its round table also when the Lead gets helpers.
  const crowded = mode === "build" && (teams.size > 0 || bosses.some((o) => o.lane !== null) || bosses.length > 8);
  const round = { tall: ROUND.tall, at, more, orbit: { rx: ROUND.r, ry: ROUND.r }, high: ROUND.high, ring: 16.6 };
  // Nobody works for anybody yet: fewer of them, so larger, on a round table.
  const put = (o: Orb, hour: number) => at.set(o.key, crowded ? { ...on(hour, ELLIPSE.rx, ELLIPSE.ry), size: BIG } : { ...on(hour, ROUND.r, ROUND.r), size: ROUND.size });
  if (mode === "team") {
    bosses.forEach((o, i) => put(o, (i / bosses.length) * 12));
    return round;
  }
  /** At a round table, who works for somebody sits in a short arc right behind them, the first in the middle. */
  function behind(boss: string, team: ReadonlyArray<Orb>) {
    const p = at.get(boss);
    if (!p) return;
    const r = ROUND.r + ROUND.size / 2 + SMALL / 2 + 1.2, step = (SMALL + 1) / r, a0 = Math.atan2(p.x - 50, 50 - p.y);
    const places = [...Array(BEHIND).keys()].map((k) => {
      const a = a0 + step * (k % 2 ? (k + 1) / 2 : -k / 2);
      return { x: 50 + r * Math.sin(a), y: 50 - r * Math.cos(a) };
    });
    const shown = settle(team, places.length);
    for (const [i, o] of shown) at.set(o.key, { ...places[i]!, size: SMALL });
    if (shown.size < team.length) more.push({ ...places.at(-1)!, size: SMALL, boss, count: team.length - shown.size });
  }
  const hours = new Map<string, number>();
  if (mode === "plan") {
    // Evenly round the table, in the order of the council; whoever nobody has heard of after them, in the order they came.
    const seated = bosses.map((o, i) => ({ o, i })).toSorted((a, b) => rank(a.o) - rank(b.o) || a.i - b.i);
    seated.forEach(({ o }, i) => hours.set(o.key, (i / seated.length) * 12));
  } else {
    for (const o of bosses) {
      const hour = o.lane === null ? BUILD[role(o)] : LANES[o.lane];
      if (hour !== undefined && ![...hours.values()].includes(hour)) hours.set(o.key, hour);
    }
    // Somebody with a role nobody has heard of takes a seat that is free.
    const left = [...Object.values(BUILD), ...LANES].filter((h) => ![...hours.values()].includes(h)).toReversed();
    for (const o of bosses) if (!hours.has(o.key)) hours.set(o.key, left.shift() ?? 12);
  }
  for (const o of bosses) put(o, hours.get(o.key)!);
  if (!crowded) {
    for (const [boss, team] of teams) behind(boss, team);
    return round;
  }

  // Each little place belongs to the nearest one who has people. A part counts from the start, so its first job moves nobody.
  const grid = BUILD_SPOTS;
  const owners = bosses.filter((o) => teams.has(o.key) || o.lane !== null).map((o) => ({ key: o.key, ...at.get(o.key)! }));
  const mine = new Map<string, { x: number; y: number; d: number }[]>(owners.map((o) => [o.key, []]));
  for (const p of grid) {
    const near = owners.map((o) => ({ key: o.key, d: far(o, p) })).sort((a, b) => a.d - b.d)[0];
    if (near && near.d < REACH) mine.get(near.key)!.push({ ...p, d: near.d });
  }
  for (const [boss, team] of teams) {
    const places = (mine.get(boss) ?? []).sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
    const shown = settle(team, places.length);
    for (const [i, o] of shown) at.set(o.key, { x: places[i]!.x, y: places[i]!.y, size: SMALL });
    const last = places.at(-1);
    if (shown.size < team.length && last) more.push({ x: last.x, y: last.y, size: SMALL, boss, count: team.length - shown.size });
  }
  return { tall: TALL, at, more, orbit: ELLIPSE, high: NAME.high, ring: 15 };
}

/** Where talk from one seat to another runs on the table, as angles in radians, clockwise from the top: it starts at `from` and turns by `turn`. */
export function stretch(a: Place, b: Place, orbit: Orbit): { from: number; turn: number; dir: 1 | -1 } {
  const angle = (p: Place) => Math.atan2((p.x - 50) / orbit.rx, -(p.y - 50) / orbit.ry);
  const a0 = angle(a);
  let turn = angle(b) - a0;
  while (turn <= -Math.PI) turn += 2 * Math.PI;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  // It starts and stops just off the logos.
  const r = (orbit.rx + orbit.ry) / 2, off = (p: Place) => (p.size / 2 + 2) / r, dir = turn < 0 ? -1 : 1;
  const from = a0 + dir * off(a);
  return { from, turn: a0 + turn - dir * off(b) - from, dir };
}

/** The point on the table at angle `t`. */
export const onTable = (t: number, orbit: Orbit) => `${(50 + orbit.rx * Math.sin(t)).toFixed(2)} ${(50 - orbit.ry * Math.cos(t)).toFixed(2)}`;

/** From one seat to another along the table, the short way round, so talk never crosses the ring or anybody's line. */
export function along(a: Place, b: Place, orbit: Orbit) {
  const { from, turn, dir } = stretch(a, b, orbit);
  return `M${onTable(from, orbit)}A${orbit.rx} ${orbit.ry} 0 ${Math.abs(turn) > Math.PI ? 1 : 0} ${dir > 0 ? 1 : 0} ${onTable(from + turn, orbit)}`;
}
