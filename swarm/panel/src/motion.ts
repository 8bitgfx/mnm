import { useEffect, useRef, useState } from "react";

import { useMediaQuery } from "./media";

export const useStill = () => useMediaQuery("(prefers-reduced-motion: reduce)");

/** A number that glides to its new value. */
export function useGlide(target: number, ms = 800): number {
  const still = useStill();
  const [shown, setShown] = useState(target);
  const now = useRef(target);
  useEffect(() => {
    const from = now.current;
    if (still || from === target) {
      now.current = target;
      setShown(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      now.current = from + (target - from) * (1 - (1 - p) ** 4);
      setShown(now.current);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, ms, still]);
  return shown;
}
