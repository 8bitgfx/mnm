import { createContext, useContext, type ComponentType, type ReactNode } from "react";

import type { Activity } from "./activity";

export interface Project {
  readonly name: string;
  readonly path: string;
}

/** What the place the panel lives in can do: T3 Code itself, or a plain browser page. */
export interface Host {
  readonly projects: ReadonlyArray<Project>;
  /** The project the user is looking at. */
  readonly current: string | null;
  /** Opens this computer's own folder window. Null when the user cancels. Not there when the projects are on another computer. */
  readonly pickFolder?: (from: string | null) => Promise<string | null>;
  /** Follows T3 threads while it is on screen. Only there inside T3 Code. */
  readonly Follow?: ComponentType<{ threads: ReadonlyArray<string>; children: (now: ReadonlyMap<string, Activity>) => ReactNode }>;
  readonly hide?: () => void;
  /** Adds words to what is typed in the chat on screen, and sends nothing. False when no chat is open. Only there inside T3 Code. */
  readonly say?: (text: string) => boolean;
  /** Takes the user to T3 Code's own switch for Workflows. Only there inside T3 Code. */
  readonly openLabs?: () => void;
  /** Starts MnM's server. Only T3 Code can do that; a browser page can't. */
  readonly wake?: () => void;
  /** Opens T3 Code's own question about reading what is left of these AIs. Only there when some are unanswered. */
  readonly usage?: { readonly names: string; readonly ask: () => void };
  /** What T3 Code calls another computer, by its id. Only there inside T3 Code. */
  readonly computerName?: (id: string) => string | undefined;
}

const None: Host = { projects: [], current: null };
export const HostContext = createContext<Host>(None);
export const useHost = () => useContext(HostContext);

/** How long to wait before MnM's server is started again by itself: at once, then less and less often, but it never gives up. */
export const restIn = (tries: number) => (tries ? Math.min(300000, 15000 * 2 ** (tries - 1)) : 0);

/** T3 Code's window keeps its page in the hash, and scrolls to the setting named after the second #. */
export const openLabs = () => {
  location.hash = "#/settings/labs#workflows-beta";
};

/** The same, for the AIs. Each has its own switch for Usage access there. */
export const openProviders = () => {
  location.hash = "#/settings/providers";
};

/** One folder can be written in two ways on Windows: git says C:/a, the folder window C:\a. */
const place = (p: string | null) => (p && /^[a-z]:/i.test(p) ? p.replaceAll("\\", "/").toLowerCase() : p);
export const sameFolder = (a: string | null, b: string | null) => place(a) === place(b);

export const folderName = (p: string) => p.split(/[\\/]/).findLast(Boolean) ?? p;
