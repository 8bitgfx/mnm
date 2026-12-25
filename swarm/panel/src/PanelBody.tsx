import { BookOpenIcon, HistoryIcon, KeyRoundIcon, ListChecksIcon, MessageCircleIcon, PanelRightCloseIcon, PuzzleIcon, SettingsIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { colorOf } from "./brands";
import { gapsOf, issuesOf, News } from "./Cards";
import { cast, headline, talking, type Orb } from "./cast";
import { askOnce } from "./celebrate";
import { Chat } from "./Chat";
import { soFar, useNow } from "./Checking";
import { Crew } from "./Crew";
import { Details } from "./Details";
import { Guard } from "./Guard";
import { History } from "./History";
import { useHost } from "./host";
import { Problems } from "./Improve";
import { Jobs } from "./Jobs";
import { same, useJobs } from "./joblist";
import { Library } from "./Library";
import { refreshFirstRun } from "./live";
// With its ending: without it, Windows takes report.ts.
import { ReportDoor, ReportSheet } from "./Report.tsx";
import { milestones, progress } from "./milestones";
import { modsWaiting } from "./modlist";
import { Keys } from "./Keys";
import { Mods } from "./Mods";
import { ModsInUse } from "./ModsInUse";
import { More } from "./More";
import { Party } from "./Party";
import { Person } from "./Person";
import { Projects } from "./Projects";
import { isRunning, openQuestions } from "./reducer";
import { Settings } from "./Settings";
import { Still } from "./Still";
import { ShareAsk } from "./Shared";
import { Sheet } from "./Sheet";
import { Stage } from "./Stage";
import { Working } from "./Working";
import { Group } from "./Choices";
import { Stop } from "./Stop";
import { Examples } from "./Examples";
import { heading, jobName } from "./name";
import { Tour } from "./FirstRun";
import { waitingFor } from "./reports";
import { isIntro, showTour } from "./tour";
import { useActiveRunId, useInspectorData, useInspectorUi } from "./store";
import { Copy, Long, Ring } from "./ui";
import { UpdateNews } from "./Version";

type Open = "chat" | "details" | "settings" | "history" | "keys" | "mods" | "issues" | "problems" | "project" | "stop" | Orb | { readonly crew: string } | { readonly reportOf: string } | { readonly library: string } | null;

const WAKE = "npx -y github:8bitgfx/MNM-Singularity swarm ui --background";

/** What goes on, and for how long already: a number that moves shows that it isn't stuck. */
function Sub({ text, since }: { text: string; since: string | null }) {
  const now = useNow();
  const time = since && /working$/.test(text) && now - Date.parse(since) >= 60000 ? ` · ${soFar(since, now)}` : "";
  return <p className="m-sub m-clamp">{text + time}</p>;
}

export function PanelBody() {
  return (
    <Guard>
      <Body />
    </Guard>
  );
}

function Body() {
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
  const away = useInspectorUi((s) => s.away);
  const base = useInspectorUi((s) => s.baseUrl);
  const config = useInspectorData((s) => s.config);
  const first = useInspectorData((s) => s.firstRun);
  const waits = useInspectorData((s) => waitingFor(s.reports, s.config?.contribute ?? "off"));
  const mods = useInspectorData((s) => s.mods);
  const keyring = useInspectorData((s) => s.keyring);
  const tour = useInspectorUi((s) => s.tour);
  const at = useInspectorUi((s) => s.tourAt);
  const [asked, setAsked] = useState(false);
  const touring = !down && first !== null && models !== null && config !== null && showTour(tour, first.fresh, isRunning(run), asked);
  const active = useActiveRunId();
  const loaded = useInspectorData((s) => s.eventsRun);
  const listed = useInspectorData((s) => s.listed);
  // The library of the project of the job on screen, else of the chosen one.
  const project = useInspectorData((s) => s.runs.find((r) => r.id === active)?.project) ?? chosen ?? host.current;
  // While another run is on its way, the old one stays, under its own name, so a tap can't reach the wrong one.
  const runId = active && loaded ? loaded : active;
  const begins = starting !== null && starting === selected;
  const loading = !down && !begins && (listed ? active !== null && loaded !== active && !run.startedAt : true);
  const orbs = cast(run, models);
  const value = progress(run);
  const status = loading ? { title: "One moment", sub: "Looking at your jobs." } : headline(run, down, waking, begins, away);
  // A job on screen goes by its name, and how it stands comes under it. Without a job, or when MnM is offline, the status is all there is.
  const { title, sub } = loading || down || !run.startedAt ? status : heading(jobName(run.goal), status);
  const close = () => setSheet(null);
  const setUp = () => {
    const { tourAt, setTour } = useInspectorUi.getState();
    setTour("open", tour === "later" ? tourAt : null);
    setAsked(true);
    close();
    void refreshFirstRun().catch(() => {});
  };
  // Someone can leave the stage while their sheet is open; show them as they were.
  const person = sheet && typeof sheet === "object" && "key" in sheet ? (orbs.find((o) => o.key === sheet.key) ?? sheet) : null;
  const boss = sheet && typeof sheet === "object" && "crew" in sheet ? orbs.find((o) => o.key === sheet.crew) : undefined;
  const running = isRunning(run) && !down && runId !== null;
  const asking = running && openQuestions(run).length > 0;
  const mood = !run.startedAt ? "idle" : !run.endedAt ? (down ? "rest" : "busy") : run.ok ? "done" : "rest";
  const confetti = useInspectorUi((s) => s.finish.confetti);
  const card = (
    <>
      {/* What has ended can be read whether or not MnM is on. */}
      {runId && run.startedAt && (!(down || off) || run.endedAt) ? (
        <div key={runId} className="m-news-of">
          {run.still ? <Still still={run.still} runId={runId} /> : null}
          <div aria-live={run.endedAt ? "off" : "polite"}>
            <Guard again={events.length}>
              <News run={run} runId={runId} onIssues={() => setSheet("issues")} />
            </Guard>
          </div>
        </div>
      ) : !down && !off && !begins && !loading && !runId ? (
        <>
          <Group name="Ask MnM in your chat" />
          <Examples />
        </>
      ) : null}
    </>
  );
  // The team round the table, and the confetti that bursts out of it.
  const board = (
    <div key="board" className="m-board">
      {/* A new run or another computer is drawn as it is, not grown out of the last one: only changes within a run move. */}
      <Stage key={`${base} ${loaded ?? ""}`} orbs={orbs} mode={run.mode} value={value} steps={milestones(run)} mood={down ? "rest" : mood} talk={talking(run)} testing={!down && run.checking !== null} onPick={(key) => setSheet(orbs.find((o) => o.key === key) ?? null)} onCrew={(crew) => setSheet({ crew })} />
      <Party runId={runId} on={confetti} colors={[...new Set(orbs.flatMap((o) => (o.model ? [colorOf(o.model)] : [])))]} />
    </div>
  );
  return (
    // While a job runs, the first tap is a good moment to ask about notifications.
    <div className="m-panel" onPointerDown={isRunning(run) ? askOnce : undefined}>
      <div className="m-nav">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div role="status">
            <h2 key={touring ? "tour" : title} className="m-title">
              {touring ? (!at || isIntro(at) ? "Welcome to MnM" : "Set up MnM") : title}
            </h2>
          </div>
          <Sub since={isRunning(run) && !down ? run.startedAt : null} text={touring ? (!at || isIntro(at) ? "A quick look first." : at === "go" ? (first.workflows === false ? "One switch is left." : "Your team is waiting.") : "We picked good defaults. Just press Next.") : sub} />
        </div>
        {/* One menu holds what isn't about this job, so the top bar stays calm. What is about it, Report and Details, is under it. */}
        <button type="button" className="m-icon" aria-label="Chat" title="Chat with MnM" onClick={() => setSheet("chat")}>
          <MessageCircleIcon />
        </button>
        <More
          items={[
            { label: "History", icon: <HistoryIcon />, onPick: () => setSheet("history") },
            ...(project && !down ? [{ label: "Library", icon: <BookOpenIcon />, onPick: () => setSheet({ library: project }) }] : []),
            ...(mods ? [{ label: "Mods", icon: <PuzzleIcon />, onPick: () => setSheet("mods"), count: modsWaiting(mods), mark: true, apart: true }] : []),
            ...(keyring ? [{ label: "Keys", icon: <KeyRoundIcon />, onPick: () => setSheet("keys"), count: keyring.asks.length, mark: true, apart: !mods }] : []),
            // What waits in there are problems with MnM itself.
            { label: "Settings", icon: <SettingsIcon />, onPick: () => setSheet("settings"), count: waits, apart: !mods && !keyring },
            ...(isRunning(run) && runId && !down ? [{ label: "Stop", icon: <SquareIcon fill="currentColor" />, onPick: () => setSheet("stop"), danger: true }] : []),
          ]}
        />
        {host.hide ? (
          <button type="button" className="m-icon" aria-label="Hide" title="Hide" onClick={host.hide}>
            <PanelRightCloseIcon />
          </button>
        ) : null}
      </div>
      <Jobs />
      {touring ? <Tour first={first} models={models} config={config} onEnd={() => setAsked(false)} /> : null}
      <div className="m-scroll m-main" hidden={touring}>
        {!down && off ? (
          <section className="m-card">
            <p style={{ fontWeight: 600 }}>One switch left</p>
            <p className="m-sub">MnM needs Workflows, under Settings &gt; Labs in T3 Code. This goes away once it is on.</p>
            {host.openLabs ? (
              <button type="button" className="m-done" onClick={host.openLabs}>
                Show me the switch
              </button>
            ) : null}
          </section>
        ) : null}
        {!down && !off ? <ShareAsk key={base} /> : null}
        {/* A question that waits comes first, above the stage. The keys move them without drawing them anew. */}
        {asking ? [<div key="news">{card}</div>, board] : [board, <div key="news">{card}</div>]}
        {running && run.startedAt ? <Working orbs={orbs} between={!asking && !run.still && !run.checking} onPick={(o) => setSheet(o)} /> : null}
        {down ? null : <ModsInUse runId={runId} />}
        {runId && run.startedAt ? (
          <div className="m-list m-doors">
            <button type="button" className="m-row" onClick={() => setSheet("details")}>
              <ListChecksIcon className="lead" aria-hidden />
              <span>Details</span>
            </button>
            {!down && (!off || run.endedAt) ? <ReportDoor reports={run.reports} onOpen={() => setSheet({ reportOf: runId })} /> : null}
          </div>
        ) : null}
        {down ? (
          <section className="m-card">
            <p style={{ fontWeight: 600 }}>{waking ? "Starting MnM" : "Reconnecting"}</p>
            {waking ? (
              <p className="m-sub">This takes a few seconds.</p>
            ) : (
              <>
                {host.wake ? (
                  <button type="button" className="m-done" onClick={host.wake}>
                    Start MnM
                  </button>
                ) : null}
                <p className="m-sub">{host.wake ? "It also tries again by itself. Doesn't help? Ask your agent to run this:" : away ? "Ask an agent in a chat on that computer to run this:" : "Ask your agent to run this, or paste it in a terminal:"}</p>
                <code>{WAKE}</code>
                <div className="m-stackv">
                  <Copy text={WAKE} name="Copy this line" />
                </div>
              </>
            )}
          </section>
        ) : null}
        {news && !down ? <UpdateNews text={news} /> : null}
      </div>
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
      <Guard key={typeof sheet === "string" ? sheet : sheet && ("key" in sheet ? sheet.key : "crew" in sheet ? `crew ${sheet.crew}` : "library" in sheet ? "library" : `report ${sheet.reportOf}`)} onClose={close}>
      {sheet === "details" ? <Details key={runId} run={run} runId={runId} events={events} onClose={close} /> : null}
      {/* It stays on its own run when a newer one takes the screen. */}
      {sheet && typeof sheet === "object" && "reportOf" in sheet ? <ReportSheet runId={sheet.reportOf} reports={sheet.reportOf === runId ? run.reports : []} onClose={close} /> : null}
      {sheet === "history" ? <History onClose={close} /> : null}
      {sheet === "chat" ? <Chat run={run} runId={runId} events={events} onClose={close} /> : null}
      {sheet === "stop" && runId && isRunning(run) ? <Stop runId={runId} goal={run.goal} onClose={close} /> : null}
      {sheet === "settings" ? <Settings onClose={close} onSetup={setUp} onProblems={() => setSheet("problems")} onChooseProject={() => {
        setBack(sheet);
        setSheet("project");
      }} /> : null}
      {sheet === "keys" ? <Keys onClose={close} /> : null}
      {sheet === "mods" ? <Mods onClose={close} /> : null}
      {sheet === "problems" ? <Problems onClose={close} /> : null}
      {sheet === "issues" ? (
        <Sheet title={issuesOf(run).length ? "Problems" : "Not checked"} onClose={close}>
          <div className="m-list">
            {[...issuesOf(run), ...gapsOf(run)].map((t, i) => (
              <div key={i} className="m-row">
                <div className="grow">
                  <Long lines={4}>{t}</Long>
                </div>
              </div>
            ))}
          </div>
        </Sheet>
      ) : null}
      {boss ? <Crew boss={boss} team={orbs.filter((o) => o.boss === boss.key)} onPick={setSheet} onClose={close} /> : null}
      {sheet && typeof sheet === "object" && "library" in sheet ? <Library project={sheet.library} onClose={close} /> : null}
      {person ? <Person orb={person} run={run} runId={runId} onClose={close} /> : null}
      </Guard>
    </div>
  );
}

/** The folded panel: just the ring, and a badge when a question waits. */
export function Rail() {
  const setOpen = useInspectorUi((s) => s.setOpen);
  const run = useInspectorData((s) => s.run);
  const value = progress(run);
  const { jobs, shown, where } = useJobs();
  const elsewhere = jobs.reduce((n, r) => n + (same(r, shown, where) || r.endedAt ? 0 : (r.waiting ?? 0)), 0);
  const waiting = elsewhere + (isRunning(run) ? openQuestions(run).length : 0);
  const status = headline(run, false), name = run.startedAt ? jobName(run.goal) : "";
  const title = name ? `${name}: ${status.title}` : status.title;
  return (
    <button type="button" className="m-icon" aria-label={`Open the swarm. ${title}`} title={title} onClick={() => setOpen(true)}>
      <svg viewBox="30 30 40 40" style={{ width: 28, height: 28 }} aria-hidden>
        <Ring value={value} width={5} />
      </svg>
      {waiting ? (
        <span className="m-badge" style={{ background: "var(--m-fail)", fontSize: 13 }}>
          {waiting}
        </span>
      ) : null}
    </button>
  );
}
