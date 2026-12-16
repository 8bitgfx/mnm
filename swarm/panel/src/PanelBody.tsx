import { ListChecksIcon, MessageCircleIcon, PanelRightCloseIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";

import { gapsOf, issuesOf, News } from "./Cards";
import { cast, headline, talking, type Orb } from "./cast";
import { Chat } from "./Chat";
import { Compose } from "./Compose";
import { Details } from "./Details";
import { useHost } from "./host";
import { Jobs } from "./Jobs";
import { refreshFirstRun } from "./live";
import { progress } from "./milestones";
import { Person } from "./Person";
import { Projects } from "./Projects";
import { isRunning, openQuestions } from "./reducer";
import { Settings } from "./Settings";
import { Still } from "./Still";
import { Sheet } from "./Sheet";
import { Stage } from "./Stage";
import { Group } from "./Choices";
import { Examples } from "./Examples";
import { Tour } from "./FirstRun";
import { showTour } from "./tour";
import { useActiveRunId, useInspectorData, useInspectorUi } from "./store";
import { Ring, stepsOf } from "./ui";

type Open = "chat" | "details" | "settings" | "issues" | "project" | "next" | Orb | null;

export function PanelBody() {
  const [sheet, setSheet] = useState<Open>(null);
  // Where the project list was opened from, to go back there.
  const [back, setBack] = useState<Open>(null);
  const run = useInspectorData((s) => s.run);
  const events = useInspectorData((s) => s.events);
  const models = useInspectorData((s) => s.models);
  const down = useInspectorData((s) => s.server === "down");
  const waking = useInspectorData((s) => s.waking);
  const starting = useInspectorData((s) => s.starting);
  const selected = useInspectorUi((s) => s.selectedRun);
  const off = useInspectorData((s) => s.workflows === false);
  const news = useInspectorData((s) => s.news);
  const setProject = useInspectorUi((s) => s.setProject);
  const chosen = useInspectorUi((s) => s.project);
  const host = useHost();
  const config = useInspectorData((s) => s.config);
  const first = useInspectorData((s) => s.firstRun);
  const tour = useInspectorUi((s) => s.tour);
  const at = useInspectorUi((s) => s.tourAt);
  const [asked, setAsked] = useState(false);
  const touring = !down && first !== null && models !== null && config !== null && showTour(tour, first.fresh, isRunning(run), asked);
  const runId = useActiveRunId();
  const orbs = cast(run, models);
  const value = progress(run);
  const { title, sub } = headline(run, down, waking, starting !== null && starting === selected);
  const close = () => setSheet(null);
  const setUp = () => {
    const { tourAt, setTour } = useInspectorUi.getState();
    setTour("open", tour === "later" ? tourAt : null);
    setAsked(true);
    close();
    void refreshFirstRun().catch(() => {});
  };
  // Someone can leave the stage while their sheet is open; show them as they were.
  const person = sheet && typeof sheet === "object" ? (orbs.find((o) => o.key === sheet.key) ?? sheet) : null;
  const mood = !run.startedAt ? "idle" : !run.endedAt ? "busy" : run.ok ? "done" : "rest";
  return (
    <div className="m-panel">
      <div className="m-nav">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 key={touring ? "tour" : title} className="m-title m-one">
            {touring ? "Set up MnM" : title}
          </h2>
          <p className="m-sub m-one">{touring ? (at === "go" ? (first.workflows === false ? "One switch is left." : "Your team is waiting.") : "Looks right? Just press Next.") : sub}</p>
        </div>
        {run.startedAt ? (
          <button type="button" className="m-icon" aria-label="Details" title="Details" onClick={() => setSheet("details")}>
            <ListChecksIcon />
          </button>
        ) : null}
        <button type="button" className="m-icon" aria-label="Chat" title="Chat" onClick={() => setSheet("chat")}>
          <MessageCircleIcon />
        </button>
        <button type="button" className="m-icon" aria-label="Settings" title="Settings" onClick={() => setSheet("settings")}>
          <SettingsIcon />
        </button>
        {host.hide ? (
          <button type="button" className="m-icon" aria-label="Hide" title="Hide" onClick={host.hide}>
            <PanelRightCloseIcon />
          </button>
        ) : null}
      </div>
      <Jobs />
      {touring ? <Tour first={first} models={models} config={config} onEnd={() => setAsked(false)} /> : null}
      <div className="m-scroll m-main" hidden={touring}>
        <div className="m-board" data-mood={down ? "rest" : mood}>
        <Stage orbs={orbs} value={value} mood={down ? "rest" : mood} talk={talking(run)} testing={!down && run.checking !== null} onPick={(key) => setSheet(orbs.find((o) => o.key === key) ?? null)} />
        <p className="m-legend" data-on={run.startedAt ? "" : undefined} aria-hidden={!run.startedAt}>
          {stepsOf(value).map((s) => (
            <span key={s.key}>
              <i style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </p>
        </div>
        {down ? (
          <section className="m-card">
            <p style={{ fontWeight: 600 }}>{waking ? "One moment" : "Wake it up"}</p>
            {waking ? (
              <p className="m-sub">This takes a few seconds.</p>
            ) : (
              <>
                {host.wake ? (
                  <button type="button" className="m-done" onClick={host.wake}>
                    Start MnM
                  </button>
                ) : null}
                <p className="m-sub">{host.wake ? "Doesn't help? Paste this in a terminal:" : "Ask your agent to run this, or paste it in a terminal:"}</p>
                <code>npx -y github:8bitgfx/mnm swarm ui --background</code>
              </>
            )}
          </section>
        ) : off ? (
          <section className="m-card">
            <p style={{ fontWeight: 600 }}>One switch left</p>
            <p className="m-sub">MnM needs Workflows, under Settings &gt; Labs in T3 Code. This goes away once it is on.</p>
            {host.openLabs ? (
              <button type="button" className="m-done" onClick={host.openLabs}>
                Show me the switch
              </button>
            ) : null}
          </section>
        ) : runId && run.startedAt ? (
          <>
            {run.still ? <Still still={run.still} runId={runId} /> : null}
            <News run={run} events={events} runId={runId} onIssues={() => setSheet("issues")} />
          </>
        ) : !starting && !runId ? (
          <>
            <Group name="Try one of these" />
            <Examples />
          </>
        ) : null}
        {news && !down ? <p className="m-when">{news}</p> : null}
      </div>
      {/* One thing at a time: the box for a job comes with the last step. */}
      {touring && at !== "go" ? null : <Compose runId={runId} onChooseProject={() => setSheet("project")} onSettings={() => setSheet("next")} />}
      {sheet === "project" ? (
        <Projects
          selected={chosen ?? host.current}
          onPick={(path) => setProject(path === host.current ? null : path)}
          onClose={() => {
            setSheet(back);
            setBack(null);
          }}
        />
      ) : null}
      {sheet === "details" ? <Details run={run} runId={runId} events={events} onClose={close} /> : null}
      {sheet === "chat" ? <Chat run={run} runId={runId} events={events} onClose={close} /> : null}
      {sheet === "settings" || sheet === "next" ? <Settings first={sheet === "next" ? "next" : "every"} onClose={close} onSetup={setUp} onChooseProject={() => {
        setBack(sheet);
        setSheet("project");
      }} /> : null}
      {sheet === "issues" ? (
        <Sheet title={issuesOf(run).length ? "Problems" : "Not checked"} onClose={close}>
          <div className="m-list">
            {[...issuesOf(run), ...gapsOf(run)].map((t) => (
              <div key={t} className="m-row">
                <span className="grow">{t}</span>
              </div>
            ))}
          </div>
        </Sheet>
      ) : null}
      {person ? <Person orb={person} run={run} runId={runId} onClose={close} /> : null}
    </div>
  );
}

/** The folded panel: just the ring, and a badge when a question waits. */
export function Rail() {
  const setOpen = useInspectorUi((s) => s.setOpen);
  const run = useInspectorData((s) => s.run);
  const value = progress(run);
  const shown = useActiveRunId();
  const elsewhere = useInspectorData((s) => s.runs.reduce((n, r) => n + (r.id === shown || r.endedAt ? 0 : (r.waiting ?? 0)), 0));
  const waiting = elsewhere + (isRunning(run) ? openQuestions(run).length : 0);
  const { title } = headline(run, false);
  return (
    <button type="button" className="m-icon" aria-label={`Open the swarm. ${title}`} title={title} onClick={() => setOpen(true)}>
      <svg viewBox="30 30 40 40" style={{ width: 28, height: 28 }} aria-hidden>
        <Ring value={value} width={5} />
      </svg>
      {waiting ? (
        <span className="m-badge" style={{ background: "var(--m-red)", fontSize: 12 }}>
          {waiting}
        </span>
      ) : null}
    </button>
  );
}
