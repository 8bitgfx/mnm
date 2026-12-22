// Where everybody on the stage sits. Pure. In hundredths of the stage's width, with the table's middle at 50, 50.
import type { Orb, Talk } from "./cast";

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}
/** The circle those with a role sit on: talk runs along it. Always round, so rx and ry are the same. */
export interface Orbit {
  readonly rx: number;
  readonly ry: number;
}
export interface Scene {
  /** The height of the stage, next to a width of 100. */
  readonly tall: number;
  /** How far down the stage the table's middle is. */
  readonly top: number;
  readonly at: ReadonlyMap<string, Place>;
  /** Where a team is too big to show: how many more there are. */
  readonly more: ReadonlyArray<Place & { readonly boss: string; readonly count: number }>;
  readonly orbit: Orbit;
  /** How wide the name under a seat may be. */
  readonly wide: number;
  /** The radius of the progress dial in the middle, out to its outer edge. */
  readonly ring: number;
}

/**
 * Under each seat, from the top: the logo, the name, and one row with the people who work for this one. Nothing
 * else goes under a seat, so names never run into each other or into the dial.
 */
export const GAP = 0.6, NAME_HIGH = 4.4, SMALL = 6;
/** How many circles fit in a team's row. When there are more, the last one says "+n". */
export const CREW = 4;
/** How far apart the little logos in a row are: they barely overlap, so each face can be seen. */
export const STEP = SMALL - 0.4;
const DIAL = 14;
/** How many parts of a build have a seat of their own. A run has at most this many. */
export const PARTS = 4;

/** The seat sizes for this many people with a role. More of them: a bigger table with smaller logos and names. */
export function sizes(n: number) {
  const roomy = n <= 8;
  const r = roomy ? 35 : 40, big = n <= 6 ? 13 : roomy ? 12 : 9;
  const chord = n < 2 ? 100 : 2 * r * Math.sin(Math.PI / n);
  // A name at the side of the table stays inside the stage.
  return { r, big, wide: Math.min(26, 2 * (49.5 - r), roomy ? chord - 1.5 : chord - 5) };
}
/** From the middle of a logo to the middle of its team's row. */
export const crewDrop = (big: number) => big / 2 + GAP + NAME_HIGH + GAP + SMALL / 2;

/**
 * Who sits where, going round from the top. The Lead is always on top; in a plan the Questioner next to them, as they
 * talk the most. In a build the parts come right after the Lead, as they have the most people. Who joins takes their
 * place in this order, and the others make room.
 */
const PLAN = ["Lead", "Questioner", "Aristotle", "Wildcard", "Checker", "Referee", "Reviewer", "Judge", "Harsh test writer", "Helper", "Scout", "Dispatcher", "Librarian"];
const BUILD = ["Lead", "part 0", "part 1", "Questioner", "Wildcard", "Helper", "Scout", "Dispatcher", "part 2", "part 3", "Checker", "Reviewer", "Harsh test writer", "Referee", "Judge", "Librarian"];

export const RANK: Record<Orb["state"], number> = { working: 0, retrying: 0, failed: 1, stopped: 1, done: 2, ghost: 3, part: 3, waiting: 3 };

/** Who of a team is shown in its row: who is at work first, then who failed, then the rest. Who can keeps their place. */
function settle(team: ReadonlyArray<Orb>, room: number): Orb[] {
  if (team.length <= room) return team.toSorted((a, b) => a.nth - b.nth);
  return team
    .toSorted((a, b) => RANK[a.state] - RANK[b.state] || (a.state === "ghost" ? a.nth - b.nth : b.nth - a.nth))
    .slice(0, room - 1)
    .toSorted((a, b) => a.nth - b.nth);
}

const role = (o: Orb) => o.key.replace(/ \d+$/, "");
const rankIn = (order: ReadonlyArray<string>) => (o: Orb) => {
  const i = order.indexOf(o.lane !== null ? `part ${o.lane}` : role(o));
  return i < 0 ? order.length : i;
};

export function arrange(orbs: ReadonlyArray<Orb>, mode: "plan" | "build" | "team"): Scene {
  const at = new Map<string, Place>(), more: (Place & { boss: string; count: number })[] = [];
  const bosses = orbs.filter((o) => !o.boss), teams = new Map<string, Orb[]>();
  for (const o of orbs) if (o.boss) teams.set(o.boss, [...(teams.get(o.boss) ?? []), o]);
  const n = Math.max(1, bosses.length);
  const { r, big, wide } = sizes(n);
  // As many circles as fit under the name, at most CREW.
  const room = Math.min(CREW, Math.floor((wide - SMALL) / STEP + 1e-9) + 1);
  // Evenly round the table, in the order of their roles; whoever nobody has heard of after them, in the order they came.
  const rank = rankIn(mode === "build" ? BUILD : PLAN);
  const seated = mode === "team" ? bosses : bosses.map((o, i) => ({ o, i })).toSorted((a, b) => rank(a.o) - rank(b.o) || a.i - b.i).map(({ o }) => o);
  seated.forEach((o, i) => {
    const a = (i / n) * 2 * Math.PI;
    const p = { x: 50 + r * Math.sin(a), y: 50 - r * Math.cos(a), size: big };
    at.set(o.key, p);
    // The team sits in one row right under its boss's name.
    const team = teams.get(o.key);
    if (!team?.length) return;
    const shown = settle(team, room), count = team.length - shown.length, circles = shown.length + (count ? 1 : 0);
    const y = p.y + crewDrop(big), x = (k: number) => p.x + (k - (circles - 1) / 2) * STEP;
    shown.forEach((w, k) => at.set(w.key, { x: x(k), y, size: SMALL }));
    if (count) more.push({ x: x(circles - 1), y, size: SMALL, boss: o.key, count });
  });
  // The same frame for the same seats, so the stage keeps its height while people come and go; room for team rows only once there are teams.
  const rows = seated.some((o) => teams.get(o.key)?.length);
  const above = r + big / 2 + 1, below = r + (rows ? crewDrop(big) + SMALL / 2 : big / 2 + GAP + NAME_HIGH) + 1;
  return { tall: above + below, top: above, at, more, orbit: { rx: r, ry: r }, wide, ring: DIAL };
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

/** From one seat to another along the table, the short way round, so talk never crosses the dial or anybody's line. */
export function along(a: Place, b: Place, orbit: Orbit) {
  const { from, turn, dir } = stretch(a, b, orbit);
  return `M${onTable(from, orbit)}A${orbit.rx} ${orbit.ry} 0 ${Math.abs(turn) > Math.PI ? 1 : 0} ${dir > 0 ? 1 : 0} ${onTable(from + turn, orbit)}`;
}

/** What a seat covers of the table: a circle round its logo, or the box of its name or row. */
export type Hole = { readonly x: number; readonly y: number; readonly r: number } | { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
/** Pieces of the table shorter than this would only be stray dashes beside a seat or a name. */
const PIECE = 6;

/** The table as the pieces that show between the seats. */
export function table(holes: ReadonlyArray<Hole>, orbit: Orbit): string {
  const STEPS = 720, turn = (2 * Math.PI) / STEPS;
  const hidden = Array.from({ length: STEPS }, (_, i) => {
    const x = 50 + orbit.rx * Math.sin(i * turn), y = 50 - orbit.ry * Math.cos(i * turn);
    return holes.some((h) => ("r" in h ? Math.hypot(x - h.x, y - h.y) <= h.r : x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h));
  });
  const from = hidden.indexOf(true);
  const piece = (a: number, b: number) => `M${onTable(a * turn, orbit)}A${orbit.rx} ${orbit.ry} 0 ${(b - a) * turn > Math.PI ? 1 : 0} 1 ${onTable(b * turn, orbit)}`;
  if (from < 0) return piece(0, STEPS / 2) + piece(STEPS / 2, STEPS);
  let out = "", start = -1;
  // Once round, from a hidden point to the same one.
  for (let i = from; i <= from + STEPS; i++) {
    if (!hidden[i % STEPS]) start = start < 0 ? i : start;
    else if (start >= 0) {
      if ((i - 1 - start) * turn * orbit.rx >= PIECE) out += piece(start, i - 1);
      start = -1;
    }
  }
  return out;
}

/** Who takes part in a talk: the one who spoke breathes softly, the one who thinks about it has a faint ring. Nobody else. */
export function voice(key: string, talk: Talk | null | undefined): "speaks" | "hears" | undefined {
  if (!talk || talk.from === talk.to) return undefined;
  return key === talk.from ? "speaks" : key === talk.to ? "hears" : undefined;
}

/** When the talk moves on, the line that was there fades out while the new one fades in. The one to fade, if any. */
export function handOver(was: Talk | null | undefined, now: Talk | null | undefined): Talk | null {
  if (!was) return null;
  return now && now.from === was.from && now.to === was.to ? null : was;
}
