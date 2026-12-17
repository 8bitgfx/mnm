import { CheckIcon, FolderIcon, FolderOpenIcon } from "lucide-react";
import { useState } from "react";

import { folderName, sameFolder, useHost } from "./host";
import { Sheet } from "./Sheet";

/** Pick a project from the list, or any folder on the computer. */
export function Projects(props: {
  selected: string | null;
  onPick: (path: string) => void;
  onClose: () => void;
}) {
  const host = useHost();
  const [failed, setFailed] = useState(false);
  const known = host.projects.some((p) => sameFolder(p.path, props.selected));
  const rows =
    props.selected && !known
      ? [{ name: folderName(props.selected), path: props.selected }, ...host.projects]
      : host.projects;
  const browse = async () => {
    setFailed(false);
    try {
      const path = await host.pickFolder?.(props.selected);
      if (path) props.onPick(path);
    } catch {
      setFailed(true);
    }
  };
  return (
    <Sheet title="Project" onClose={props.onClose}>
      {rows.length ? (
        <div className="m-list">
          {rows.map((p) => (
            <button key={p.path} type="button" className="m-row" aria-pressed={sameFolder(p.path, props.selected)} onClick={() => props.onPick(p.path)} title={p.path}>
              <span className="m-tile">
                <FolderIcon />
              </span>
              <span className="grow m-one">{p.name}</span>
              <CheckIcon className="m-tick" />
            </button>
          ))}
        </div>
      ) : null}
      {host.pickFolder ? (
        <div className="m-list" style={{ marginTop: rows.length ? 16 : 0 }}>
          <button type="button" className="m-row" onClick={() => void browse()}>
            <span className="m-tile plain">
              <FolderOpenIcon />
            </span>
            <span className="grow">
              Choose another folder
            </span>
          </button>
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className="m-err">
          The folder window didn't open. Try again.
        </p>
      ) : null}
    </Sheet>
  );
}
