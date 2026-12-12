import { Menu, type MenuEntry } from "@uwusuite/design";

interface ContextMenuProps {
  /** Where the menu opens, in viewport pixels; null while it is closed. */
  at: { x: number; y: number } | null;
  /** Items, `"separator"` lines, `{ heading }` and `{ note }` entries, as in the design's Menu. */
  items: MenuEntry[];
  onClose: () => void;
}

/** The design's Menu, opened at a point: a right click, a long press, or the corner of a "…" button. */
export function ContextMenu({ at, items, onClose }: ContextMenuProps) {
  if (!at) return null;
  return <Menu open at={at} items={items} onOpenChange={(open) => !open && onClose()} />;
}
