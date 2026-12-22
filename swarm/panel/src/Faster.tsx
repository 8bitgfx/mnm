// Faster modes: which of the user's AIs may answer faster for more money, and which roles may use that. Off until the user allows it.
import { Segment } from "./Choices";
import { capOf, FASTER_INFO, speedChoices, SPEEDS } from "./options";
import type { DeepPartial } from "./save";
import type { ProviderInfo, SwarmConfig } from "./types";
import { AiLogo } from "./ui";

type Role = { readonly id: keyof NonNullable<NonNullable<SwarmConfig["speed"]>["roles"]>; readonly name: string };

export function Faster({ providers, roles, config, save }: { providers: ReadonlyArray<ProviderInfo>; roles: ReadonlyArray<Role>; config: SwarmConfig; save: (next: DeepPartial<SwarmConfig>) => void }) {
  const able = providers.filter((p) => p.speeds?.length);
  if (!able.length) return <p className="m-note left">None of your AIs offers a faster mode in T3 Code right now.</p>;
  const allowed = able.map((p) => capOf(config.speed?.providers?.[p.id] ?? "off", p.speeds!));
  const top = SPEEDS.findLast((s) => allowed.includes(s)) ?? "off";
  // A role can only go as fast as the fastest AI may.
  const forRoles = speedChoices(SPEEDS.filter((s) => s !== "off" && able.some((p, i) => p.speeds!.includes(s) && SPEEDS.indexOf(s) <= SPEEDS.indexOf(allowed[i]!))));
  return (
    <>
      <p className="m-note left">{FASTER_INFO}</p>
      <div className="m-list">
        {able.map((p, i) => (
          <div key={p.id} className="m-row m-speed">
            <AiLogo model={p.id} size={26} />
            <span className="grow">{p.name}</span>
            <Segment label={`Fastest mode of ${p.name}`} choices={speedChoices(p.speeds!)} at={speedChoices(p.speeds!).findIndex((c) => c.value === allowed[i])} onPick={(v) => save({ speed: { providers: { [p.id]: v } } })} />
          </div>
        ))}
      </div>
      {top === "off" ? null : (
        <>
          <p className="m-note left">The most each role may use. The lower of the two limits counts.</p>
          <div className="m-list">
            {roles.map((r) => (
              <div key={r.id} className="m-row m-speed">
                <span className="grow">{r.name}</span>
                <Segment label={`Fastest mode for ${r.name}`} choices={forRoles} at={forRoles.findIndex((c) => c.value === capOf(config.speed?.roles?.[r.id] ?? "ultrafast", forRoles.map((x) => x.value)))} onPick={(v) => save({ speed: { roles: { [r.id]: v } } })} />
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
