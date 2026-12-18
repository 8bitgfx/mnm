// The tabs: jobs that run, the one on screen, and those that ended while the panel was open. Older ones are in the history. A job that was gone on with shares its tab with the run that goes on from it.
import { CheckIcon, XIcon } from "lucide-react";

import { showJob } from "./computer";
import { onTab, tabsOf, useJobs } from "./joblist";
import { jobName } from "./name";

/** A job that ends while you look at another one stays in the row, so you see that it did. */
const OPENED = Date.now();

const inSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" });

/** Switches what is on screen; every job goes on meanwhile. Hidden while there is nothing to switch to. */
export function Jobs() {
  const { jobs, shown, where } = useJobs();
  const here = tabsOf(jobs, shown, where, OPENED);
  if (here.length < 2) return null;
  return (
    <div className="m-jobs" role="group" aria-label="Jobs">
      <div>
      {here.map((r) => {
        const on = onTab(jobs, r, shown, where);
        return (
          <button key={`${r.where} ${r.id}`} type="button" aria-pressed={on} title={r.goal ?? undefined} ref={on ? inSight : undefined} onClick={() => showJob(r)}>
            <span className="m-one">{jobName(r.goal) || "Untitled"}</span>
            {!r.endedAt ? null : r.ok ? <CheckIcon aria-label="Finished" /> : <XIcon aria-label="Ended, not all went well" />}
            {r.waiting && !on ? <i aria-label="Has a question for you" /> : null}
          </button>
        );
      })}
      </div>
    </div>
  );
}
