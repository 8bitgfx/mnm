// What a run used: tokens and what they are worth, for each AI and in total.
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { tokens } from "./activity";
import { api } from "./api";
import { modelName, paletteOf } from "./brands";
import { Sheet } from "./Sheet";
import { useInspectorUi } from "./store";
import type { AgentSpend, Spend } from "./types";
import { AiLogo } from "./ui";
import { useMountEffect } from "./useMountEffect";

/** Looks now, and every 20 seconds while the run goes on. undefined: still looking. null: T3 Code's numbers can't be read. */
export function useSpend(runId: string | null, live: boolean): Spend | null | undefined {
  const base = useInspectorUi((s) => s.baseUrl);
  const [spend, setSpend] = useState<Spend | null | undefined>(undefined);
  useMountEffect(() => {
    if (!runId) return;
    let on = true;
    const look = () => void api.spend(base, runId).then((s) => on && setSpend(s), () => on && setSpend((old) => old ?? null));
    look();
    const timer = live ? setInterval(look, 20000) : null;
    return () => {
      on = false;
      if (timer) clearInterval(timer);
    };
  });
  return spend;
}

export const dollars = (usd: number) => (usd > 0 && usd < 0.01 ? "<$0.01" : `$${usd.toFixed(usd < 100 ? 2 : 0)}`);
/** "from $3" when part of it has no price or no count. */
export const worthOf = ({ total, missing }: Spend) => `${missing || !total.priced ? "from " : ""}${dollars(total.usd)}`;

function Row({ a, most }: { a: AgentSpend; most: number }) {
  const size = a.usd ?? 0;
  return (
    <li>
      <AiLogo model={a.model} size={30} />
      <div>
        <p className="m-split">
          <b>{a.who}</b>
          <b>{a.missing && !a.tokens ? "not counted" : a.usd === null ? "no price" : `${a.missing ? "from " : ""}${dollars(a.usd)}`}</b>
        </p>
        <small className="m-split">
          <span>{modelName(a.model)}</span>
          {a.missing && !a.tokens ? null : <span>{tokens(a.tokens)} tokens</span>}
        </small>
        <div className="m-fill">
          <i style={{ width: `${most ? Math.max(1, (size / most) * 100) : 0}%`, background: paletteOf(a.model)[0] }} />
        </div>
        {a.context ? (
          <small>
            Context: {a.context.max ? `${Math.round((a.context.used / a.context.max) * 100)}% full, ` : ""}
            {tokens(a.context.used)}
            {a.context.max ? ` of ${tokens(a.context.max)}` : ""} tokens
          </small>
        ) : null}
      </div>
    </li>
  );
}

export function SpendList({ spend }: { spend: Spend | null | undefined }) {
  if (spend === undefined) return <p className="m-note left">Counting…</p>;
  if (!spend) return <p className="m-note left">T3 Code's token counts can't be read on this computer.</p>;
  if (!spend.agents.length) return <p className="m-note left">Nothing was used yet.</p>;
  const again = spend.agents.reduce((n, a) => n + a.cached, 0) / (spend.total.tokens || 1);
  return (
    <>
      <ul className="m-lines">
        {spend.agents.map((a) => (
          <Row key={`${a.who} ${a.model}`} a={a} most={Math.max(...spend.agents.map((x) => x.usd ?? 0))} />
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

/** One line under a result. A tap shows who used what. */
export function SpendLine({ runId, time }: { runId: string; time: string }) {
  const spend = useSpend(runId, false);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="m-card m-tiles m-used" disabled={!spend?.agents.length} onClick={() => setOpen(true)} aria-label="What this run used">
        <div>
          <b>{time}</b>
          <span>Time</span>
        </div>
        <div>
          <b>{spend ? tokens(spend.total.tokens) : spend === null ? "?" : "…"}</b>
          <span>Tokens</span>
        </div>
        <div>
          <b>{spend ? worthOf(spend) : spend === null ? "?" : "…"}</b>
          <span>
            Worth <ChevronRightIcon />
          </span>
        </div>
      </button>
      {open && spend ? (
        <Sheet title={`${worthOf(spend)} in total`} onClose={() => setOpen(false)}>
          <SpendList spend={spend} />
        </Sheet>
      ) : null}
    </>
  );
}
