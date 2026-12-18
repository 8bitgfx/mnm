// What an agent is doing, out of T3 Code's own record of its thread. Pure; only T3Mount.tsx has such records.

/** The part of a thread's record that is read here. */
export interface ThreadRecord {
  readonly turnItems: ReadonlyArray<object & { readonly type: string; readonly status?: string }>;
  readonly providerTurns: ReadonlyArray<{ readonly tokenUsage?: TokenUsage | undefined }>;
}
interface TokenUsage {
  readonly usedTokens: number;
  readonly maxTokens?: number | null | undefined;
  readonly inputTokens?: number | undefined;
  readonly cachedInputTokens?: number | undefined;
  readonly updatedAt: string;
}
export interface Action {
  readonly text: string;
  readonly state: "now" | "done" | "failed";
}
export interface Activity {
  /** What it is doing this moment. Null when it is not at work. */
  readonly now: string | null;
  /** The step of its own to-do list that it is on. */
  readonly objective: string | null;
  /** Its latest tool calls, newest first. */
  readonly actions: ReadonlyArray<Action>;
  readonly context: { readonly used: number; readonly max: number | null } | null;
  /** How much of its latest request came from the provider's cache, 0 to 1. */
  readonly cached: number | null;
}

const short = (v: unknown, max = 90) => {
  const t = (typeof v === "string" ? v : "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const first = (v: unknown) => (Array.isArray(v) ? (v[0] as unknown) : v);

function describe(item: { readonly type: string }): string | null {
  const x = item as Record<string, unknown> & { type: string };
  switch (x.type) {
    case "command_execution":
      return `Running ${short(x.input)}`;
    case "file_change":
      return `Editing ${short(x.fileName)}`;
    case "file_search":
      return x.pattern ? `Searching for ${short(x.pattern)}` : "Searching the files";
    case "web_search":
      return first(x.patterns) ? `Looking up ${short(first(x.patterns))}` : "Searching the web";
    case "dynamic_tool": {
      const input = (x.input ?? {}) as Record<string, unknown>;
      const on = input.file_path ?? input.path ?? input.pattern ?? input.description;
      return `Using ${short(x.toolName, 40) || "a tool"}${typeof on === "string" ? `: ${short(on, 60)}` : ""}`;
    }
    case "subagent":
      return "Working with a helper";
    default:
      return null;
  }
}

const isOpen = (status?: string) => status === "running" || status === "pending";

export function activityOf(thread: ThreadRecord): Activity {
  const items = thread.turnItems;
  const actions = items.flatMap((i): Action[] => {
    const text = describe(i);
    return text ? [{ text, state: isOpen(i.status) ? "now" : i.status === "failed" ? "failed" : "done" }] : [];
  });
  const last = items.findLast((i) => i.type !== "todo_list" && isOpen(i.status));
  const todo = items.findLast((i) => i.type === "todo_list") as { steps?: ReadonlyArray<{ text: string; status: string }> } | undefined;
  const usage = thread.providerTurns
    .flatMap((t) => (t.tokenUsage ? [t.tokenUsage] : []))
    .reduce<TokenUsage | null>((a, b) => (!a || Date.parse(b.updatedAt) >= Date.parse(a.updatedAt) ? b : a), null);
  return {
    now: last ? (describe(last) ?? (last.type === "assistant_message" ? "Writing its answer" : "Thinking")) : null,
    objective: todo?.steps?.find((s) => s.status === "running")?.text ?? null,
    actions: actions.slice(-8).toReversed(),
    context: usage ? { used: usage.usedTokens, max: usage.maxTokens ?? null } : null,
    cached: usage?.inputTokens && usage.cachedInputTokens !== undefined ? Math.min(1, usage.cachedInputTokens / usage.inputTokens) : null,
  };
}

/** 1,234 becomes "1.2k". */
export const tokens = (n: number) =>
  n < 1000 ? String(Math.round(n)) : n < 999_500 ? `${(n / 1000).toFixed(n < 9950 ? 1 : 0)}k` : n < 999_500_000 ? `${(n / 1e6).toFixed(n < 99.5e6 ? 1 : 0)}M` : `${(n / 1e9).toFixed(1)}B`;

/** How full an AI's context is, in plain words. */
export const memoryLine = (context: { used: number; max?: number | null }): string =>
  context.max && context.max > 0
    ? `Its memory is ${Math.min(100, Math.round((context.used / context.max) * 100))}% full.`
    : `It holds ${tokens(context.used)} tokens in memory.`;
