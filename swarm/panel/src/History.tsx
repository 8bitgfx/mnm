// Every job from before, by day, from every computer the panel knows: opened from the clock in the top bar. A run that goes on from another stands above it.
import { CheckIcon, ChevronRightIcon, CornerDownRightIcon, SearchIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { Group } from "./Choices";
import { lookAround, showJob } from "./computer";
import { folderName, useHost } from "./host";
import { byDay, chains, find, HERE, same, useJobs, type Job } from "./joblist";
import { refreshRuns } from "./live";
import { jobName } from "./name";
import { Sheet } from "./Sheet";
import { useMountEffect } from "./useMountEffect";

/** A search box only where there is something to search. */
const FIND = 10;

const time = (at: string | null | undefined) => {
  const d = new Date(at ?? NaN);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

function Row({ r, on, computer, goesOn, onPick }: { r: Job; on: boolean; computer: string | null; goesOn: boolean; onPick: () => void }) {
  const [color, label] = !r.endedAt ? ["var(--m-plan)", "Going on"] : r.ok ? ["var(--m-green)", "Finished"] : ["var(--m-orange)", "Not finished, or with problems"];
  return (
    <button type="button" className={goesOn ? "m-row m-goes-on" : "m-row"} aria-current={on || undefined} title={r.goal ?? undefined} onClick={onPick}>
      {goesOn ? <CornerDownRightIcon className="m-went" role="img" aria-label="Goes on from the job below" /> : null}
      <span className="m-badge flat" style={{ background: color }} role="img" aria-label={label}>
        {!r.endedAt ? null : r.ok ? <CheckIcon /> : <XIcon />}
      </span>
      <span className="grow">
        <span className="m-one">{jobName(r.goal) || "Untitled"}</span>
        <small className="m-one">{[time(r.startedAt), computer, r.project ? folderName(r.project) : ""].filter(Boolean).join(" · ")}</small>
      </span>
      <ChevronRightIcon className="chev" />
    </button>
  );
}

export function History({ onClose }: { onClose: () => void }) {
  const { jobs, shown, where } = useJobs();
  const { computerName } = useHost();
  const [words, setWords] = useState("");
  // The lists of the other computers can be a few seconds old.
  useMountEffect(() => {
    void refreshRuns().catch(() => {});
    void lookAround();
  });
  // Only another computer is named; most jobs run on this one.
  const nameOf = (w: string) => (w === HERE ? null : (computerName?.(w) ?? "Other computer"));
  const found = words.trim() ? find(jobs, words) : jobs;
  return (
    <Sheet title="History" full onClose={onClose}>
      {jobs.length > FIND ? (
        <label className="m-box m-find">
          <SearchIcon aria-hidden />
          <input type="text" aria-label="Search the history" placeholder="Search" value={words} onChange={(e) => setWords(e.target.value)} />
        </label>
      ) : null}
      {!jobs.length ? <p className="m-note">No jobs yet. Ask MnM in your chat.</p> : !found.length ? <p className="m-note">Nothing like that.</p> : null}
      {byDay(chains(found)).map(({ day, jobs: those }) => (
        <section key={day} className="m-day">
          <Group name={day} />
          <div className="m-list">
            {those.map(({ job: r, goesOn }) => (
              <Row
                key={`${r.where} ${r.id}`}
                r={r}
                goesOn={goesOn}
                on={same(r, shown, where)}
                computer={nameOf(r.where)}
                onPick={() => {
                  // The newest isn't pinned, so the next job there comes on screen by itself.
                  showJob(r, r === jobs.find((j) => j.where === r.where));
                  onClose();
                }}
              />
            ))}
          </div>
        </section>
      ))}
    </Sheet>
  );
}
