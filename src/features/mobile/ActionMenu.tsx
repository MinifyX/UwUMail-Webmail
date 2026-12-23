import { ContextMenu, type ContextMenuEntry } from "@uwusuite/design";
import type { LucideIcon } from "lucide-react";

/** An action for the phone's menus; groups are lists, separated by lines. */
export interface PhoneAction {
  id: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
}

/** The groups in order, empty ones left out, a line between the others. */
export function menuEntries(groups: PhoneAction[][]): ContextMenuEntry[] {
  return groups
    .filter((group) => group.length > 0)
    .flatMap((group, index) => [
      ...(index > 0 ? (["separator"] as const) : []),
      ...group.map(({ label, icon, onSelect, danger }) => ({ label, icon, onSelect, danger })),
    ]);
}

/**
 * The suite's context menu (iOS glass menu, Android bottom sheet) over the whole window. The
 * webmail has no design MobileShell to render into, so a fixed layer stands in for it while open.
 */
export function ActionMenu({
  open,
  onClose,
  groups,
  at,
  label,
}: {
  open: boolean;
  onClose: () => void;
  groups: PhoneAction[][];
  at?: { x: number; y: number };
  label: string;
}) {
  if (!open) return null;
  return (
    <div
      // Long menus: the glass menu starts 64 px down but may be as high as the window (Design follow-up).
      // Solid behind the rows: outside the MobileShell the glass let the page show through sharply (Design follow-up).
      className="fixed inset-0 z-40 [&_.uwu-menu]:max-h-[calc(100%-5rem-var(--uwu-safe-bottom))] [&_.uwu-menu]:bg-elevated"
      // The Android sheet doesn't close from beside it; a menu should (Design follow-up).
      onClick={(event) => (event.target as Element).classList.contains("uwu-scrim") && onClose()}
    >
      <ContextMenu open onClose={onClose} items={menuEntries(groups)} at={at} label={label} />
    </div>
  );
}
