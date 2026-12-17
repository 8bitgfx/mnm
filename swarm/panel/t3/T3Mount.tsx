// The only file that touches T3 Code's own state. `node swarm/panel/t3/add.mjs <t3code checkout>` copies it in.
import { useAtomValue } from "@effect/atom-react";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useShallow } from "zustand/react/shallow";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";

import { UsageAccessDialog, type UsageAccessPrompt } from "~/components/usage/UsageAccessDialog";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useActiveProjectTarget } from "~/hooks/useActiveProjectTarget";
import { useProjects } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { terminalEnvironment } from "~/state/terminal";
import { environmentThreadDetails } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { activityOf, type Activity } from "./activity";
import { COMMAND } from "./command";
import { Dock } from "./Dock";
import { HostContext, openLabs, restIn, type Host } from "./host";
import { refreshModels } from "./live";
import { useInspectorData, useInspectorUi } from "./store";
import { useLive } from "./useLive";
import "./mnm.css";

/** The computer whose MnM is on screen. */
function useComputer(): EnvironmentId | null {
  const here = usePrimaryEnvironmentId();
  const { away, computer } = useInspectorUi(useShallow(({ away, computer }) => ({ away, computer })));
  return away && computer ? EnvironmentId.make(computer) : here;
}

/** Reads T3's own live record of these agents' threads, for as long as it is on screen. */
function Follow({ threads, children }: ComponentProps<NonNullable<Host["Follow"]>>) {
  const environmentId = useComputer();
  const ids = threads.join("\n");
  const atom = useMemo(
    () =>
      Atom.make((get) => {
        const now = new Map<string, Activity>();
        if (!environmentId) return now;
        for (const id of ids.split("\n").filter(Boolean)) {
          const thread = get(environmentThreadDetails.quietThreadAtom({ environmentId, threadId: ThreadId.make(id) }));
          if (thread) now.set(id, activityOf(thread.projection));
        }
        return now;
      }),
    [environmentId, ids],
  );
  return children(useAtomValue(atom));
}

const TERMINAL = { threadId: ThreadId.make("mnm-server"), terminalId: "mnm-server" };
/** How long the server gets to answer before we say that it isn't running. */
const PATIENCE = 20000;
/** The same on another computer: only where MnM is installed, and wherever its home folder is. Works in PowerShell, bash and zsh. */
const THERE = `node "$HOME/.mnm/app/swarm/cli.mjs" ui --background`;

/** MnM's server stops when T3 Code closes, so the panel starts it again, in a terminal of T3 Code that ends by itself. */
function useWake(): (() => void) | undefined {
  const environmentId = useComputer();
  const down = useInspectorData((s) => s.server === "down");
  const open = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const write = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const cwd = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.cwd;
  const waking = useInspectorData((s) => s.waking);
  const away = useInspectorUi((s) => s.away);
  const tries = useRef(0);
  const ready = environmentId !== null && !!cwd;
  const wake = useCallback(() => {
    const { waking, setWaking } = useInspectorData.getState();
    if (!environmentId || !cwd || waking) return;
    setWaking(true);
    setTimeout(() => setWaking(false), PATIENCE);
    void (async () => {
      const opened = await open({ environmentId, input: { ...TERMINAL, cwd } });
      const typed = opened._tag === "Success" && (await write({ environmentId, input: { ...TERMINAL, data: `${away ? THERE : COMMAND}\rexit\r` } }));
      if (!typed || typed._tag !== "Success") setWaking(false);
    })();
  }, [environmentId, cwd, away, open, write]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the server whenever it is gone, also later on
  useEffect(() => {
    if (!down) tries.current = 0;
    if (!down || !ready || waking) return;
    const timer = setTimeout(() => {
      tries.current += 1;
      wake();
    }, restIn(tries.current));
    return () => clearTimeout(timer);
  }, [down, ready, waking, wake]);
  return ready ? wake : undefined;
}

/** T3 Code's own question whether it may read what is left of an AI. Only the user's click on Allow turns it on. */
function useUsage() {
  const environmentId = useComputer();
  const providers = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.providers;
  // Kept while the window is open, so an AI doesn't drop out of it halfway through saving.
  const [asking, setAsking] = useState<readonly UsageAccessPrompt[] | null>(null);
  const usage = useMemo<Host["usage"]>(() => {
    const open = (providers ?? []).filter((p) => p.enabled && p.usageLimits?.needsUsageAccess);
    if (!environmentId || !open.length) return undefined;
    return {
      names: open.map((p) => resolveProviderInstanceDisplayName(p)).join(" and "),
      ask: () => setAsking(open.map((p) => ({ environmentId, environmentLabel: "", instanceId: p.instanceId, driver: p.driver }))),
    };
  }, [environmentId, providers]);
  const close = () => {
    setAsking(null);
    // T3 needs a moment to look.
    for (const ms of [3000, 12000, 40000]) setTimeout(() => void refreshModels().catch(() => {}), ms);
  };
  return { usage, dialog: asking ? <UsageAccessDialog prompts={asking} onOpenChange={(open) => !open && close()} /> : null };
}

/** The swarm panel, docked on the right of T3 Code's window next to every chat. */
export function SwarmInspectorMount() {
  const target = useActiveProjectTarget();
  const all = useProjects();
  const away = useInspectorUi((s) => s.away);
  const computer = useComputer();
  const setOpen = useInspectorUi((s) => s.setOpen);
  useLive();
  const wake = useWake();
  const { usage, dialog } = useUsage();
  // The same map until a computer changes, so the panel isn't drawn again for nothing.
  const { presentationById } = useEnvironments();

  const current = target && target.environmentId === computer ? target.cwd : null;
  const thread = target?.threadRef;
  const host = useMemo<Host>(
    () => ({
      projects: [...new Map(all.filter((p) => p.environmentId === computer).map((p) => [p.workspaceRoot, { name: p.title, path: p.workspaceRoot }])).values()],
      current,
      ...(!away && {
        pickFolder: async (from: string | null) =>
          (await window.desktopBridge?.pickFolder(from ? { initialPath: from } : undefined)) ?? null,
      }),
      Follow,
      openLabs,
      hide: () => setOpen(false),
      say: (text) => {
        if (!thread) return false;
        const { getComposerDraft, setPrompt } = useComposerDraftStore.getState();
        // What is typed there already stays.
        setPrompt(thread, [getComposerDraft(thread)?.prompt.trim(), text].filter(Boolean).join("\n\n"));
        return true;
      },
      ...(wake && { wake }),
      ...(usage && { usage }),
      computerName: (id) => presentationById.get(EnvironmentId.make(id))?.entry.target.label || undefined,
    }),
    [all, away, computer, current, thread, setOpen, wake, usage, presentationById],
  );
  return (
    <HostContext value={host}>
      <Dock />
      {dialog}
    </HostContext>
  );
}
