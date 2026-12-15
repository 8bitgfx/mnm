// The switch that puts this project's notes into its own repository.
import { useState } from "react";

import { api } from "./api";
import { Name } from "./Choices";
import { folderName } from "./host";
import { SHARE_INFO } from "./options";
import { useInspectorUi } from "./store";
import type { Sharing } from "./types";
import { Switch } from "./ui";
import { useMountEffect } from "./useMountEffect";

export function Share({ project }: { project: string }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useMountEffect(() => void api.sharing(base, project).then(setSharing, () => {}));
  // Not a git project, or an older MnM: there is nothing to share.
  if (!sharing) return null;

  const flip = async (on: boolean) => {
    setFailed(null);
    try {
      setSharing(await api.setSharing(base, project, on));
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
  };
  const { on, there } = sharing;
  return (
    <div className="m-row">
      <div className="grow">
        <Name name="Share notes in this repo" info={SHARE_INFO} />
        <small>
          {folderName(project)}
          {on ? ". In mnm-notes, with your next commit" : there ? `. ${there} shared ${there === 1 ? "note" : "notes"} here already` : ""}
        </small>
        {failed ? (
          <small role="alert" style={{ color: "var(--m-red)" }}>
            {failed}
          </small>
        ) : null}
      </div>
      <Switch on={on} label="Share notes in this repo" onChange={(v) => void flip(v)} />
    </div>
  );
}
