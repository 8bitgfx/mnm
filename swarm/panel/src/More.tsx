// The top bar's "More" button (⋯): what isn't about the job on screen, in one small menu: History and Library, then Mods, Keys and Settings, and Stop.
import { EllipsisIcon } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";

export interface MoreItem {
  readonly label: string;
  readonly icon: ReactNode;
  readonly onPick: () => void;
  /** So many in there wait for the user. Nothing shows for 0. */
  readonly count?: number;
  /** What waits in there is worth a mark on the button too. */
  readonly mark?: boolean;
  /** Starts a new group: a line stands above it. */
  readonly apart?: boolean;
  /** Stops or deletes something: set apart at the bottom, in red. */
  readonly danger?: boolean;
}

/** How many wait for the user. */
export const Waiting = ({ n }: { n: number }) => (
  <span className="m-count" aria-label={`${n} ${n === 1 ? "waits" : "wait"} for you`}>
    {n}
  </span>
);

/** The browser's own popover: on top of everything, closes on a click elsewhere or Escape. */
export function More({ items }: { items: ReadonlyArray<MoreItem> }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  if (!items.length) return null;
  const marked = items.some((i) => i.mark && i.count);
  const place = () => {
    const el = box.current, at = button.current?.getBoundingClientRect();
    if (!el || !at) return;
    Object.assign(el.style, { top: `${at.bottom + 4}px`, right: `${Math.max(8, innerWidth - at.right)}px`, left: "auto" });
  };
  const items_ = (e: { currentTarget: HTMLElement }) => [...e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]")];
  return (
    <>
      <button ref={button} type="button" className="m-icon" aria-label={marked ? "More. Something waits for you" : "More"} title="More" aria-haspopup="menu" popoverTarget={id}>
        <EllipsisIcon />
        {marked ? <i className="m-mark-dot" aria-hidden /> : null}
      </button>
      <div
        ref={box}
        id={id}
        popover="auto"
        role="menu"
        aria-label="More"
        className="m-menu"
        onBeforeToggle={(e) => e.newState === "open" && place()}
        onToggle={(e) => e.newState === "open" && box.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus()}
        onKeyDown={(e) => {
          // Escape closes this menu, not a sheet under it; the arrows go up and down.
          if (e.key === "Escape") e.stopPropagation();
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const all = items_(e), now = all.indexOf(document.activeElement as HTMLElement);
          all[(now + step + all.length) % all.length]?.focus();
        }}
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            data-apart={item.apart || undefined}
            data-danger={item.danger || undefined}
            onClick={() => {
              box.current?.hidePopover();
              item.onPick();
            }}
          >
            {item.icon}
            {item.label}
            {item.count ? <Waiting n={item.count} /> : null}
          </button>
        ))}
      </div>
    </>
  );
}
