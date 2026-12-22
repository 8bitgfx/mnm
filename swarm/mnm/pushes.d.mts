// Types for pushes.mjs, so the panel's TypeScript can import it.
export const PUSHES: string[];
export const MAX_PUSHES: number;
export const PUSH_LENGTH: number;
export function pushPoints(list?: ReadonlyArray<string>): { from: string; stance: string; push: true; about: string; text: string }[];
