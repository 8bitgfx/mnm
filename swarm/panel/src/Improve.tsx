// Settings: report sharing, pending approvals and feedback.
import { ChevronRightIcon } from "lucide-react";
import { Fragment, useState } from "react";

import { api } from "./api";
import { Group, Segment } from "./Choices";
import { useHost } from "./host";
import { canSend, NOTED, sentText, stateOf } from "./reports";
import { CONTRIBUTE, CONTRIBUTE_INFO } from "./options";
import { useDraft, useInspectorUi } from "./store";
import type { Contribute, Report } from "./types";
import { intoView } from "./ui";
import { useMountEffect } from "./useMountEffect";

const KINDS = [
  { name: "Problem", value: false },
  { name: "Idea", value: true },
];

export function Improve({ mode, onMode }: { mode: Contribute; onMode: (mode: Contribute) => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const chosen = useInspectorUi((s) => s.project);
  const host = useHost();
  const [items, setItems] = useState<ReadonlyArray<Report>>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useDraft("improve");
  const [wish, setWish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  useMountEffect(() => void api.reports(base).then((r) => setItems(r.items)).catch(() => {}));

  const attempt = async (job: () => Promise<{ items: ReadonlyArray<Report> }>, done: string | ((items: ReadonlyArray<Report>) => string)) => {
    setBusy(true);
    setSaid(null);
    try {
      const { items: now } = await job();
      setItems(now);
      setSaid(typeof done === "string" ? done : done(now));
      return true;
    } catch (e) {
      setSaid(e instanceof Error ? e.message : "That didn't work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const tell = async () => {
    if (busy || !text.trim()) return;
    const ok = await attempt(() => api.feedback(base, text.trim(), wish, chosen ?? host.current), NOTED[mode]);
    if (ok) setText("");
  };

  return (
    <>
      <Group name="Report sharing" info={CONTRIBUTE_INFO} />
      <Segment label="Report sharing" choices={CONTRIBUTE} at={CONTRIBUTE.findIndex((c) => c.value === mode)} onPick={onMode} />
      <p className="m-note left">
        Reports go to public GitHub under your name. Sharing never clones MnM, runs tests or starts AI agents.
      </p>
      <details className="m-note left">
        <summary>Optional local development · high CPU, disk and AI costs</summary>
        <p>
          A build clones MnM and can run tests for over an hour.
          Agents can use millions of tokens, drain your quota or incur API charges with no spending cap in MnM.
          Verification requires separate approval and can install dependencies and run the full suite twice.
          To review the costs and approve one action, run this in your terminal.
          <code>mnm swarm improve now --develop</code>
        </p>
      </details>

      <div className="m-tell">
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
            Note
          </button>
        </form>
        {said ? (
          <p role="status" className="m-when" ref={intoView}>
            {said}
          </p>
        ) : null}
      </div>

      {items.length ? (
        <div className="m-list">
          {items.slice(0, 12).map((r) => (
            <Fragment key={r.id}>
              <button type="button" className="m-row" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                <span className="grow">
                  <span className="m-one">{r.text}</span>
                  <small>{stateOf(r, mode)}</small>
                </span>
                <ChevronRightIcon className="chev" />
              </button>
              <div className="m-fold" data-open={open === r.id || undefined} inert={open !== r.id}>
                <div>
                  <div className="m-report">
                    {r.why.length ? <p className="m-err">Careful: {r.why.join("; ")}.</p> : null}
                    {r.body ? (
                      <>
                        <p>{canSend(r, mode) ? "Exactly this becomes public, under your GitHub name:" : "This stays on this computer:"}</p>
                        <pre tabIndex={0}>{`${r.title}\n\n${r.body}${r.diff ? `\n\n${r.diff}` : ""}`}</pre>
                      </>
                    ) : (
                      <p>{r.text}</p>
                    )}
                    {r.url ? (
                      <a href={r.url} target="_blank" rel="noreferrer">
                        See it on GitHub
                      </a>
                    ) : (
                      <span className="m-report-do">
                        <button type="button" className="m-done" disabled={busy} onClick={() => void attempt(() => api.dropReport(base, r.id), "Removed. It won't come back.")}>
                          {canSend(r, mode) ? "Don't send" : "Remove"}
                        </button>
                        {canSend(r, mode) ? (
                          <button type="button" className="m-done" disabled={busy} onClick={() => void attempt(() => api.sendReport(base, r.id, r.print ?? ""), (now) => sentText(now, r.id))}>
                            {busy ? "Sending…" : "Send it"}
                          </button>
                        ) : null}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </Fragment>
          ))}
        </div>
      ) : null}
    </>
  );
}
