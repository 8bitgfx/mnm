// The only file that touches T3 Code's own state. `node swarm/panel/t3/add.mjs <t3code checkout>` copies it in.
import { useAtomValue } from "@effect/atom-react";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { ThreadId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";

import { UsageAccessDialog, type UsageAccessPrompt } from "~/components/usage/UsageAccessDialog";
import { useActiveProjectTarget } from "~/hooks/useActiveProjectTarget";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { terminalEnvironment } from "~/state/terminal";
import { environmentThreadDetails } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { activityOf, type Activity } from "./activity";
import { COMMAND } from "./command";
import { HostContext, openLabs, type Host } from "./host";
import { refreshModels } from "./live";
import { useMediaQuery } from "./media";
import { PanelBody, Rail } from "./PanelBody";
import { clampWidth, PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, useInspectorData, useInspectorUi } from "./store";
import { useLive } from "./useLive";
import "./mnm.css";

const RAIL_WIDTH = 50;

function Resizer() {
  const width = useInspectorUi((s) => s.width);
  const setWidth = useInspectorUi((s) => s.setWidth);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const end = () => {
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowLeft" ? 24 : e.key === "ArrowRight" ? -24 : 0;
    if (!step) return;
    e.preventDefault();
    setWidth(width + step);
  };
  return (
    <div
      className="m-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize"
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuemax={PANEL_MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, width };
      }}
      onPointerMove={(e) => {
        if (drag.current) setWidth(drag.current.width + drag.current.x - e.clientX);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKey}
    />
  );
}

/** Reads T3's own live record of these agents' threads, for as long as it is on screen. */
function Follow({ threads, children }: ComponentProps<NonNullable<Host["Follow"]>>) {
  const environmentId = usePrimaryEnvironmentId();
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

/** MnM's server stops when T3 Code closes, so the panel starts it again, in a terminal of T3 Code that ends by itself. */
function useWake(): (() => void) | undefined {
  const environmentId = usePrimaryEnvironmentId();
  const down = useInspectorData((s) => s.server === "down");
  const open = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const write = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const cwd = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.cwd;
  const tried = useRef(false);
  const ready = environmentId !== null && !!cwd;
  const wake = useCallback(() => {
    const { waking, setWaking } = useInspectorData.getState();
    if (!environmentId || !cwd || waking) return;
    setWaking(true);
    setTimeout(() => setWaking(false), PATIENCE);
    void (async () => {
      const opened = await open({ environmentId, input: { ...TERMINAL, cwd } });
      const typed = opened._tag === "Success" && (await write({ environmentId, input: { ...TERMINAL, data: `${COMMAND}\rexit\r` } }));
      if (!typed || typed._tag !== "Success") setWaking(false);
    })();
  }, [environmentId, cwd, open, write]);
  // Once by itself. After that it is the user's button, so a server that can't start isn't started for ever.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the server when the first connection fails
  useEffect(() => {
    if (!down || !ready || tried.current) return;
    tried.current = true;
    wake();
  }, [down, ready, wake]);
  return ready ? wake : undefined;
}

/** T3 Code's own question whether it may read what is left of an AI. Only the user's click on Allow turns it on. */
function useUsage() {
  const environmentId = usePrimaryEnvironmentId();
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
  const open = useInspectorUi((s) => s.open);
  const width = useInspectorUi((s) => s.width);
  const setOpen = useInspectorUi((s) => s.setOpen);
  // In a small window it floats over the chat instead of squeezing it.
  const narrow = useMediaQuery("(max-width: 1099px)");
  useLive();
  const wake = useWake();
  const { usage, dialog } = useUsage();

  const taken = open && !narrow ? width : RAIL_WIDTH;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells T3's window-pinned buttons how much room the dock takes
  useEffect(() => {
    document.documentElement.style.setProperty("--mnm-dock", `${taken}px`);
  }, [taken]);

  const current = target?.cwd ?? null;
  const host = useMemo<Host>(
    () => ({
      projects: [...new Map(all.map((p) => [p.workspaceRoot, { name: p.title, path: p.workspaceRoot }])).values()],
      current,
      pickFolder: async (from) =>
        (await window.desktopBridge?.pickFolder(from ? { initialPath: from } : undefined)) ?? null,
      Follow,
      openLabs,
      hide: () => setOpen(false),
      ...(wake && { wake }),
      ...(usage && { usage }),
    }),
    [all, current, setOpen, wake, usage],
  );
  return (
    <HostContext value={host}>
      <aside aria-label="Swarm" data-mnm="" className="m-dock" data-open={open || undefined} data-narrow={narrow || undefined} style={{ width: taken }}>
        <div className="m-dock-rail" inert={open}>
          <Rail />
        </div>
        <div className="m-dock-body" inert={!open} style={{ width: clampWidth(width) }}>
          {narrow ? null : <Resizer />}
          <PanelBody />
        </div>
      </aside>
      {dialog}
    </HostContext>
  );
}
