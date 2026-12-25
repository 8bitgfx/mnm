// What MnM knows about one project: what worked, what didn't, what is open, plans and tests, and where each of them led.
import { CheckIcon, CircleDashedIcon, FileTextIcon, MinusIcon, SearchIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { api } from "./api";
import { modelName } from "./brands";
import { Group } from "./Choices";
import { Fold } from "./Fold";
import { folderName } from "./host";
import { Md } from "./Md";
import { bodyOf, endName, endsOf, groupsOf, kindAbout, kindName, linksOf, search, type End, type Entry } from "./shelf";
import { showRun } from "./live";
import { when } from "./plain";
import { Sheet } from "./Sheet";
import { useInspectorData, useInspectorUi } from "./store";
import { AiLogo } from "./ui";
import { useMountEffect } from "./useMountEffect";

const NEWEST = 5, FIRST = 12;

const MARK: Record<End, typeof CheckIcon> = { works: CheckIcon, less: MinusIcon, failed: XIcon, thin: CircleDashedIcon, open: CircleDashedIcon };
/** Grey on purpose: colour is for the AIs. */
function Mark({ end }: { end: End }) {
  const Icon = MARK[end];
  return <Icon className="m-end" role="img" aria-label={endName(end)} />;
}

function Rows({ entries, first = FIRST, onPick }: { entries: ReadonlyArray<Entry>; first?: number; onPick: (id: string) => void }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <div className="m-list">
        {(all ? entries : entries.slice(0, first)).map((e) => (
          <button key={e.id} type="button" className="m-row" onClick={() => onPick(e.id)}>
            {e.model ? <AiLogo model={e.model} size={26} /> : <span className="m-nobody"><FileTextIcon /></span>}
            <span className="grow">
              <span className="m-clamp m-two">{e.text}</span>
              <small className="m-one">{[kindName(e), when(e.at)].filter(Boolean).join(" · ")}</small>
            </span>
            {e.end ? <Mark end={e.end} /> : null}
          </button>
        ))}
      </div>
      {!all && entries.length > first ? (
        <button type="button" className="m-link" onClick={() => setAll(true)}>
          {`Show ${entries.length - first} more`}
        </button>
      ) : null}
    </>
  );
}

function One({ e, all, project, onPick, onClose, onRun }: { e: Entry; all: ReadonlyArray<Entry>; project: string; onPick: (id: string) => void; onClose: () => void; onRun: () => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const known = useInspectorData((s) => s.runs.some((r) => r.id === e.run));
  const [full, setFull] = useState<string | null>(null);
  useMountEffect(() => void api.libraryEntry(base, project, e.id).then((r) => setFull(r.full ?? ""), () => setFull("")));
  const { from, led } = linksOf(e, all);
  const body = full === null ? "" : bodyOf(e, full);
  return (
    <Sheet title={kindName(e)} onClose={onClose}>
      <p className="m-lib-title">{e.text}</p>
      <p className="m-sub m-lib-about">{kindAbout(e)}</p>
      <div className="m-lib-who">
        {e.model ? <AiLogo model={e.model} size={26} /> : null}
        <span>{[e.model ? modelName(e.model) : "", e.by.replace(/^(the|a) /, (w) => w.charAt(0).toUpperCase() + w.slice(1)), when(e.at)].filter(Boolean).join(" · ")}</span>
      </div>
      {e.end ? (
        <div className="m-lib-who">
          <Mark end={e.end} />
          <span>{endName(e.end)}</span>
        </div>
      ) : null}
      {e.disputed ? <p className="m-sub">{`Found wrong later: ${e.disputed}`}</p> : null}
      {e.shared ? <p className="m-sub">From somebody else who works on this project.</p> : null}
      {body ? (
        <section className="m-card m-lib-body">
          <Md text={body} short />
        </section>
      ) : null}
      {e.files.length ? (
        <>
          <Group name="Files" />
          <ul className="m-lib-files">{e.files.map((f) => <li key={f}>{f}</li>)}</ul>
        </>
      ) : null}
      {from.length ? (
        <>
          <Group name="Came from" />
          <Rows entries={from} onPick={onPick} />
        </>
      ) : null}
      {led.length ? (
        <>
          <Group name="Led to" />
          <Rows entries={led} onPick={onPick} />
        </>
      ) : null}
      {known ? (
        <button
          type="button"
          className="m-link"
          onClick={() => {
            showRun(e.run);
            onRun();
          }}
        >
          Open the job it is from
        </button>
      ) : null}
    </Sheet>
  );
}

const KEY: Record<End, string> = { works: "worked", less: "less than hoped", failed: "didn't work", open: "still open", thin: "too small a test to say" };
const TONE: Record<End, string> = { works: "var(--m-green)", less: "var(--m-orange)", failed: "var(--m-red)", open: "var(--m-dim)", thin: "var(--m-on)" };
/** How the tries in it ended, as one bar with a key. */
function Ends({ entries }: { entries: ReadonlyArray<Entry> }) {
  const ends = endsOf(entries), all = ends.reduce((a, x) => a + x.n, 0);
  if (!all) return null;
  return (
    <figure className="m-ends">
      <svg viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label={ends.map((x) => `${x.n} ${KEY[x.end]}`).join(", ")}>
        {ends.map((x, i) => {
          const at = ends.slice(0, i).reduce((a, y) => a + y.n, 0);
          return <rect key={x.end} x={(at / all) * 100} width={(x.n / all) * 100} height={8} fill={TONE[x.end]} />;
        })}
      </svg>
      <figcaption>
        {ends.map((x) => (
          <span key={x.end}>
            <i style={{ background: TONE[x.end] }} />
            {`${x.n} ${KEY[x.end]}`}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

export function Library({ project, onClose }: { project: string; onClose: () => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  // undefined: still reading. null: it can't be read, or this MnM is from before it.
  const [read, setRead] = useState<ReadonlyArray<Entry> | null | undefined>(undefined);
  useMountEffect(() => void api.library(base, project).then(setRead, () => setRead(null)));
  const entries = read ?? [];
  const [words, setWords] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const found = words.trim() ? search(entries, words) : null;
  const one = entries.find((e) => e.id === open);
  return (
    <>
      <Sheet title="Library" full onClose={onClose}>
        <p className="m-sub m-lib-intro">{read === undefined ? "One moment." : !read ? "The library can't be read right now." : entries.length ? `What the AIs learned about ${folderName(project)}. Every new job reads it first.` : `Nothing about ${folderName(project)} yet. Every job adds what it learned here.`}</p>
        {entries.length ? (
          <>
        <Ends entries={entries} />
        <label className="m-box m-find">
          <SearchIcon aria-hidden />
          <input type="text" aria-label="Search the library" placeholder={`Search ${folderName(project)}`} value={words} onChange={(e) => setWords(e.target.value)} />
        </label>
        {found ? (
          found.length ? (
            <Rows key={words} entries={found} first={40} onPick={setOpen} />
          ) : (
            <p className="m-note">Nothing about that yet.</p>
          )
        ) : (
          <>
            <Group name="Newest" />
            <Rows entries={entries.slice(0, NEWEST)} onPick={setOpen} />
            <div className="m-folder after">
              {groupsOf(entries).map((g) => (
                <Fold key={g.name} name={g.name} count={String(g.entries.length)}>
                  {() => <Rows entries={g.entries} onPick={setOpen} />}
                </Fold>
              ))}
            </div>
          </>
        )}
          </>
        ) : null}
      </Sheet>
      {one ? <One key={one.id} e={one} all={entries} project={project} onPick={setOpen} onClose={() => setOpen(null)} onRun={onClose} /> : null}
    </>
  );
}
