import { useRef, useState, type PointerEvent, type ReactNode } from "react";

import { useMountEffect } from "./useMountEffect";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Slides up, and back down before it goes. Drag its top to close it.
 * The drag writes straight to the element, so it stays under the finger, and can be caught at any moment.
 */
export function Sheet(props: {
  title: string;
  full?: boolean;
  tint?: string;
  /** Before the title, and at the left end of the top. */
  mark?: ReactNode;
  lead?: ReactNode;
  /** What is in it fills the sheet and scrolls by itself. */
  bare?: boolean;
  onClose: () => void;
  /** Stays in sight at the bottom. */
  foot?: ReactNode;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ from: number; at: number; time: number; speed: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [closing, setClosing] = useState(false);

  const place = (y: number | null) => {
    const el = box.current;
    if (!el) return;
    el.style.transform = y === null ? "" : `translateY(${y}px)`;
    if (shade.current) shade.current.style.opacity = y === null ? "" : String(1 - Math.max(0, y) / el.offsetHeight);
  };
  const close = () => {
    clearTimeout(timer.current);
    setClosing(true);
    place(null);
    timer.current = setTimeout(props.onClose, still() ? 0 : 320);
  };
  // Keyboard focus moves into the sheet, and back when it closes.
  useMountEffect(() => {
    const before = document.activeElement;
    box.current?.focus({ preventScroll: true });
    return () => {
      clearTimeout(timer.current);
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  });

  const grab = (e: PointerEvent<HTMLElement>) => {
    const el = box.current;
    if (!el || (e.target as Element).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // Caught mid-slide: carry on from where it is now.
    const now = new DOMMatrix(getComputedStyle(el).transform).m42;
    clearTimeout(timer.current);
    setClosing(false);
    el.dataset.dragging = "";
    place(now);
    drag.current = { from: e.clientY - now, at: e.clientY, time: e.timeStamp, speed: 0 };
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    d.speed = (e.clientY - d.at) / Math.max(1, e.timeStamp - d.time);
    d.at = e.clientY;
    d.time = e.timeStamp;
    const y = e.clientY - d.from;
    place(y < 0 ? y / 6 : y);
  };
  const drop = () => {
    const d = drag.current;
    const el = box.current;
    if (!d || !el) return;
    drag.current = null;
    delete el.dataset.dragging;
    if (d.speed > 0.5 || (d.at - d.from > el.offsetHeight * 0.4 && d.speed > -0.2)) close();
    else place(null);
  };

  return (
    <div className={props.full ? "m-sheet full" : "m-sheet"} data-closing={closing || undefined}>
      <button ref={shade} type="button" className="m-shade" aria-label="Close" tabIndex={-1} onClick={close} />
      <div
        ref={box}
        role="dialog"
        aria-modal
        aria-label={props.title}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Tab") {
            // Round and round inside the sheet, never to what lies under it.
            const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button, a, input, textarea, summary")].filter((x) => !x.hasAttribute("disabled") && x.tabIndex >= 0 && !x.closest("[inert]") && x.checkVisibility());
            const edge = e.shiftKey ? all[0] : all.at(-1), at = document.activeElement;
            if (all.length && (at === edge || (e.shiftKey && at === e.currentTarget))) {
              e.preventDefault();
              (e.shiftKey ? all.at(-1) : all[0])?.focus();
            }
            return;
          }
          if (e.key !== "Escape") return;
          e.stopPropagation();
          close();
        }}
      >
        {props.tint ? <i className="m-tint" style={{ color: props.tint }} aria-hidden /> : null}
        <header onPointerDown={grab} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
          <i className="m-grab" aria-hidden />
          {props.lead ? <div className="m-lead">{props.lead}</div> : null}
          <h2>
            {props.mark}
            {props.title}
          </h2>
          <button type="button" className="m-done" onClick={close}>
            Done
          </button>
        </header>
        {props.bare ? props.children : <div className="m-scroll m-inner">{props.children}</div>}
        {props.foot ? <footer>{props.foot}</footer> : null}
      </div>
    </div>
  );
}
