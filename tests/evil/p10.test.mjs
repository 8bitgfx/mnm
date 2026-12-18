// P10: the line between two who talk: where it starts, where it ends and which way it points. Worked out here a second way, from the seats' own angles.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { panel, random } from "./helper.mjs";

let S;
before(async () => { S = (await panel()).seats; });

const ORBITS = [{ rx: 35, ry: 35 }, { rx: 31, ry: 40 }], SUM = 2 * Math.PI;
/** Somebody at `t` along the table: 0 is on top, and it grows clockwise. */
const seat = (o, t, size = 11) => ({ x: 50 + o.rx * Math.sin(t), y: 50 - o.ry * Math.cos(t), size });
const where = (o, p) => Math.atan2((p.x - 50) / o.rx, -(p.y - 50) / o.ry);
const wrap = (t) => { const x = (((t + Math.PI) % SUM) + SUM) % SUM - Math.PI; return x === -Math.PI ? Math.PI : x; };
const near = (a, b, by, about) => assert.ok(Math.abs(a - b) <= by, `${about}: ${a} instead of ${b}`);
const numbers = (d) => d.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g).map(Number);
const room = (o, p) => (p.size / 2 + 2) / ((o.rx + o.ry) / 2);
const degrees = (a, b) => Math.abs(wrap(((a - b) * Math.PI) / 180)) * 180 / Math.PI;

/** Checks the whole cue for somebody at `t` who talks to somebody `turn` further on. */
function look(o, t, turn, sa = 11, sb = 11) {
  const a = seat(o, t, sa), b = seat(o, t + turn, sb), cue = S.talkCue(a, b, o), dir = Math.sign(turn), about = `orbit ${o.rx}/${o.ry}, from ${t.toFixed(3)}, turn ${turn.toFixed(3)}`;
  for (const [p, want] of [[cue.start, t + dir * room(o, a)], [cue.end, t + turn - dir * room(o, b)]]) {
    near(((p.x - 50) / o.rx) ** 2 + ((p.y - 50) / o.ry) ** 2, 1, 0.002, `${about}: on the table`);
    near(wrap(where(o, p) - want), 0, 0.002, `${about}: just off the logo`);
  }
  // The way it points, from two points of the table right next to each other, towards b.
  const at = where(o, cue.end), p = seat(o, at), q = seat(o, at + dir * 1e-5);
  assert.ok(degrees(cue.end.angle, (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI) < 0.3, `${about}: points at ${cue.end.angle}`);
  const n = numbers(cue.d);
  assert.equal(n.length, 9, cue.d);
  near(n[0], cue.start.x, 0.011, about); near(n[1], cue.start.y, 0.011, about); near(n[7], cue.end.x, 0.011, about); near(n[8], cue.end.y, 0.011, about);
  assert.deepEqual([n[2], n[3], n[5], n[6]], [o.rx, o.ry, 0, dir > 0 ? 1 : 0], `${about}: the short way round, in the right direction: ${cue.d}`);
}

// "start and end lying on the ellipse/circle orbit just outside a and b, end.angle pointing tangentially toward b along the shortest path (on both
// round [35, 35] and elliptical [31, 40] orbits, clockwise and counter-clockwise)"
test("P10 from any seat to any other, both ways round, on both tables", () => {
  const next = random(10);
  for (const o of ORBITS) {
    for (let i = 0; i < 500; i++) look(o, wrap(next() * SUM), (next() < 0.5 ? -1 : 1) * (0.6 + next() * (Math.PI - 0.62)), 7 + Math.floor(next() * 7), 7 + Math.floor(next() * 7));
    for (const t of [Math.PI - 0.3, -Math.PI + 0.3, Math.PI, 0]) for (const turn of [0.7, -0.7, 2, -2]) look(o, t, turn); // over the seam at the bottom, where angles jump
  }
  // By hand: from the top a quarter clockwise to the right, the line comes down on them.
  const down = S.talkCue(seat(ORBITS[0], 0), seat(ORBITS[0], Math.PI / 2), ORBITS[0]);
  assert.ok(down.end.angle > 60 && down.end.angle < 90, `${down.end.angle}`);
});

// "gracefully handles very close seats without reversing"; "clamping cleanly to the midpoint if Math.abs(turn) <= off(a) + off(b) so the arc never reverses"
test("P10 two who sit too close for a line get a point between them, never a line backwards", () => {
  for (const o of ORBITS) for (const t of [0, 1, 2.9, Math.PI, -2]) for (const dir of [1, -1]) {
    const both = room(o, { size: 11 }) * 2;
    for (const part of [0.05, 0.5, 0.97]) {
      const a = seat(o, t), b = seat(o, t + dir * both * part), cue = S.talkCue(a, b, o), about = `${o.rx}/${o.ry} at ${t}, ${dir * part}`;
      for (const p of [cue.start, cue.end]) near(wrap(where(o, p) - t - (dir * both * part) / 2), 0, 0.002, `${about}: in the middle`);
      const q = seat(o, t + dir * both * part / 2 + dir * 1e-5), p = seat(o, t + dir * both * part / 2);
      assert.ok(degrees(cue.end.angle, (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI) < 0.5, `${about}: still points at the listener`);
      assert.equal(numbers(cue.d).length, 9, cue.d); assert.equal(numbers(cue.d)[5], 0, "never the long way round");
    }
    look(o, t, dir * both * 1.05); // a little further apart there is a line again, forwards
  }
  for (const o of ORBITS) {
    const p = seat(o, 1), cue = S.talkCue(p, p, o);
    for (const v of [cue.start.x, cue.start.y, cue.end.x, cue.end.y, cue.end.angle]) assert.ok(Number.isFinite(v), "the very same seat");
    assert.doesNotMatch(cue.d, /NaN|undefined|Infinity/);
  }
});

// "Keep existing along(a, b, orbit): string exported and unchanged in behavior." Written down from the version before this work.
test("P10 the old line is drawn as before, and the new one is the same wherever there is room", () => {
  const [round, oval] = ORBITS;
  for (const [o, t, turn, want] of [["round",0,1.5,"M57.44 15.80A35 35 0 0 1 83.59 40.16"],["round",3,0.8,"M47.46 84.91A35 35 0 0 1 34.96 81.60"],["oval",0.4,-2,"M55.82 10.71A31 40 0 0 0 19.51 42.76"],["oval",-3,-1.1,"M52.16 89.90A31 40 0 0 0 71.07 79.35"]]) {
    const got = S.along(seat(o === "round" ? round : oval, t), seat(o === "round" ? round : oval, t + turn), o === "round" ? round : oval);
    assert.equal(got, want);
    numbers(S.talkCue(seat(o === "round" ? round : oval, t), seat(o === "round" ? round : oval, t + turn), o === "round" ? round : oval).d).forEach((v, i) => near(v, numbers(want)[i], 0.011, want));
  }
});
