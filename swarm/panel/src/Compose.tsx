import { ChevronsUpDownIcon, FolderIcon, PlusIcon, SlidersHorizontalIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { api } from "./api";
import { folderName, useHost } from "./host";
import { refreshRuns, showRun } from "./live";
import { isRunning } from "./reducer";
import { Segment } from "./Choices";
import { change, changesLabel, modeOf, MODES } from "./options";
import { AT_ONCE, NEW_JOB, useInspectorData, useInspectorUi } from "./store";

/** Starts a job, or stops the one on screen. Not a chat: that is T3's own box, and a tap on an AI talks to that AI. */
export function Compose(props: { runId: string | null; onChooseProject: () => void; onSettings: () => void }) {
  const { runId, onChooseProject } = props;
  const options = useInspectorUi((s) => s.options);
  const setOptions = useInspectorUi((s) => s.setOptions);
  const base = useInspectorUi((s) => s.baseUrl);
  const chosen = useInspectorUi((s) => s.project);
  const up = useInspectorData((s) => s.server === "up");
  const run = useInspectorData((s) => s.run);
  const going = useInspectorData((s) => s.runs.filter((r) => !r.endedAt).length);
  const mode = modeOf(options, useInspectorData((s) => s.config));
  const host = useHost();
  const goal = useInspectorUi((s) => s.goal);
  const setGoal = useInspectorUi((s) => s.setGoal);
  const leaveTour = useInspectorUi((s) => s.leaveTour);
  const [busy, setBusy] = useState(false);
  // The run it was asked about, so switching jobs never carries a "stop" over.
  const [sureOf, setSureOf] = useState<string | null>(null);
  const sure = sureOf !== null && sureOf === runId;
  const [error, setError] = useState<string | null>(null);
  const running = isRunning(run) && runId !== null;
  const project = running ? run.project : (chosen ?? host.current);

  const attempt = async (job: () => Promise<unknown>, oops: string) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      return true;
    } catch (e) {
      const off = e instanceof Error && /workflow/i.test(e.message);
      const nobody = e instanceof Error && /^None of the AIs/.test(e.message);
      setError(nobody ? "The AIs you picked can't work right now. Pick more in Settings, under Next run only." : off ? "Turn on Workflows first, in T3's Settings under Labs." : oops);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const start = async () => {
    if (!up || busy || !goal.trim()) return;
    if (!project) return onChooseProject();
    const ok = await attempt(
      () => api.start(base, project, goal.trim(), { ...options, mode }),
      "Couldn't start. Is this folder a git project?",
    );
    if (!ok) return;
    setGoal("");
    leaveTour();
    setOptions({}); // they were for this run only
    showRun(null);
    await refreshRuns().catch(() => {});
  };
  const stop = async () => {
    if (!runId) return;
    if (!sure) return setSureOf(runId);
    await attempt(() => api.cancel(base, runId), "Couldn't stop it. Try again.");
    setSureOf(null);
  };

  return (
    <form
      className="m-compose"
      onSubmit={(e) => {
        e.preventDefault();
        void (running ? stop() : start());
      }}
    >
      {error ? (
        <p role="alert" className="m-toast">
          {error}
        </p>
      ) : null}
      {running ? null : (
        <div className="m-new">
          <span>New job</span>
          <Segment label="Kind of job" choices={MODES.map(({ name, value }) => ({ name, value }))} at={MODES.findIndex((m) => m.value === mode)} onPick={(m) => setOptions(change(options, { mode: m }))} />
        </div>
      )}
      <div className="m-tools">
      <button type="button" className="m-folder" disabled={running} onClick={onChooseProject}>
        <FolderIcon aria-hidden />
        <span className="m-one">{project ? folderName(project) : "Choose a project"}</span>
        {running ? null : <ChevronsUpDownIcon aria-hidden />}
      </button>
      {running ? (
        going < AT_ONCE ? (
          <button type="button" className="m-folder" onClick={() => showRun(NEW_JOB)}>
            <PlusIcon aria-hidden />
            <span className="m-one">Another job</span>
          </button>
        ) : null
      ) : (
        <button type="button" className="m-folder" disabled={!up} aria-label={`Settings for the next run: ${changesLabel(options)}`} onClick={props.onSettings}>
          <SlidersHorizontalIcon aria-hidden />
          <span className="m-one">{changesLabel(options)}</span>
        </button>
      )}
      </div>
      <div className="m-box">
        {running ? (
          <p className="m-one" title={run.goal ?? undefined}>
            {sure ? "Stop the team?" : run.goal}
          </p>
        ) : (
          <textarea
            rows={1}
            aria-label={mode === "plan" ? "What should they decide or find out?" : "What should they build?"}
            placeholder={mode === "plan" ? "What should they find out?" : "What should they build?"}
            value={goal}
            onChange={(e) => {
              setGoal(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              void start();
            }}
          />
        )}
        {running && sure ? (
          <button type="button" className="m-done" onClick={() => setSureOf(null)}>
            Keep going
          </button>
        ) : null}
        <button
          type="submit"
          className={running ? "m-send stop" : "m-send word"}
          aria-label={running ? (sure ? "Yes, stop" : "Stop") : "Start"}
          disabled={busy || (!running && (!up || !goal.trim()))}
        >
          {running ? <SquareIcon fill="currentColor" style={{ width: 13 }} /> : mode === "plan" ? "Ask" : "Build"}
        </button>
      </div>
    </form>
  );
}
