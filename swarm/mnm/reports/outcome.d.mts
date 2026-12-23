// Types for outcome.mjs, so the panel's TypeScript can import it.
export type AskedStatus = "supported" | "mixed" | "failed";
export interface Lead {
  readonly finding: string; readonly scope: string; readonly effect: string;
  readonly strength: "established" | "suggestive" | "thin"; readonly verifyNext: string; readonly failure?: string;
}
export function splitFirst(text: unknown): { first: string; rest: string };
export function needsLeadHeadline(askedStatus?: AskedStatus, bestLead?: Lead): bestLead is Lead;
export function formatLead(bestLead: Lead): string;
export function leadHeadline(askedStatus: AskedStatus | undefined, bestLead: Lead, failure?: string): string;
export function withLead(text: string | null | undefined, askedStatus?: AskedStatus, bestLead?: Lead, primary?: string): string;
export function outcomeOf(end: unknown, work?: unknown): Record<string, unknown>;
export function finalizeSimple<T extends { answer: string }>(value: T, outcome?: unknown): T;
