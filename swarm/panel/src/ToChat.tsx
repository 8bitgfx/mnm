// Puts words in the user's own chat, which is where a job starts. It sends nothing: that is their Enter.
import { useState, type ReactNode } from "react";

import { folderName, sameFolder, useHost } from "./host";
import type { Mode } from "./types";

const LEAD: Record<Mode, string> = { plan: "Ask MnM", build: "Build this with MnM" };

/** `project`: named when it isn't the one the chat is about. */
export function ToChat(props: { text: string; mode: Mode; project?: string | null; className: string; children: ReactNode }) {
  const host = useHost();
  const [said, setSaid] = useState("");
  const put = async () => {
    const there = props.project && host.current && !sameFolder(props.project, host.current) ? ` (in ${folderName(props.project)})` : "";
    const words = `${LEAD[props.mode]}${there}: ${props.text}`;
    if (host.say?.(words)) return setSaid("It's in your chat. Press Enter there to send it.");
    try {
      await navigator.clipboard.writeText(words);
      setSaid("Copied. Paste it in your chat.");
    } catch {
      setSaid("Couldn't copy it. Type it in your chat.");
    }
  };
  return (
    <>
      <button type="button" className={props.className} onClick={() => void put()}>
        {props.children}
      </button>
      <p role="status" className="m-note" hidden={!said}>
        {said}
      </p>
    </>
  );
}
