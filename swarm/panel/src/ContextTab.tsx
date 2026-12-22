// Settings tab for MCP, plugin, skill, and optional built-in tool loading in swarm worktrees.
// Modes: off (unavailable), demand (loaded on request only), on (always auto-loaded). Locked core items cannot be changed.
import { useState } from "react";

import { api } from "./api";
import { Group } from "./Choices";
import { useInspectorUi } from "./store";
import type { ContextItem, ContextMode, ContextResponse } from "./types";
import { useMountEffect } from "./useMountEffect";

const GROUPS: ReadonlyArray<{ kind: ContextItem["kind"]; title: string }> = [
  { kind: "mcp", title: "MCP servers" },
  { kind: "plugin", title: "Plugins" },
  { kind: "skill", title: "Skills" },
  { kind: "tool", title: "Built-in tools" },
];

const MODES: ReadonlyArray<{ value: ContextMode; label: string }> = [
  { value: "off", label: "Off" },
  { value: "demand", label: "On demand" },
  { value: "on", label: "On" },
];

const normalize = (v: boolean | ContextMode | undefined, fallback: ContextMode): ContextMode => {
  if (v === true || v === "on") return "on";
  if (v === false || v === "off") return "off";
  if (v === "demand") return "demand";
  return fallback;
};

const noteOf = (item: ContextItem) => {
  if (item.locked) return item.uses > 0 ? `Required · used ${item.uses}× in MnM` : "Required · always on";
  if (item.core) return item.uses > 0 ? `Core · used ${item.uses}× in MnM` : "Core · on by default";
  if (item.uses > 0) return `Used ${item.uses}× in MnM`;
  return "Unused in MnM";
};

export function ContextTab({ overrides, onChange }: { overrides: Record<string, boolean | ContextMode>; onChange: (name: string, mode: ContextMode) => void }) {
  const base = useInspectorUi((s) => s.baseUrl);
  const [data, setData] = useState<ContextResponse | null>(null);
  const [err, setErr] = useState(false);

  useMountEffect(() => {
    void api
      .context(base)
      .then((res) => {
        setData(res);
        setErr(false);
      })
      .catch(() => setErr(true));
  });

  if (err && !data) {
    return <p className="m-note left">Couldn't load your MCPs and skills right now.</p>;
  }
  if (!data) {
    return <p className="m-note left">Checking what MnM actually uses…</p>;
  }

  return (
    <>
      <p className="m-note left">
        <strong>Off</strong> blocks it completely. <strong>On demand</strong> keeps it out of every turn until requested. <strong>On</strong> loads it automatically. Required items stay on.
      </p>
      {GROUPS.map(({ kind, title }) => {
        const list = data.items.filter((x) => x.kind === kind);
        if (!list.length) return null;
        return (
          <div key={kind}>
            <Group name={title} />
            <div className="m-list">
              {list.map((item) => {
                const mode: ContextMode = item.locked
                  ? "on"
                  : Object.hasOwn(overrides, item.name)
                    ? normalize(overrides[item.name], item.mode)
                    : item.mode;
                const at = MODES.findIndex((m) => m.value === mode);
                return (
                  <div key={`${kind}:${item.name}`} className="m-row" style={{ flexWrap: "wrap", gap: 8 }}>
                    <span className="grow">
                      {item.name}
                      <small>{noteOf(item)}</small>
                    </span>
                    {item.locked ? (
                      <small style={{ fontWeight: 600 }}>Required</small>
                    ) : (
                      <div
                        className="m-seg"
                        role="radiogroup"
                        aria-label={item.name}
                        style={{ ["--n" as string]: MODES.length, ["--at" as string]: at, width: 196, flex: "none" }}
                      >
                        {MODES.map((m) => (
                          <button
                            key={m.value}
                            type="button"
                            role="radio"
                            aria-checked={mode === m.value}
                            style={{ minHeight: 30, fontSize: 12 }}
                            onClick={() => onChange(item.name, m.value)}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </>
  );
}
