// The user's keys, such as one for Hugging Face: what is saved, a new one, and taking one away. A value goes in here and is never shown again.
import { useState } from "react";

import { api } from "./api";
import { Group } from "./Choices";
import { whyNot } from "./failed";
import { KeyPopup } from "./KeyPopup";
import { changeKeys } from "./live";
import { when } from "./plain";
import { Sheet } from "./Sheet";
import { useInspectorData } from "./store";
import type { SavedKey } from "./types";
import { intoView } from "./ui";

function Row({ saved, busy, onRemove }: { saved: SavedKey; busy: boolean; onRemove: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <div className="m-row">
      <div className="grow">
        <span className="m-keyname">{saved.name}</span>
        {saved.about ? <small>{saved.about}</small> : null}
        <small>{saved.used ? `Last used ${when(saved.used)}` : "Not used yet"}</small>
        {saved.safe ? null : <small className="m-err">Not encrypted: this computer has no safe place for keys.</small>}
      </div>
      <button type="button" className="m-done" data-danger={sure || undefined} aria-label={sure ? `Yes, remove ${saved.name}` : `Remove ${saved.name}`} disabled={busy} onBlur={() => setSure(false)} onClick={() => (sure ? onRemove() : setSure(true))}>
        {sure ? "Sure?" : "Remove"}
      </button>
    </div>
  );
}

export function Keys({ onClose }: { onClose: () => void }) {
  const keys = useInspectorData((s) => s.keyring?.keys) ?? [];
  const asks = useInspectorData((s) => s.keyring?.asks) ?? [];
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [about, setAbout] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const change = async (what: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      setSaved(await what());
    } catch (e) {
      setError(whyNot(e));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const r = await changeKeys((b) => api.keySave(b, name, value, about));
    setName("");
    setValue("");
    setAbout("");
    return `Saved as ${r.saved}.`;
  };
  const remove = async (key: string) => {
    await changeKeys((b) => api.keyRemove(b, key));
    return `${key} is removed. To make it worthless, delete it on the page it came from too.`;
  };
  const had = keys.some((k) => k.name === name.trim().toUpperCase());
  return (
    <Sheet title="Keys" full onClose={onClose}>
      <p className="m-note m-keynote">Give a key once and MnM keeps it. Your agents can use it, and MnM hides it in what their commands print.</p>
      {asks.map((a) => (
        <KeyPopup key={`${a.name} ${a.at}`} ask={a} />
      ))}
      {keys.length ? (
        <div className="m-list">
          {keys.map((k) => (
            <Row key={k.name} saved={k} busy={busy} onRemove={() => void change(() => remove(k.name))} />
          ))}
        </div>
      ) : null}
      <Group name="Add a key" />
      <form
        className="m-card m-keyform"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && value.trim()) void change(save);
        }}
      >
        <div className="m-key">
          <input autoComplete="off" spellCheck={false} aria-label="Name" placeholder="Name, such as Hugging Face" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="m-key">
          <input type="password" autoComplete="off" spellCheck={false} aria-label="Key" placeholder="Paste the key" value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <div className="m-key">
          <input autoComplete="off" aria-label="What it is for" placeholder="What it is for (optional)" maxLength={200} value={about} onChange={(e) => setAbout(e.target.value)} />
        </div>
        <button type="submit" className="m-btn main" disabled={busy || !name.trim() || !value.trim()}>
          {had ? "Replace" : "Save"}
        </button>
      </form>
      {error ? (
        <p role="alert" className="m-err" ref={intoView}>
          {error}
        </p>
      ) : null}
      <p role="status" className="m-note">
        {saved}
      </p>
      <p className="m-note">Or tell your agent: &quot;Ask me for my Hugging Face key&quot;. A popup then asks you for it.</p>
    </Sheet>
  );
}
