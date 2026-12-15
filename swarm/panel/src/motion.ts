import { useMediaQuery } from "./media";

/** True when the user asked their computer for less movement. */
export const useStill = () => useMediaQuery("(prefers-reduced-motion: reduce)");
