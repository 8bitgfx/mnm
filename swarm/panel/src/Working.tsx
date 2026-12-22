// While a run goes on: who is at work and on what, one line each.
import { modelName } from "./brands";
import { standing, type Orb } from "./cast";
import { AiLogo } from "./ui";

/** How many at work are named here. The rest are on the stage. */
const MOST = 4;

export function Working({ orbs, onPick }: { orbs: ReadonlyArray<Orb>; onPick: (o: Orb) => void }) {
  const busy = orbs.filter((o) => o.name && (o.state === "working" || o.state === "retrying"));
  return busy.length ? (
    <section className="m-working" aria-label="Working now">
      <h3 className="m-group">Working now</h3>
      <div className="m-list">
        {busy.slice(0, MOST).map((o) => (
          <button key={o.key} type="button" className="m-row" onClick={() => onPick(o)} title={modelName(o.model)}>
            <AiLogo model={o.model} size={28} />
            <span className="grow">
              <span className="m-one">{o.name}</span>
              <small className="m-one">{o.state === "retrying" ? standing(o) : o.doing === o.name ? modelName(o.model) : o.doing}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  ) : null;
}
