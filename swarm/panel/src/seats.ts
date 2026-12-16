// Where everybody on the stage sits. Pure. In units of a hundredth of the stage's width, with the ring's middle at 50, 50.
import type { Orb } from "./cast";

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}
export interface Scene {
  /** The height of the stage, next to a width of 100. */
  readonly tall: number;
  readonly at: ReadonlyMap<string, Place>;
  /** Where a team is too big to show: how many more there are. */
  readonly more: ReadonlyArray<Place & { readonly boss: string; readonly count: number }>;
}

/** The sizes of somebody with a role, of somebody who works for them, and the room a name under a logo needs. */
export const BIG = 11, SMALL = 7, NAME = { wide: 21, lane: 27, high: 5.5 };
const TALL = 120, GAP = 7.9, REACH = 36;

/**
 * Every role has its own seat for the whole run, in hours of a clock, so nobody has to move when somebody else joins.
 * The four parts of a build sit towards the corners, where there is the most room for their people.
 */
const PLAN: Record<string, number> = { Lead: 12, Referee: 3, Questioner: 6, Dispatcher: 9, Scout: 7.5, Reviewer: 1.5, Judge: 4.5, "Harsh test writer": 10.5 };
const BUILD: Record<string, number> = { Lead: 12, Scout: 3, Questioner: 6, Dispatcher: 9, Reviewer: 0.95, Referee: 11.05, "Harsh test writer": 5.05, Judge: 6.95 };
const LANES = [2.1, 8.1, 9.9, 3.9];
/** How many parts of a build have a seat. A run has at most this many. */
export const PARTS = LANES.length;

const on = (hour: number, rx: number, ry: number) => {
  const a = (hour / 6) * Math.PI;
  return { x: 50 + rx * Math.sin(a), y: 50 - ry * Math.cos(a) };
};
const seat = (hour: number) => on(hour, 31, 40);
const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** The little places around the outside: one round, and what still fits in the corners. Free of every seat and the name under it, taken or not. */
function spots(hours: ReadonlyArray<number>) {
  const taken = hours.map((h) => ({ ...seat(h), half: (LANES.includes(h) ? NAME.lane : NAME.wide) / 2 }));
  const free = (p: { x: number; y: number }) =>
    taken.every((s) => {
      const dx = Math.abs(p.x - s.x) - SMALL / 2, dy = p.y - s.y;
      const logo = dx < BIG / 2 + 1 && Math.abs(dy) < (BIG + SMALL) / 2 + 1;
      return !logo && !(dx < s.half && dy > 0 && dy < BIG / 2 + NAME.high + SMALL / 2 + 0.5);
    });
  const rx = 45.6, ry = TALL / 2 - 4.2, out: { x: number; y: number }[] = [];
  const add = (p: { x: number; y: number }) => {
    if (free(p) && out.every((q) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) >= GAP - 0.01)) out.push(p);
  };
  // From the sides up and down, the same on both halves.
  for (let h = 0; h <= 3; h += 0.01) for (const hour of [3 - h, 3 + h, 9 + h, 9 - h]) add(on(hour, rx, ry));
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) for (const [sx, sy] of [[1, -1], [1, 1], [-1, 1], [-1, -1]] as const) add({ x: 50 + sx * (rx - i * GAP), y: 50 + sy * (ry - j * GAP) });
  return out;
}
const SPOTS = { plan: spots(Object.values(PLAN)), build: spots([...Object.values(BUILD), ...LANES]) };

export const RANK: Record<Orb["state"], number> = { working: 0, retrying: 0, failed: 1, stopped: 1, done: 2, ghost: 3, part: 3 };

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

export function arrange(orbs: ReadonlyArray<Orb>, mode: "plan" | "build" | "team"): Scene {
  const at = new Map<string, Place>(), more: (Place & { boss: string; count: number })[] = [];
  const bosses = orbs.filter((o) => !o.boss), teams = new Map<string, Orb[]>();
  for (const o of orbs) if (o.boss) teams.set(o.boss, [...(teams.get(o.boss) ?? []), o]);
  const crowded = teams.size > 0 || bosses.some((o) => o.lane !== null) || bosses.length > 8;
  // Nobody works for anybody yet: fewer of them, so larger, on a plain circle.
  const put = (o: Orb, hour: number) => at.set(o.key, crowded ? { ...seat(hour), size: BIG } : { ...on(hour, 36, 36), size: 14 });
  if (mode === "team") {
    bosses.forEach((o, i) => put(o, (i / bosses.length) * 12));
    return { tall: 100, at, more };
  }
  const own = mode === "plan" ? PLAN : BUILD, hours = new Map<string, number>();
  for (const o of bosses) {
    const hour = o.lane === null ? own[o.key.replace(/ \d+$/, "")] : LANES[o.lane];
    if (hour !== undefined && ![...hours.values()].includes(hour)) hours.set(o.key, hour);
  }
  // Somebody with a role nobody has heard of takes a seat that is free.
  const left = [...Object.values(own), ...(mode === "build" ? LANES : [])].filter((h) => ![...hours.values()].includes(h)).toReversed();
  for (const o of bosses) if (!hours.has(o.key)) hours.set(o.key, left.shift() ?? 12);
  for (const o of bosses) put(o, hours.get(o.key)!);

  // Each little place belongs to the nearest one who has people. A part counts from the start, so its first job moves nobody.
  const owners = bosses.filter((o) => teams.has(o.key) || o.lane !== null).map((o) => ({ key: o.key, ...at.get(o.key)! }));
  const mine = new Map<string, { x: number; y: number; d: number }[]>(owners.map((o) => [o.key, []]));
  for (const p of SPOTS[mode]) {
    const near = owners.map((o) => ({ key: o.key, d: far(o, p) })).sort((a, b) => a.d - b.d)[0];
    if (near && near.d < REACH) mine.get(near.key)!.push({ ...p, d: near.d });
  }
  for (const [boss, team] of teams) {
    const places = (mine.get(boss) ?? []).sort((a, b) => a.d - b.d);
    const shown = settle(team, places.length);
    for (const [i, o] of shown) at.set(o.key, { x: places[i]!.x, y: places[i]!.y, size: SMALL });
    const last = places.at(-1);
    if (shown.size < team.length && last) more.push({ x: last.x, y: last.y, size: SMALL, boss, count: team.length - shown.size });
  }
  return { tall: crowded ? TALL : 100, at, more };
}
