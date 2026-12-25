// What a run used: tokens and what they are worth, for each model and in total.
import { ChevronRightIcon } from "lucide-react";
import { Fragment, useState } from "react";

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

const apart = (a: string, b: string) => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
/** A colour for each model that can be told from the others: its company's own, or the next of them when that is taken. */
export function colorsOf(models: ReadonlyArray<string | null>): string[] {
  const seen: string[] = [];
  return models.map((model, i) => {
    const all = paletteOf(model), color = all.find((c) => seen.every((s) => apart(c, s) > 60));
    if (color) seen.push(color);
    return color ?? `color-mix(in oklab, ${all[0]} ${Math.round(75 * 0.88 ** i)}%, var(--m-bg))`;
  });
}

/** A turn is counted when it ends, so at first there is nothing to say yet. */
export const valueOf = (a: ModelSpend) => (!a.tokens ? (a.missing ? "not counted" : "not counted yet") : a.usd === null ? "no price" : !a.usd && !a.missing ? "free" : `${a.missing ? "from " : ""}${dollars(a.usd)}`);

/** One bar shows where the money went. A tap on a model shows who ran on it, so that one dear job can't hide in the sum. */
export function SpendList({ spend }: { spend: Spend | null | undefined }) {
  const [open, setOpen] = useState<number | null>(null);
  if (spend === undefined) return <p className="m-note left">Counting…</p>;
  if (!spend) return <p className="m-note left">T3 Code's token counts can't be read on this computer.</p>;
  if (!spend.models.length) return <p className="m-note left">Nothing was used yet.</p>;
  const { models, total, missing } = spend;
  const again = models.reduce((n, a) => n + a.cached, 0) / (total.tokens || 1);
  const colors = colorsOf(models.map((a) => a.model));
  // Where nothing costs anything, the tokens are the picture.
  const size = (a: ModelSpend) => (total.usd ? (a.usd ?? 0) : a.tokens), sum = models.reduce((n, a) => n + size(a), 0);
  const pick = (i: number) => setOpen(open === i ? null : i);
  return (
    <>
      {sum ? (
        <div className="m-share" data-open={open !== null || undefined} aria-hidden>
          {models.map((a, i) =>
            size(a) ? (
              <i key={i} data-on={open === i || undefined} style={{ flexGrow: size(a) / sum, background: colors[i] }} onClick={() => pick(i)}>
                {size(a) / sum > 0.1 ? <AiLogo model={a.model} size={20} /> : null}
              </i>
            ) : null,
          )}
        </div>
      ) : null}
      <div className="m-models">
        {models.map((a, i) => (
          <Fragment key={i}>
            <button type="button" className="m-model" aria-expanded={open === i} title={modelName(a.model)} onClick={() => pick(i)}>
              <i style={{ background: size(a) ? colors[i] : "var(--m-line)" }} />
              <span>
                <b>{modelName(a.model)}</b>
                <small>
                  {valueOf(a)} · {a.used}{"\u00a0"}{a.used === 1 ? "AI" : "AIs"}
                </small>
              </span>
            </button>
            {open === i ? (
              <ul className="m-who">
                {whoUsed(spend, a.model).map((w, n) => (
                  <li key={n} className="m-split">
                    <span>{w.who}</span>
                    <span>{w.usd ? dollars(w.usd) : `${tokens(w.tokens)} tokens`}</span>
                  </li>
                ))}
                <li className="m-split">
                  <span>All of it</span>
                  <span>{a.tokens ? `${a.missing ? "from " : ""}${tokens(a.tokens)} tokens` : "not counted"}</span>
                </li>
              </ul>
            ) : null}
          </Fragment>
        ))}
      </div>
      <p className="m-note left small">
        {`${missing ? "At least " : ""}${tokens(total.tokens)} tokens in total, at API prices.`} With a subscription you don't pay it extra.
        {again > 0.5 ? ` ${Math.round(again * 100)}% of the tokens are cheap re-reading.` : ""}
        {missing ? ` ${missing} ${missing === 1 ? "turn has" : "turns have"} no count, so it is more.` : ""}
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
      <p className="m-foot">
        {time}{" "}
        <button type="button" className="m-used" disabled={!spend?.models.length} onClick={() => setOpen(true)} aria-label="What this run used">
          {/* Free models cost nothing, so there the tokens are the number. */}
          <b>{spend ? (spend.total.usd || !spend.total.tokens ? `${dollars(spend.total.usd)}${atLeast(spend) ? "+" : ""}` : `${tokens(spend.total.tokens)} tokens`) : spend === null ? "?" : "…"}</b>
          <ChevronRightIcon aria-hidden />
        </button>
      </p>
      {open && spend ? (
        <Sheet title={`${atLeast(spend) ? "At least " : ""}${dollars(spend.total.usd)} in total`} onClose={() => setOpen(false)}>
          <SpendList spend={spend} />
        </Sheet>
      ) : null}
    </>
  );
}
