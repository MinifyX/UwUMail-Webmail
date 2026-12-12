import { Icon, type MenuEntry, type MenuItem } from "@uwusuite/design";
import clsx from "clsx";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface ContextMenuProps {
  /** Where the menu opens, in viewport pixels; null while it is closed. */
  at: { x: number; y: number } | null;
  /** Items, `"separator"` lines and `{ heading }` entries that start a labelled section, as in the design's Menu. */
  items: MenuEntry[];
  onClose: () => void;
  label?: string;
}

/**
 * The same popup list, opened at a point: a right click, a long press, or the corner of a "…"
 * button. It is drawn above everything else, so a scrolling sidebar doesn't cut it off.
 */
export function ContextMenu({ at, items, onClose, label }: ContextMenuProps) {
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  // Where the focus goes back to once the menu closes, so the keyboard stays where it was.
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    close.current = onClose;
  });

  useLayoutEffect(() => {
    if (!at || !list.current) {
      setPosition(null);
      return;
    }
    const { width, height } = list.current.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)),
      top: at.y + height > window.innerHeight - 8 ? Math.max(8, at.y - height) : at.y,
    });
  }, [at]);

  useEffect(() => {
    if (!at) return;
    opener.current = document.activeElement as HTMLElement | null;
    list.current?.querySelector<HTMLButtonElement>("[role^=menuitem]")?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!list.current?.contains(event.target as Node)) close.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      event.stopPropagation();
      event.preventDefault();
      close.current();
      opener.current?.focus();
    };
    const onAway = () => close.current();
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onAway);
    window.addEventListener("blur", onAway);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onAway);
      window.removeEventListener("blur", onAway);
    };
  }, [at]);

  if (!at) return null;
  const moveFocus = (step: number) => {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  };
  const choose = (item: MenuItem) => {
    onClose();
    // Before the action, so one that opens a dialog can still move the focus on.
    opener.current?.focus();
    item.onSelect();
  };
  return createPortal(
    <div
      ref={list}
      role="menu"
      aria-label={label}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          moveFocus(event.key === "ArrowDown" ? 1 : -1);
        }
      }}
      // Unmeasured it stays see-through, not hidden: hidden elements can't take the focus.
      style={position ?? { left: at.x, top: at.y, opacity: 0 }}
      className="fixed z-50 flex max-h-[calc(100dvh-16px)] w-max max-w-[min(320px,calc(100vw-16px))] min-w-[200px] animate-pop flex-col overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface p-1.5 text-ink shadow-float"
    >
      {sections(items).map((section, sectionIndex) =>
        section.heading === undefined ? (
          <Entries key={sectionIndex} entries={section.entries} choose={choose} />
        ) : (
          <div
            key={sectionIndex}
            role="group"
            aria-labelledby={`${id}-h${sectionIndex}`}
            className={clsx("flex flex-col", sectionIndex > 0 && "mt-1 border-t border-hairline pt-1")}
          >
            <p
              id={`${id}-h${sectionIndex}`}
              role="presentation"
              className="px-3 pt-1.5 pb-1 text-badge font-bold tracking-wide text-muted uppercase"
            >
              {section.heading}
            </p>
            <Entries entries={section.entries} choose={choose} />
          </div>
        ),
      )}
    </div>,
    document.body,
  );
}

/** Splits the entries at their headings; what comes before the first heading has none. */
function sections(items: MenuEntry[]) {
  const result: { heading?: ReactNode; entries: (MenuItem | "separator")[] }[] = [{ entries: [] }];
  for (const item of items) {
    if (item !== "separator" && "heading" in item) result.push({ heading: item.heading, entries: [] });
    else result[result.length - 1]!.entries.push(item);
  }
  return result.filter((section) => section.heading !== undefined || section.entries.length > 0);
}

function Entries({ entries, choose }: { entries: (MenuItem | "separator")[]; choose: (item: MenuItem) => void }) {
  return entries.map((item, index) =>
    item === "separator" ? (
      <hr key={index} role="separator" className="mx-2 my-1 shrink-0 border-hairline" />
    ) : (
      <button
        key={index}
        type="button"
        role="menuitem"
        disabled={item.disabled}
        onClick={() => choose(item)}
        className={clsx(
          "flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-meta font-medium break-words hover:bg-pink-tint/60 focus:bg-pink-tint/60 focus:outline-none disabled:opacity-50",
          item.danger && "text-danger-ink",
        )}
      >
        {item.icon && <Icon icon={item.icon} className={item.danger ? undefined : "text-muted"} />}
        {item.label}
      </button>
    ),
  );
}
