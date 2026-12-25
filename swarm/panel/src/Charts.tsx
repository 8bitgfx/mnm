// Small charts drawn in SVG: a pass and fail bar, a strip of rounds, and a few columns for each round. No library.
import type { Outcome } from "./proofs";

export const COLOR: Readonly<Record<Outcome, string>> = { passed: "var(--m-green)", failed: "var(--m-red)", known: "var(--m-orange)", broken: "var(--m-orange)" };
const SAID: Readonly<Record<Outcome, string>> = { passed: "passed", failed: "failed", known: "failed before this work too", broken: "could not run" };

/** How many passed and failed, as one bar. */
export function Bar({ passed, failed }: { passed: number; failed: number }) {
  const all = passed + failed;
  if (!all) return null;
  const w = (passed / all) * 100;
  return (
    <svg className="m-bar" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label={`${passed} passed, ${failed} failed`}>
      <rect width={100} height={6} rx={3} fill="var(--m-fill)" />
      <rect width={w} height={6} rx={3} fill={COLOR.passed} />
      {failed ? <rect x={w} width={100 - w} height={6} rx={3} fill={COLOR.failed} /> : null}
    </svg>
  );
}

/** One square for each round, oldest first, in the colour of how it went. */
export function Strip({ rounds, name = "Round" }: { rounds: ReadonlyArray<Outcome>; name?: string }) {
  const said = rounds.map((r, i) => `${name} ${i + 1} ${SAID[r]}`).join(", ");
  return (
    <svg className="m-strip" width={rounds.length * 14 - 4} height={10} viewBox={`0 0 ${rounds.length * 14 - 4} 10`} role="img" aria-label={said}>
      {rounds.map((r, i) => (
        <rect key={i} x={i * 14} width={10} height={10} rx={2.5} fill={COLOR[r]} />
      ))}
    </svg>
  );
}

/** A column for each round, with how many kinds of check passed (green) and failed (red). */
export function Rounds({ tally }: { tally: ReadonlyArray<{ passed: number; failed: number }> }) {
  const most = Math.max(1, ...tally.map((t) => t.passed + t.failed)), H = 34, W = 22, GAP = 14;
  const said = tally.map((t, i) => `Round ${i + 1}: ${t.passed} passed, ${t.failed} failed`).join(". ");
  return (
    <svg className="m-rounds" width={tally.length * (W + GAP) - GAP} height={H + 16} role="img" aria-label={said}>
      {tally.map((t, i) => {
        const x = i * (W + GAP), good = (t.passed / most) * H, bad = (t.failed / most) * H;
        return (
          <g key={i}>
            <rect x={x} y={H - good - bad} width={W} height={bad} rx={2} fill={COLOR.failed} />
            <rect x={x} y={H - good} width={W} height={good} rx={2} fill={COLOR.passed} />
            <text x={x + W / 2} y={H + 13} textAnchor="middle">
              {i + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
