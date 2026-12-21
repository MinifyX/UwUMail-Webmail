import { Button, Icon, IconButton, ICONS } from "@uwusuite/design";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import { useMemo } from "react";
import { useT } from "@/i18n";
import { useBackLayer } from "@/lib/backStack";
import { useIsPhone, useMediaQuery } from "@/lib/device";
import { useUi } from "@/state/ui";
import { JournalView } from "./Journal";
import { NotesView } from "./Notes";
import { PlannerView } from "./Planner";
import { ProcessedView } from "./Sorted";
import { openCapture, TASK_VIEWS, useSpaceUi, type SpaceView } from "./state";
import { TasksView } from "./Tasks";
import { YearReviewView } from "./YearReview";
import { useSpaceNotes, useSpaceTasks } from "./useSpace";

/** Wide enough for the sidebar beside the content. */
const ROOM_FOR_SIDEBAR = "(min-width: 900px)";

const ICON: Record<SpaceView, LucideIcon> = {
  inbox: ICONS.inbox,
  today: ICONS.lightTheme,
  soon: ICONS.time,
  planned: ICONS.calendar,
  someday: ICONS.cloud,
  planner: ICONS.agenda,
  journal: ICONS.notebook,
  yearReview: ICONS.history,
  notes: ICONS.note,
  processed: ICONS.ai,
};

/** How many open tasks each bucket holds; the inbox counts the captured notes too. */
function useCounts(): Partial<Record<SpaceView, number>> {
  const { data: tasks = [] } = useSpaceTasks();
  const { data: captured = [] } = useSpaceNotes({ state: "inbox" });
  return useMemo(() => {
    const counts: Partial<Record<SpaceView, number>> = { inbox: captured.length };
    for (const task of tasks) counts[task.bucket] = (counts[task.bucket] ?? 0) + 1;
    return counts;
  }, [tasks, captured]);
}

/** Capture, the task buckets, then planner, journal, year reviews and notes. */
export function SpaceSidebar({ className, onNavigate }: { className?: string; onNavigate?: () => void }) {
  const { t } = useT();
  const view = useSpaceUi((s) => s.view);
  const counts = useCounts();
  const entry = (id: SpaceView) => (
    <li key={id}>
      <button
        type="button"
        aria-current={view === id ? "page" : undefined}
        onClick={() => {
          useSpaceUi.getState().setView(id);
          if (id === "yearReview") useSpaceUi.setState({ yearReviewId: null });
          onNavigate?.();
        }}
        className={clsx(
          "flex h-9 w-full items-center gap-3 rounded-xl pr-3 pl-3 text-left text-body",
          view === id ? "bg-accent-tint text-accent-ink" : "hover:bg-accent-tint/50",
        )}
      >
        <Icon icon={ICON[id]} size="md" className="shrink-0 opacity-80" />
        <span className="min-w-0 flex-1 truncate font-medium">{t(`space.view.${id}`)}</span>
        {counts[id] ? <span className="text-caption text-muted tabular-nums">{counts[id]}</span> : null}
      </button>
    </li>
  );
  return (
    <nav className={clsx("flex h-full flex-col gap-4 px-3 pt-3 pb-3", className)} aria-label={t("space.title")}>
      <Button
        size="lg"
        icon={ICONS.add}
        onClick={() => {
          onNavigate?.();
          openCapture();
        }}
        className="w-full"
      >
        {t("space.capture")}
      </Button>
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1">
        <ul className="flex flex-col gap-0.5" aria-label={t("space.tasks")}>
          {TASK_VIEWS.map(entry)}
        </ul>
        <ul className="flex flex-col gap-0.5">
          {(["planner", "journal", "yearReview", "notes", "processed"] as const).map(entry)}
        </ul>
      </div>
    </nav>
  );
}

function Content({ onMenu }: { onMenu?: () => void }) {
  const { t } = useT();
  const view = useSpaceUi((s) => s.view);
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface" aria-labelledby="space-view-title">
      <div className="mx-auto flex w-full max-w-3xl items-center gap-1 px-4 pt-3 pb-3">
        {onMenu && <IconButton icon={ICONS.menu} label={t("space.menu")} onClick={onMenu} className="-ml-1" />}
        <h1
          id="space-view-title"
          className="min-w-0 flex-1 truncate text-title leading-tight font-extrabold tracking-[-0.01em]"
        >
          {t(`space.view.${view}`)}
        </h1>
        <IconButton icon={ICONS.note} label={t("space.capture")} onClick={openCapture} className="md:hidden" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        <div className="mx-auto max-w-[calc(48rem-2rem)]">
          {view === "planner" ? (
            <PlannerView />
          ) : view === "journal" ? (
            <JournalView />
          ) : view === "yearReview" ? (
            <YearReviewView />
          ) : view === "notes" ? (
            <NotesView />
          ) : view === "processed" ? (
            <ProcessedView />
          ) : (
            <TasksView key={view} bucket={view} />
          )}
        </div>
      </div>
    </section>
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
        <SpaceSidebar className={clsx(phone && "pt-[calc(0.75rem+env(safe-area-inset-top))]")} onNavigate={onClose} />
      </div>
    </div>
  );
}

/** Space, where the mail list and reader would be. Phones get the view with the sidebar as a drawer. */
export function SpaceShell() {
  const phone = useIsPhone();
  const room = useMediaQuery(ROOM_FOR_SIDEBAR);
  const drawerOpen = useUi((s) => s.folderDrawerOpen);
  const setDrawerOpen = useUi((s) => s.setFolderDrawerOpen);
  useBackLayer(phone && drawerOpen, () => setDrawerOpen(false));
  if (phone)
    return (
      <div className="relative flex h-full flex-col overflow-hidden bg-surface">
        <Content onMenu={() => setDrawerOpen(true)} />
        {drawerOpen && <Drawer phone onClose={() => setDrawerOpen(false)} />}
      </div>
    );
  return (
    <div className="relative flex min-h-0 flex-1 gap-3 pr-3 pb-3">
      {room && <SpaceSidebar className="min-h-0 w-[240px] shrink-0" />}
      <div className="flex min-w-0 flex-1 overflow-hidden rounded-card border border-hairline bg-surface">
        <Content onMenu={room ? undefined : () => setDrawerOpen(true)} />
      </div>
      {drawerOpen && !room && <Drawer onClose={() => setDrawerOpen(false)} />}
    </div>
  );
}
