import { useEffect } from "react";

/** Runs `start` once on mount; its return value is the cleanup. */
export function useMountEffect(start: () => void | (() => void)) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to an external stream once, on mount
  useEffect(start, []);
}
