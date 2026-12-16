// What a run used: tokens and what they are worth, for each model and in total.
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { tokens } from "./activity";
import { api } from "./api";
import { modelName, paletteOf } from "./brands";
import { Sheet } from "./Sheet";
import { useInspectorUi } from "./store";
import type { ModelSpend, Spend } from "./types";
import { whoUsed } from "./tidy";
import { AiLogo } from "./ui";
import { useMountEffect } from "./useMountEffect";

/** Looks now, and every 20 seconds while the run goes on. After the end once more, because the last turn is counted a bit later. undefined: still looking. null: T3 Code's numbers can't be read. */
export function useSpend(runId: string | null, live: boolean): Spend | null | undefined {
  const base = useInspectorUi((s) => s.baseUrl);
  const [spend, setSpend] = useState<Spend | null | undefined>(undefined);
  useMountEffect(() => {
    if (!runId) return;
    let on = true;
    const look = () => void api.spend(base, runId).then((s) => on && setSpend(s), () => on && setSpend((old) => old ?? null));
    look();
    const timer = setInterval(() => {
      look();
      if (!live) clearInterval(timer);
    }, 20000);
    return () => {
      on = false;
      clearInterval(timer);
    };
  });
  return spend;
}

export const dollars = (usd: number) => (usd > 0 && usd < 0.01 ? "<$0.01" : `$${usd.toFixed(usd < 100 ? 2 : 0)}`);
/** Part of it has no price or no count. */
const atLeast = ({ total, missing }: Spend) => missing > 0 || !total.priced;
export const worthOf = (s: Spend) => `${atLeast(s) ? "from " : ""}${dollars(s.total.usd)}`;

/** A tap on a model shows who ran on it, so that one dear job can't hide in the sum. */
function Row({ a, spend, most }: { a: ModelSpend; spend: Spend; most: number }) {
  const size = a.usd ?? 0;
  const who = whoUsed(spend, a.model);
  const many = who.length > 1;
  const sum = (
    <>
      <span className="m-split">
        <b>{modelName(a.model)}</b>
        <b>{a.missing && !a.tokens ? "not counted" : a.usd === null ? "no price" : `${a.missing ? "from " : ""}${dollars(a.usd)}`}</b>
      </span>
      <small className="m-split">
        <span>
          {a.used === 1 && who[0] ? who[0].who : `${a.used} ${a.used === 1 ? "AI" : "AIs"}`}
          {many ? <ChevronRightIcon /> : null}
        </span>
        {a.missing && !a.tokens ? null : <span>{tokens(a.tokens)} tokens</span>}
      </small>
      <span className="m-fill">
        <i style={{ width: `${most ? Math.max(1, (size / most) * 100) : 0}%`, background: paletteOf(a.model)[0] }} />
      </span>
    </>
  );
  return (
    <li>
      <AiLogo model={a.model} size={30} />
      {many ? (
        <details className="m-who">
          <summary>{sum}</summary>
          <ul>
            {who.map((w, i) => (
              <li key={i} className="m-split">
                <span>{w.who}</span>
                <span>{w.usd === null ? `${tokens(w.tokens)} tokens` : dollars(w.usd)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <div>{sum}</div>
      )}
    </li>
  );
}

export function SpendList({ spend }: { spend: Spend | null | undefined }) {
  if (spend === undefined) return <p className="m-note left">Counting…</p>;
  if (!spend) return <p className="m-note left">T3 Code's token counts can't be read on this computer.</p>;
  if (!spend.models.length) return <p className="m-note left">Nothing was used yet.</p>;
  const again = spend.models.reduce((n, a) => n + a.cached, 0) / (spend.total.tokens || 1);
  return (
    <>
      <ul className="m-lines">
        {spend.models.map((a) => (
          <Row key={a.model} a={a} spend={spend} most={Math.max(...spend.models.map((x) => x.usd ?? 0))} />
        ))}
      </ul>
      <p className="m-note left">
        This is what it would cost at API prices. With a subscription you don't pay it extra.
        {again > 0.5 ? ` ${Math.round(again * 100)}% of the tokens are the AIs reading their own context again, which is cheap.` : ""}
        {spend.missing ? ` ${spend.missing} ${spend.missing === 1 ? "turn has" : "turns have"} no count, so the real total is higher.` : ""}
      </p>
    </>
  );
}

/** One line under a result. A tap shows which model used what. The plus says "at least", in a place too small for words. */
export function SpendLine({ runId, time }: { runId: string; time: string }) {
  const spend = useSpend(runId, false);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="m-card m-tiles m-used" disabled={!spend?.models.length} onClick={() => setOpen(true)} aria-label="What this run used">
        <div>
          <b>{time}</b>
          <span>Time</span>
        </div>
        <div>
          <b>{spend ? tokens(spend.total.tokens) : spend === null ? "?" : "…"}</b>
          <span>Tokens</span>
        </div>
        <div>
          <b>{spend ? `${dollars(spend.total.usd)}${atLeast(spend) ? "+" : ""}` : spend === null ? "?" : "…"}</b>
          <span>
            Worth <ChevronRightIcon />
          </span>
        </div>
      </button>
      {open && spend ? (
        <Sheet title={`${atLeast(spend) ? "At least " : ""}${dollars(spend.total.usd)} in total`} onClose={() => setOpen(false)}>
          <SpendList spend={spend} />
        </Sheet>
      ) : null}
    </>
  );
}
