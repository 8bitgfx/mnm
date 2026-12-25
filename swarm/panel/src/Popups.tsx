// What agents ask the user for outside of a job's questions: a key, or a mod. One card at a time in the corner of T3 Code, also while the panel is folded.
// One that was put away goes on waiting in the menu, under Keys or Mods.
import { useState } from "react";
import { createPortal } from "react-dom";

import { KeyPopup } from "./KeyPopup";
import { ModPopup } from "./ModPopup";
import { useInspectorData } from "./store";

export function Popups() {
  const keys = useInspectorData((s) => s.keyring?.asks) ?? [];
  const mods = useInspectorData((s) => s.mods) ?? [];
  const down = useInspectorData((s) => s.server === "down");
  const [later, setLater] = useState<ReadonlyArray<string>>([]);
  // Each question gets a box of its own, so a key never ends up under another name.
  const all = [
    ...keys.map((ask) => ({ id: `${ask.name} ${ask.at}`, ask })),
    ...mods.flatMap((mod) => (mod.ask && (mod.state === "waiting" || mod.update) ? [{ id: `${mod.id} ${mod.ask.at}`, mod }] : [])),
  ].filter((x) => !later.includes(x.id));
  const [one] = all;
  if (down || !one) return null;
  const placed = { more: all.length - 1, onLater: () => setLater([...later, one.id]) };
  return createPortal("ask" in one ? <KeyPopup key={one.id} ask={one.ask} {...placed} /> : <ModPopup key={one.id} mod={one.mod} {...placed} />, document.body);
}
