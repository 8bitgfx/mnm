// What didn't work, one card each: a plain sentence of what it means, the tests it was about, what the AI wrote, and the log behind a toggle.
import { Md } from "./Md";
import { Names } from "./Proof";
import type { Failure } from "./record";
import { explain } from "./failures";

export function Trouble({ f }: { f: Failure }) {
  const { lead, names, text, log } = explain(f);
  return (
    <div className="m-quote m-trouble">
      <p className="m-trouble-head">
        <b>{f.what}</b>
        {f.fixed ? <span className="m-fixed">Fixed later</span> : null}
      </p>
      {lead ? <p>{lead}</p> : null}
      {names.length ? <Names all={names} /> : null}
      {text ? <Md text={text} short /> : null}
      {log ? (
        <details className="m-tech">
          <summary>Technical details</summary>
          <pre>{log}</pre>
        </details>
      ) : null}
    </div>
  );
}
