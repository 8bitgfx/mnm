// Saves settings for every run. Used by Settings and by the first-run screen.
import { useState } from "react";

import { api } from "./api";
import { refreshModels } from "./live";
import { useInspectorData, useInspectorUi } from "./store";
import type { SwarmConfig } from "./types";

// Saves go out one at a time, so a slow one can't overwrite a newer one.
let queue: Promise<unknown> = Promise.resolve();
let unsaved = 0;

export type DeepPartial<T> = T extends ReadonlyArray<unknown> ? T : T extends object ? { readonly [K in keyof T]?: DeepPartial<T[K]> } : T;
export function mergeConfig<T>(old: T, change: DeepPartial<T>): T {
  if (Array.isArray(change) || change === null || typeof change !== "object") return change as T;
  const out = { ...old } as Record<string, unknown>;
  for (const [k, v] of Object.entries(change)) out[k] = mergeConfig(out[k], v as never);
  return out as T;
}

export function useSave(config: SwarmConfig) {
  const base = useInspectorUi((s) => s.baseUrl);
  const setConfig = useInspectorData((s) => s.setConfig);
  const [failed, setFailed] = useState(false);

  const save = (partial: DeepPartial<SwarmConfig>) => {
    // Show it at once; the answer from the server has the last word.
    setConfig(mergeConfig<SwarmConfig>(config, partial));
    // From now on these are the user's own, and no longer our defaults.
    const { firstRun, setFirstRun } = useInspectorData.getState();
    const keys = [...Object.keys(partial), ...Object.keys(partial.roles ?? {}).map((r) => `roles.${r}`)];
    if (firstRun) setFirstRun({ ...firstRun, set: [...new Set([...firstRun.set, ...keys])] });
    unsaved++;
    queue = queue.then(async () => {
      try {
        const saved = await api.saveConfig(base, partial);
        unsaved--;
        setFailed(false);
        // A newer tap is still on its way: don't flick back to this older state.
        if (unsaved) return;
        setConfig(saved);
        await refreshModels();
      } catch {
        unsaved--;
        setFailed(true);
        // Never show a setting that isn't kept.
        await refreshModels().catch(() => setConfig(config));
      }
    });
  };
  return { save, failed };
}
