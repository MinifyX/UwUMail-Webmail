import {
  Button,
  GroupedList,
  Icon,
  IconButton,
  ICONS,
  ListRow,
  ListSection,
  Segmented,
  SidebarHeading,
  type RowTone,
} from "@uwusuite/design";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import { useMemo, useState, type FocusEvent } from "react";
import type { SpaceBucket } from "@/backend/types";
import { useT } from "@/i18n";
import { useBackLayer } from "@/lib/backStack";
import { useIsPhone, useMediaQuery } from "@/lib/device";
import { formatDayLong } from "../calendar/format";
import { SpaceHome } from "./Home";
import { JournalView } from "./Journal";
import { NotesView } from "./Notes";
import { PlannerView } from "./Planner";
import { ProcessedView } from "./Sorted";
import { MORE_VIEWS, openCapture, TASK_VIEWS, TOP_VIEWS, topOf, useSpaceUi, type SpaceView } from "./state";
import { TasksView } from "./Tasks";
import { YearReviewView } from "./YearReview";
import { useSpaceNotes, useSpaceTasks, useSpaceToday } from "./useSpace";

/** Wide enough for the sidebar beside the content. */
const ROOM_FOR_SIDEBAR = "(min-width: 900px)";

const ICON: Record<SpaceView, LucideIcon> = {
  home: ICONS.lightTheme,
  tasks: ICONS.done,
  inbox: ICONS.inbox,
  today: ICONS.time,
  soon: ICONS.agenda,
  planned: ICONS.calendar,
  someday: ICONS.bookmark,
  planner: ICONS.overview,
  journal: ICONS.notebook,
  yearReview: ICONS.history,
  notes: ICONS.note,
  processed: ICONS.ai,
};

/** The task lists' tiles, like the mail folders' on the phone. */
const TONE: Record<SpaceBucket, RowTone> = {
  inbox: "pink",
  today: "warning",
  soon: "pink",
  planned: "success",
  someday: "neutral",
};

const titleOf = (view: SpaceView) =>
  view === "tasks" ? "space.top.tasks" : view === "yearReview" ? "space.home.yearReview" : `space.view.${view}`;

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

const open = (id: SpaceView) => {
  useSpaceUi.getState().setView(id);
  if (id === "yearReview") useSpaceUi.setState({ yearReviewId: null });
};

/** Capture, Heute, the task lists, notes and journal, then "Mehr". */
export function SpaceSidebar({ className }: { className?: string }) {
  const { t } = useT();
  const view = useSpaceUi((s) => s.view);
  const counts = useCounts();
  const entry = (id: SpaceView) => (
    <li key={id}>
      <button
        type="button"
        aria-current={view === id ? "page" : undefined}
        onClick={() => open(id)}
        className={clsx(
          "flex h-9 w-full items-center gap-3 rounded-xl pr-3 pl-3 text-left text-body",
          view === id ? "bg-accent-tint text-accent-ink" : "hover:bg-accent-tint/50",
        )}
      >
        <Icon icon={ICON[id]} size="md" className="shrink-0 opacity-80" />
        <span className="min-w-0 flex-1 truncate font-medium">{t(titleOf(id))}</span>
        {counts[id] ? <span className="text-caption text-muted tabular-nums">{counts[id]}</span> : null}
      </button>
    </li>
  );
  return (
    <nav className={clsx("flex h-full flex-col gap-4 px-3 pt-3 pb-3", className)} aria-label={t("space.title")}>
      <Button size="lg" icon={ICONS.add} onClick={openCapture} className="w-full">
        {t("space.capture")}
      </Button>
      <div className="-mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1">
        <ul className="flex flex-col gap-0.5">{entry("home")}</ul>
        <SidebarHeading>{t("space.top.tasks")}</SidebarHeading>
        <ul className="flex flex-col gap-0.5" aria-label={t("space.tasks")}>
          {TASK_VIEWS.map(entry)}
        </ul>
        <ul className="mt-2 flex flex-col gap-0.5">{(["notes", "journal"] as const).map(entry)}</ul>
        <SidebarHeading>{t("space.top.more")}</SidebarHeading>
        <ul className="flex flex-col gap-0.5">{MORE_VIEWS.map(entry)}</ul>
      </div>
    </nav>
  );
}

/** Aufgaben where there is no sidebar: the task lists, as the phone's mail folders look. */
function TaskLists() {
  const { t } = useT();
  const counts = useCounts();
  return (
    <GroupedList className="-mx-4">
      <ListSection>
        {TASK_VIEWS.map((bucket) => (
          <ListRow
            key={bucket}
            title={t(`space.view.${bucket}`)}
            icon={ICON[bucket]}
            iconTone={TONE[bucket]}
            value={counts[bucket] || undefined}
            onClick={() => open(bucket)}
          />
        ))}
      </ListSection>
    </GroupedList>
  );
}

/** Heute, Aufgaben, Notizen, Journal. */
function AreaSwitch({ className }: { className?: string }) {
  const { t } = useT();
  const view = useSpaceUi((s) => s.view);
  return (
    <Segmented
      label={t("space.title")}
      value={topOf(view) ?? "home"}
      onChange={open}
      options={TOP_VIEWS.map((id) => ({ value: id, label: t(titleOf(id)) }))}
      className={clsx("w-full", className)}
    />
  );
}

/** Where back goes from a page below an area: a task list to Aufgaben, a "Mehr" page to Heute. */
const parentOf = (view: SpaceView): SpaceView | null =>
  (TASK_VIEWS as string[]).includes(view) ? "tasks" : topOf(view) === null ? "home" : null;

function Content({ sidebar, phone }: { sidebar: boolean; phone: boolean }) {
  const { t } = useT();
  const view = useSpaceUi((s) => s.view);
  const today = useSpaceToday();
  const parent = sidebar ? null : parentOf(view);
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface" aria-labelledby="space-view-title">
      <div
        className={clsx(
          "mx-auto flex w-full flex-col gap-3 px-4 pt-3 pb-3",
          view === "home" ? "max-w-[960px]" : "max-w-3xl",
        )}
      >
        <div className="flex items-center gap-1">
          {parent && (
            <IconButton icon={ICONS.back} label={t("reader.back")} onClick={() => open(parent)} className="-ml-1" />
          )}
          <div className="min-w-0 flex-1">
            <h1 id="space-view-title" className="truncate text-title leading-tight font-extrabold tracking-[-0.01em]">
              {/* The phone's segments name the area; up top stays the tab's name, like Mail. */}
              {t(phone && !parent ? "space.title" : titleOf(view))}
            </h1>
            {view === "home" && !phone && <p className="text-meta text-muted">{formatDayLong(today)}</p>}
          </div>
          {!sidebar && <IconButton icon={ICONS.add} label={t("space.capture")} onClick={openCapture} />}
        </div>
        {/* A window too narrow for the sidebar, but no phone: the areas under the title. */}
        {!sidebar && !phone && !parent && <AreaSwitch className="self-stretch" />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
        <div className={clsx("mx-auto", view === "home" ? "max-w-[calc(960px-2rem)]" : "max-w-[calc(48rem-2rem)]")}>
          {view === "home" ? (
            <SpaceHome more={!sidebar} />
          ) : view === "tasks" ? (
            <TaskLists />
          ) : view === "planner" ? (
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

/** A field that brings up the phone's keyboard (not a checkbox). */
const typesText = (target: EventTarget) =>
  target instanceof HTMLElement &&
  (target.matches("textarea, select, [contenteditable]") ||
    (target instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit"].includes(target.type)));

/**
 * Space, where the mail list and reader would be: with the sidebar when there is room. Phones get
 * the areas as segments at the bottom, right above the tab bar, where the thumb is.
 */
export function SpaceShell() {
  const phone = useIsPhone();
  const room = useMediaQuery(ROOM_FOR_SIDEBAR);
  const view = useSpaceUi((s) => s.view);
  const parent = parentOf(view);
  const [typing, setTyping] = useState(false);
  useBackLayer(phone && parent !== null, () => parent && open(parent));
  if (phone)
    return (
      <div
        className="relative flex h-full flex-col overflow-hidden bg-surface"
        onFocus={(event: FocusEvent) => setTyping(typesText(event.target))}
        onBlur={() => setTyping(false)}
      >
        <Content sidebar={false} phone />
        {/* Hidden while typing: the keyboard covers the bottom anyway. The tab bar below keeps the safe area. */}
        {!parent && !typing && (
          <div className="shrink-0 border-t border-hairline bg-surface px-4 py-3">
            {/* shortcut: sized here until Design ships its bottom bar (2.10.0); then use that. */}
            <AreaSwitch className="[&_[role=radio]]:h-11 [&_[role=radio]]:text-body" />
          </div>
        )}
      </div>
    );
  return (
    <div className="relative flex min-h-0 flex-1 gap-3 pr-3 pb-3">
      {room && <SpaceSidebar className="min-h-0 w-[240px] shrink-0" />}
      <div className="flex min-w-0 flex-1 overflow-hidden rounded-card border border-hairline bg-surface">
        <Content sidebar={room} phone={false} />
      </div>
    </div>
  );
}
