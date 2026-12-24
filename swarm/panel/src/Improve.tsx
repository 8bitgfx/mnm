// The screen "Problems with MnM": what happens with them now, the choice, a box to tell one, and the list in groups that say what they mean.
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { api } from "./api";
import { Group, Segment } from "./Choices";
import { useHost } from "./host";
import { refreshReports } from "./live";
import { CONTRIBUTE, CONTRIBUTE_INFO, PROBLEMS } from "./options";
import { canFix, canSend, FIX_COST, grouped, headOf, HELD, heldLine, NOTED, placeOf, stateOf } from "./reports";
import { useSave } from "./save";
import { Sheet } from "./Sheet";
import { useDraft, useInspectorData, useInspectorUi } from "./store";
import type { Contribute, Report, Reports, SwarmConfig } from "./types";
import { when } from "./plain";
import { intoView } from "./ui";
import { useMountEffect } from "./useMountEffect";

const KINDS = [
  { name: "Problem", value: false },
  { name: "Idea", value: true },
];

export function Problems({ onClose }: { onClose: () => void }) {
  const config = useInspectorData((s) => s.config);
  useMountEffect(() => void refreshReports().catch(() => {}));
  return (
    <Sheet title={PROBLEMS} full onClose={onClose}>
      {config ? <Body config={config} /> : <p className="m-when">MnM isn't reachable yet. This opens as soon as it connects.</p>}
    </Sheet>
  );
}

function Body({ config }: { config: SwarmConfig }) {
  const { save, failed } = useSave(config);
  const mode: Contribute = config.contribute ?? "off";
  const reports = useInspectorData((s) => s.reports);
  const items = reports?.items ?? [], held = heldLine(reports?.held), learned = reports?.learned?.did ?? [];
  return (
    <>
      <p className="m-now">{CONTRIBUTE.find((c) => c.value === mode)?.now}</p>
      {reports?.blocked && mode === "auto" ? <p className="m-err">{reports.blocked}</p> : null}
      <Choice mode={mode} onPick={(contribute) => save({ contribute })} />
      {failed ? <p role="status" className="m-err">That change wasn't saved. Try again.</p> : null}
      <Tell mode={mode} />
      {grouped(items, mode).map((g) => (
        <section key={g.id}>
          <Group name={g.name} />
          <div className="m-list">
            {g.items.slice(0, 20).map((r) => (
              <Problem key={r.id} r={r} mode={mode} />
            ))}
          </div>
        </section>
      ))}
      {reports && !items.length ? <p className="m-when">No problems noted. MnM's agents write down what goes wrong while they work.</p> : null}
      {held || learned.length ? (
        <>
          <Group name="Getting better" />
          <div className="m-list">
            {held ? (
              <Row head={held}>
                {reports!.held!.map((h) => (
                  <p key={h.key}>
                    {HELD[h.state] ?? h.state}: {h.text}
                  </p>
                ))}
              </Row>
            ) : null}
            {learned.length ? (
              <Row head={learned[0]!.text} says={when(learned[0]!.at)}>
                {learned.map((l) => (
                  <p key={l.at}>
                    {when(l.at)}: {l.text} {l.more}
                  </p>
                ))}
              </Row>
            ) : null}
          </div>
        </>
      ) : null}
    </>
  );
}

/** The three choices, each with what it does beside it. One stop for Tab, and the arrows choose. */
function Choice({ mode, onPick }: { mode: Contribute; onPick: (mode: Contribute) => void }) {
  return (
    <>
      <Group name="What should happen with them?" info={CONTRIBUTE_INFO} />
      <div
        className="m-list"
        role="radiogroup"
        aria-label="What should happen with them?"
        onKeyDown={(e) => {
          const step = ["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : ["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const next = (CONTRIBUTE.findIndex((c) => c.value === mode) + step + CONTRIBUTE.length) % CONTRIBUTE.length;
          onPick(CONTRIBUTE[next]!.value);
          e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
        }}
      >
        {CONTRIBUTE.map((c) => (
          <button key={c.value} type="button" role="radio" className="m-row m-choice" aria-checked={c.value === mode} tabIndex={c.value === mode ? 0 : -1} onClick={() => onPick(c.value)}>
            <span className="grow">
              {c.name}
              <small>{c.says}</small>
            </span>
            <CheckIcon className="m-tick" />
          </button>
        ))}
      </div>
    </>
  );
}

function Tell({ mode }: { mode: Contribute }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const chosen = useInspectorUi((s) => s.project);
  const host = useHost();
  const [text, setText] = useDraft("improve");
  const [wish, setWish] = useState(false);
  const { attempt, busy, said } = useAttempt();
  const tell = async () => {
    if (busy || !text.trim()) return;
    if (await attempt(() => api.feedback(base, text.trim(), wish, chosen ?? host.current), NOTED[mode])) setText("");
  };
  return (
    <div className="m-tell">
      <Group name="Tell us something yourself" />
      <Segment label="What is it about" choices={KINDS} at={wish ? 1 : 0} onPick={setWish} />
      <form
        className="m-box"
        onSubmit={(e) => {
          e.preventDefault();
          void tell();
        }}
      >
        <textarea rows={1} maxLength={2000} aria-label="Tell us about MnM" placeholder={wish ? "What would make MnM better?" : "What went wrong in MnM?"} value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="m-send word" disabled={busy || !text.trim()}>
          {mode === "auto" ? "Send" : "Note"}
        </button>
      </form>
      {said ? (
        <p role="status" className="m-note" ref={intoView}>
          {said}
        </p>
      ) : null}
    </div>
  );
}

/** One line that opens. `act`: what it is opened for, as a button, where something waits for the user. */
function Row({ head, says, act, children }: { head: string; says?: string; act?: string | false; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="m-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="grow">
          <span className="m-clamp">{head}</span>
          {says ? <small>{says}</small> : null}
        </span>
        {act ? <span className="m-pill">{open ? "Close" : act}</span> : <ChevronRightIcon className="chev" />}
      </button>
      <div className="m-fold" data-open={open || undefined} inert={!open}>
        <div>
          <div className="m-report">{children}</div>
        </div>
      </div>
    </>
  );
}

function Problem({ r, mode }: { r: Report; mode: Contribute }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const { attempt, busy, said } = useAttempt();
  const send = canSend(r, mode), over = r.state === "sent" || r.state === "known", place = placeOf(r, mode);
  return (
    <Row head={headOf(r.text)} says={stateOf(r, mode)} act={place === "waits" && "Read and send"}>
      {headOf(r.text) !== r.text.replace(/\.$/, "") ? <p>{r.text}</p> : null}
      {r.tried ? <p>The last try to fix it didn't work: {r.tried}.</p> : null}
      {r.also?.length ? <p>Also noted as: {r.also.join(" / ")}</p> : null}
      {r.why.length ? <p className="m-err">Look at this first: {r.why.join("; ")}.</p> : null}
      {r.body && !over ? (
        <>
          <p>{send ? `Exactly this ${place === "soon" ? "will be" : "is"} sent, under your GitHub name:` : "This stays on this computer:"}</p>
          <pre tabIndex={0}>{`${r.title}\n\n${r.body}${r.diff ? `\n\n${r.diff}` : ""}`}</pre>
        </>
      ) : null}
      {canFix(r, mode) ? <p>{FIX_COST}</p> : null}
      {r.url ? (
        <a href={r.url} target="_blank" rel="noreferrer">
          See it on GitHub
        </a>
      ) : r.state === "fixing" ? null : (
        <span className="m-report-do">
          <button type="button" className="m-done" disabled={busy} onClick={() => void attempt(() => api.dropReport(base, r.id))}>
            {send ? "Don't send" : "Remove"}
          </button>
          {canFix(r, mode) ? (
            <button type="button" className="m-done" title={FIX_COST} disabled={busy} onClick={() => void attempt(() => api.fixReport(base, r.id))}>
              {busy ? "One moment…" : "Fix this"}
            </button>
          ) : null}
          {send ? (
            <button type="button" className="m-done m-yes" disabled={busy} onClick={() => void attempt(() => api.sendReport(base, r.id, r.print ?? ""))}>
              {busy ? "One moment…" : r.diff ? "Send the fix" : "Send it"}
            </button>
          ) : null}
        </span>
      )}
      {said ? <p role="status">{said}</p> : null}
    </Row>
  );
}

/** Does something with a report and shows the new list, in which it has moved to where it is now. Says what went wrong, or `done`. */
function useAttempt() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const attempt = async (job: () => Promise<Reports>, done: string | null = null) => {
    setBusy(true);
    setSaid(null);
    try {
      useInspectorData.getState().setReports(await job());
      setSaid(done);
      return true;
    } catch (e) {
      setSaid(e instanceof Error ? e.message : "That didn't work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { attempt, busy, said };
}
