// The progress in the middle of the stage: one piece of the ring for each step, filled as it gets done, and in words what is going on. Drawn in a 100 by 100 box.

import type { Milestone, Progress } from "./milestones";
import { Mark } from "./ui";

const WIDTH = 2.2;
const DOING: Record<Milestone["part"], string> = { plan: "Planning", build: "Building", check: "Checking" };

const point = (R: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(50 + R * Math.cos(a)).toFixed(3)} ${(50 + R * Math.sin(a)).toFixed(3)}`;
};
const arc = (R: number, from: number, to: number) => `M${point(R, from)}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${point(R, to)}`;

/** What the run is doing now, in one word, for under the count. */
export function doingNow(steps: ReadonlyArray<Milestone>, mood: string): string {
  if (mood === "rest") return "Paused";
  const now = steps.find((s) => s.state === "now");
  if (now) return DOING[now.part];
  if (mood === "done") return steps.some((s) => s.state === "failed") ? "Ended" : "Finished";
  return steps.some((s) => s.state === "failed") ? "Stopped" : "";
}

/**
 * Steps that are done, of those that are known, as one ring. No percentage: nobody knows how long research takes.
 * In the middle only "4 of 12": the rest is in Details.
 */
export function Dial({ steps, value, counted, size }: { steps: ReadonlyArray<Milestone>; value: Progress; counted: boolean; size: number; mood?: string }) {
  const R = size - WIDTH / 2;
  const n = counted ? steps.length : 0;
  // A small gap between the pieces, smaller when there are many. One step alone still leaves the arc its two ends.
  const turn = 360 / Math.max(1, n), gap = Math.min(3, turn / 4);
  return (
    <g className="m-dial" strokeWidth={WIDTH}>
      {n ? steps.map((s, i) => <path key={i} className="m-seg" data-state={s.state} d={arc(R, i * turn + gap / 2, (i + 1) * turn - gap / 2)} />) : <circle className="m-seg" cx={50} cy={50} r={R} />}
      <Mark on={!counted} />
      {counted ? (
        <text className="m-total" x={50} y={51.5}>
          {value.done}
          <tspan className="m-of"> of {value.total}</tspan>
          <tspan className="m-steps" x={50} dy={5.5}>steps</tspan>
        </text>
      ) : null}
    </g>
  );
}
