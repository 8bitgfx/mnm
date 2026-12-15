// The panel as a dock on the right of T3 Code's window: folded to a rail, or open and as wide as you drag it.
import { useEffect, useRef, type KeyboardEvent } from "react";

import { useMediaQuery } from "./media";
import { PanelBody, Rail } from "./PanelBody";
import { clampWidth, PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, useInspectorUi } from "./store";

const RAIL_WIDTH = 50;

function Resizer() {
  const width = useInspectorUi((s) => s.width);
  const setWidth = useInspectorUi((s) => s.setWidth);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const end = () => {
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowLeft" ? 24 : e.key === "ArrowRight" ? -24 : 0;
    if (!step) return;
    e.preventDefault();
    setWidth(width + step);
  };
  return (
    <div
      className="m-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize"
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuemax={PANEL_MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, width };
      }}
      onPointerMove={(e) => {
        if (drag.current) setWidth(drag.current.width + drag.current.x - e.clientX);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKey}
    />
  );
}

export function Dock() {
  const open = useInspectorUi((s) => s.open);
  const width = useInspectorUi((s) => s.width);
  // In a small window it floats over the chat instead of squeezing it.
  const narrow = useMediaQuery("(max-width: 1099px)");
  const taken = open && !narrow ? width : RAIL_WIDTH;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells T3's window-pinned buttons how much room the dock takes
  useEffect(() => {
    document.documentElement.style.setProperty("--mnm-dock", `${taken}px`);
  }, [taken]);
  return (
    <aside aria-label="Swarm" data-mnm="" className="m-dock" data-open={open || undefined} data-narrow={narrow || undefined} style={{ width: taken }}>
      <div className="m-dock-rail" inert={open}>
        <Rail />
      </div>
      <div className="m-dock-body" inert={!open} style={{ width: clampWidth(width) }}>
        {narrow ? null : <Resizer />}
        <PanelBody />
      </div>
    </aside>
  );
}
