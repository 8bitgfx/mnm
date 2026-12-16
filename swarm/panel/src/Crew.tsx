// Everybody who works for one boss, for when the stage has no room for all of them. A tap opens the person.
import { modelName } from "./brands";
import { standing, type Orb } from "./cast";
import { RANK } from "./seats";
import { Sheet } from "./Sheet";
import { AiLogo } from "./ui";

export function Crew({ boss, team, onPick, onClose }: { boss: Orb; team: ReadonlyArray<Orb>; onPick: (o: Orb) => void; onClose: () => void }) {
  return (
    <Sheet title={boss.name} onClose={onClose}>
      <div className="m-list">
        {team
          .toSorted((a, b) => RANK[a.state] - RANK[b.state] || a.nth - b.nth)
          .map((o) =>
            o.state === "ghost" ? (
              <div key={o.key} className="m-row">
                <span className="m-empty" />
                <span className="grow">
                  <span className="m-one">{o.name}</span>
                  <small>{standing(o)}</small>
                </span>
              </div>
            ) : (
              <button key={o.key} type="button" className="m-row" onClick={() => onPick(o)}>
                <AiLogo model={o.model} size={30} />
                <span className="grow">
                  <span className="m-one">{o.name}</span>
                  <small>
                    {modelName(o.model)}. {standing(o)}
                  </small>
                </span>
              </button>
            ),
          )}
      </div>
    </Sheet>
  );
}
