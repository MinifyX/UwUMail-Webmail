import { IconButton, ICONS } from "@uwusuite/design";
import clsx from "clsx";
import { useMemo } from "react";
import type { NewsItem } from "@/backend/types";
import { useT } from "@/i18n";
import { useBackLayer } from "@/lib/backStack";
import { useIsPhone, useMediaQuery } from "@/lib/device";
import { useHotkeys, type HotkeyMap } from "@/lib/hotkeys";
import { useUi } from "@/state/ui";
import { NEWS_SEARCH_ID, NewsList, useViewTitle, useVisibleNews } from "./NewsList";
import { NewsReader } from "./NewsReader";
import { NewsSidebar } from "./NewsSidebar";
import { useNewsUi } from "./state";
import { useNewsActions } from "./useNews";

/** Wide enough for the sidebar beside the list and the reader. */
const ROOM_FOR_SIDEBAR = "(min-width: 1100px)";

/** Keys like the mail's: j/k to move, m read, s star, o or Enter the article, / to search. */
function useNewsHotkeys(items: NewsItem[]) {
  const actions = useNewsActions();
  const map = useMemo<HotkeyMap>(() => {
    const ui = () => useNewsUi.getState();
    const selected = () => items.find((item) => item.id === ui().selectedId);
    const step = (delta: number) => {
      const ids = items.map((item) => item.id);
      const current = ids.indexOf(ui().selectedId ?? "");
      const next = ids[Math.max(0, Math.min(ids.length - 1, current < 0 ? 0 : current + delta))];
      if (next)
        ui().select(
          next,
          items.find((item) => item.id === next),
        );
    };
    const open = () => {
      const link = selected()?.link;
      if (link) window.open(link, "_blank", "noopener,noreferrer");
    };
    return {
      j: () => step(1),
      k: () => step(-1),
      ArrowDown: () => step(1),
      ArrowUp: () => step(-1),
      Enter: () => {
        if (!ui().selectedId) step(1);
      },
      o: open,
      m: () => {
        const item = selected();
        if (item) void actions.setRead(item, !item.isRead);
      },
      s: () => {
        const item = selected();
        if (item) void actions.toggleStar(item);
      },
      "/": () => document.getElementById(NEWS_SEARCH_ID)?.focus(),
      "g m": () => useUi.getState().setSection("mail"),
      "g i": () => useUi.getState().setView({ kind: "unified", role: "inbox" }),
      "mod+,": () => useUi.getState().openSettings(),
      "?": () => useUi.getState().setShortcutsOpen(true),
      Escape: () => {
        if (useUi.getState().folderDrawerOpen) useUi.getState().setFolderDrawerOpen(false);
        else ui().select(null);
      },
    };
  }, [items, actions]);
  useHotkeys(map, { repeat: ["j", "k", "ArrowDown", "ArrowUp"] });
}

/** News, where the mail list and reader would be. Phones get the list, then one item. */
export function NewsShell() {
  const phone = useIsPhone();
  const { items } = useVisibleNews();
  useNewsHotkeys(items);
  const selectedId = useNewsUi((s) => s.selectedId);
  const picked = useNewsUi((s) => s.picked);
  // The list's copy has the current marks; the picked one stays while the list no longer has it.
  const selected = useMemo(
    () => items.find((item) => item.id === selectedId) ?? (picked?.id === selectedId ? picked : null),
    [items, selectedId, picked],
  );
  return phone ? <PhoneNews selected={selected} /> : <DesktopNews selected={selected} />;
}

function ListHeader({ onMenu }: { onMenu?: () => void }) {
  const { t } = useT();
  const title = useViewTitle();
  return (
    <div className="flex items-center gap-1">
      {onMenu && <IconButton icon={ICONS.menu} label={t("news.menu")} onClick={onMenu} className="-ml-1" />}
      <h1 className="min-w-0 flex-1 truncate text-title leading-tight font-extrabold tracking-[-0.01em]">{title}</h1>
    </div>
  );
}

function Drawer({ onClose, phone }: { onClose: () => void; phone?: boolean }) {
  const { t } = useT();
  return (
    <div className={clsx(phone ? "fixed" : "absolute", "inset-0 z-30 flex")} role="presentation">
      <button
        type="button"
        aria-label={t("common.close")}
        onClick={onClose}
        className="absolute inset-0 animate-fade bg-backdrop"
      />
      <div className="relative w-[300px] max-w-[85vw] animate-slide-up overflow-hidden rounded-r-dialog bg-surface shadow-float">
        <NewsSidebar className={clsx(phone && "pt-[calc(0.75rem+env(safe-area-inset-top))]")} onNavigate={onClose} />
      </div>
    </div>
  );
}

function DesktopNews({ selected }: { selected: NewsItem | null }) {
  const room = useMediaQuery(ROOM_FOR_SIDEBAR);
  const drawerOpen = useUi((s) => s.folderDrawerOpen);
  const setDrawerOpen = useUi((s) => s.setFolderDrawerOpen);
  const selectedId = useNewsUi((s) => s.selectedId);
  return (
    <div className="relative flex min-h-0 flex-1 gap-3 pr-3 pb-3">
      {room && <NewsSidebar className="min-h-0 w-[240px] shrink-0" />}
      <div className="flex min-w-0 flex-1 overflow-hidden rounded-card border border-hairline bg-surface">
        <NewsList
          header={<ListHeader onMenu={room ? undefined : () => setDrawerOpen(true)} />}
          className={clsx(
            "border-hairline lg:border-r",
            selectedId ? "hidden w-[380px] shrink-0 lg:flex" : "w-full shrink-0 lg:w-[380px]",
          )}
        />
        <NewsReader
          item={selected}
          className={clsx("min-w-0 flex-1", !selectedId && "max-lg:hidden")}
          onBack={() => useNewsUi.getState().select(null)}
        />
      </div>
      {drawerOpen && !room && <Drawer onClose={() => setDrawerOpen(false)} />}
    </div>
  );
}

function PhoneNews({ selected }: { selected: NewsItem | null }) {
  const selectedId = useNewsUi((s) => s.selectedId);
  const drawerOpen = useUi((s) => s.folderDrawerOpen);
  const setDrawerOpen = useUi((s) => s.setFolderDrawerOpen);
  useBackLayer(drawerOpen, () => setDrawerOpen(false));
  useBackLayer(selectedId !== null, () => useNewsUi.getState().select(null));
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-surface">
      {selectedId ? (
        <NewsReader item={selected} className="h-full" onBack={() => useNewsUi.getState().select(null)} />
      ) : (
        <NewsList className="h-full" header={<ListHeader onMenu={() => setDrawerOpen(true)} />} />
      )}
      {drawerOpen && <Drawer phone onClose={() => setDrawerOpen(false)} />}
    </div>
  );
}
