// Puts words in the box for a new job, and the cursor with them. It sends nothing.
import { change } from "./options";
import { useInspectorUi } from "./store";
import type { Mode } from "./types";

export function refill(from: Element, text: string, mode: Mode, project?: string | null) {
  const { options, setGoal, setOptions, setProject } = useInspectorUi.getState();
  setGoal(text);
  setOptions(change(options, { mode }));
  if (project) setProject(project);
  from.closest(".m-panel")?.querySelector<HTMLElement>(".m-compose textarea")?.focus();
}
