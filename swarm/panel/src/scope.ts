// Which jobs the tabs and the history show: every job, the chat's project folder, or only the chat's own. No components here.
import { useSyncExternalStore } from "react";

import { sameFolder } from "./host";

export type Scope = "everywhere" | "folder" | "chat";

/** The three choices, in the words the first-run screen and Settings use. */
export const SCOPES: ReadonlyArray<{ value: Scope; name: string; says: string }> = [
  { value: "everywhere", name: "Everywhere", says: "Every job, in every chat. Switch between them anywhere." },
  { value: "folder", name: "This project", says: "The jobs of the project folder of the chat on screen." },
  { value: "chat", name: "This chat", says: "Only the jobs started from the chat on screen." },
];

/** A store saved before there were three choices had one switch: on meant the chat's project. */
export const scopeOf = (saved: { scope?: unknown; perChat?: unknown } | undefined): Scope =>
  SCOPES.some((s) => s.value === saved?.scope) ? (saved!.scope as Scope) : saved?.perChat === true ? "folder" : "everywhere";

/** T3 Code's address for a chat is #/<computer>/<chat>. null on every other page. */
export function threadIn(hash: string): string | null {
  const [, computer, thread] = /^#\/(?:threads\/)?([^/?#]+)\/([^/?#]+)/.exec(hash) ?? [];
  return computer && thread && !["settings", "draft", "projects", "linked", "pair", "connect"].includes(computer) ? decodeURIComponent(thread) : null;
}

interface Placed {
  readonly project?: string | null;
  readonly thread?: string | null;
}

/**
 * Whether a job belongs on screen. `project` is the chat's folder, `thread` the chat itself.
 * "chat": the jobs that chat's agent started. A job started from the panel has no chat, so it counts for the chats of its project:
 * that is where it was started from. With no chat on screen it is the same as "folder".
 */
export function inScope(scope: Scope, job: Placed, project: string | null, thread: string | null): boolean {
  if (scope === "everywhere" || (!project && !thread)) return true;
  const ofFolder = !project || sameFolder(job.project ?? null, project);
  if (scope === "folder" || !thread) return ofFolder;
  return job.thread ? job.thread === thread : ofFolder;
}

// T3 Code doesn't say when its page changes, so this looks now and then, as computer.ts does.
const listen = (changed: () => void) => {
  addEventListener("hashchange", changed);
  const timer = setInterval(changed, 1000);
  return () => {
    removeEventListener("hashchange", changed);
    clearInterval(timer);
  };
};
/** The chat on screen, or null. */
export const useThread = () => useSyncExternalStore(listen, () => threadIn(location.hash), () => null);
