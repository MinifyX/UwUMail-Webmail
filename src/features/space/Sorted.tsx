import { Button, EmptyState, Icon, ICONS } from "@uwusuite/design";
import type { LucideIcon } from "lucide-react";
import { useEffect } from "react";
import type { SpaceNote, SpaceResult } from "@/backend/types";
import { NyuScene } from "@/components/nyu/scenes";
import { translate, useT } from "@/i18n";
import { addMinutes, convertWall, deviceTimeZone, MINUTES_PER_DAY } from "@/lib/calendarDates";
import { SPACE_LIST_LIMIT } from "@/lib/space";
import { toast } from "@/state/toasts";
import { useCalendarUi } from "../calendar/state";
import { useCalendars } from "../calendar/useCalendarData";
import { SuggestedLinks } from "./Links";
import { openSpaceTask, stopSorting, useSpaceUi } from "./state";
import { resultLabel, useSpaceActions, useSpaceNotes } from "./useSpace";

/** How long a note shows as being sorted at most; the server may never answer (no provider). */
const SORT_PATIENCE_MS = 90_000;

const RESULT_ICON: Record<SpaceResult["type"], LucideIcon> = {
  SpaceTask: ICONS.done,
  CalendarEvent: ICONS.calendar,
  EventSuggestion: ICONS.addEvent,
  SpaceNote: ICONS.note,
  Journal: ICONS.notebook,
};

/** Whether a note is still being sorted, as `watchSorting` marked it. */
export function useIsSorting(note: SpaceNote): boolean {
  const entry = useSpaceUi((s) => s.sorting[note.id]);
  if (!entry || note.state !== "inbox") return false;
  // A new note is done once it has an error; a note sorted again keeps its old one until it changes.
  return entry.updatedAt === null ? !note.sortError : note.updatedAt === entry.updatedAt;
}

/**
 * Watches the notes being sorted, wherever the person is: once one is sorted, a toast says what
 * became of it, with undo; one that made nothing says why.
 */
export function SortWatcher() {
  const sorting = useSpaceUi((s) => s.sorting);
  const watching = Object.keys(sorting).length > 0;
  const processedQuery = useSpaceNotes({ state: "processed" }, watching);
  const inboxQuery = useSpaceNotes({ state: "inbox" }, watching);
  const { data: processed } = processedQuery;
  const { data: inbox } = inboxQuery;
  // Lists from before the sort was asked for (the cache) say nothing about it yet.
  const loadedAt = Math.min(processedQuery.dataUpdatedAt, inboxQuery.dataUpdatedAt);
  const actions = useSpaceActions();
  useEffect(() => {
    if (!processed || !inbox) return;
    const done: string[] = [];
    for (const [id, entry] of Object.entries(sorting)) {
      if (loadedAt < entry.at) continue;
      const sorted = processed.find((note) => note.id === id);
      const waiting = inbox.find((note) => note.id === id);
      if (sorted) {
        done.push(id);
        toast(
          translate("space.result.became", { list: sorted.results.map(resultLabel).join(", ") }),
          "success",
          undefined,
          {
            duration: 8000,
            action: { label: translate("space.undo"), run: () => void actions.undoSort(sorted) },
          },
        );
      } else if (waiting && waiting.sortError && waiting.updatedAt !== entry.updatedAt) {
        done.push(id);
        toast(translate(`space.sortError.${waiting.sortError}`), "info");
      } else if (!waiting || Date.now() - entry.at > SORT_PATIENCE_MS) {
        done.push(id);
      }
    }
    if (done.length > 0) stopSorting(done);
  }, [processed, inbox, loadedAt, sorting, actions]);
  // Gives up on notes nobody answers for, even without another change.
  useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => {
      const late = Object.entries(useSpaceUi.getState().sorting)
        .filter(([, entry]) => Date.now() - entry.at > SORT_PATIENCE_MS)
        .map(([id]) => id);
      if (late.length > 0) stopSorting(late);
    }, 15_000);
    return () => clearInterval(timer);
  }, [watching]);
  return null;
}

/** Notes the AI sorted, each with what it made of them and undo. */
export function ProcessedView() {
  const { t } = useT();
  const query = useSpaceNotes({ state: "processed" });
  const notes = query.data ?? [];
  if (query.isError) return <p className="text-body text-muted">{t("space.loadFailed")}</p>;
  if (query.isPending)
    return (
      <p className="text-meta text-muted" aria-live="polite">
        {t("space.loading")}
      </p>
    );
  if (notes.length === 0) return <EmptyState compact art={<NyuScene name="done" />} title={t("space.result.empty")} />;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-meta text-muted">{t("space.result.hint")}</p>
      <ul className="flex flex-col gap-3" aria-label={t("space.view.processed")}>
        {notes.map((note) => (
          <ProcessedNote key={note.id} note={note} />
        ))}
      </ul>
      {notes.length >= SPACE_LIST_LIMIT && (
        <p className="text-meta text-muted">{t("space.limitReached", { count: SPACE_LIST_LIMIT })}</p>
      )}
    </div>
  );
}

function ProcessedNote({ note }: { note: SpaceNote }) {
  const { t } = useT();
  const actions = useSpaceActions();
  return (
    <li className="flex flex-col gap-2 rounded-card border border-hairline bg-surface p-3">
      <p className="line-clamp-4 text-body whitespace-pre-wrap text-muted">{note.text}</p>
      <ul className="flex flex-col gap-1" aria-label={t("space.result.made")}>
        {note.results.map((result, index) => (
          <li key={index} className="flex min-h-9 items-center gap-2 text-body">
            <Icon icon={RESULT_ICON[result.type]} size="md" className="shrink-0 text-accent-ink" />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              <ResultEntry result={result} />
              {result.type === "SpaceTask" && <SuggestedLinks taskId={result.id} links={result.suggestedLinks} />}
            </span>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        variant="ghost"
        icon={ICONS.undo}
        className="self-start"
        onClick={() => void actions.undoSort(note)}
      >
        {t("space.result.undo")}
      </Button>
    </li>
  );
}

/** One result: tasks and notes open, a suggested event goes into the calendar's editor. */
function ResultEntry({ result }: { result: SpaceResult }) {
  const { t } = useT();
  const { data: calendars } = useCalendars();
  const label = resultLabel(result);
  if (result.type === "EventSuggestion") {
    const people = result.people.length > 0 ? ` · ${result.people.join(", ")}` : "";
    // The server reads times in the default calendar's zone, Europe/Berlin without one.
    const zone = calendars?.find((calendar) => calendar.isDefault && !calendar.sharedBy)?.timeZone ?? "Europe/Berlin";
    return (
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 truncate">
          {label}
          <span className="text-muted">{people}</span>
        </span>
        <Button size="sm" variant="secondary" onClick={() => openSuggestion(result, zone)}>
          {t("space.result.addEvent")}
        </Button>
      </span>
    );
  }
  const open =
    result.type === "SpaceTask"
      ? () => openSpaceTask(result.id)
      : result.type === "SpaceNote"
        ? () => useSpaceUi.setState({ editingNote: result.id })
        : null;
  if (!open || result.title === null) return <span className="min-w-0 truncate">{label}</span>;
  return (
    <button type="button" onClick={open} className="min-w-0 truncate text-left hover:underline">
      {label}
    </button>
  );
}

/** The calendar's editor, filled in with a suggested event; the person checks it and saves. */
function openSuggestion(result: Extract<SpaceResult, { type: "EventSuggestion" }>, zone: string) {
  const allDay = result.start.length <= 10;
  const start = allDay ? `${result.start}T00:00:00` : result.start;
  // The server doesn't check the end against the start: one before it (22:00 to 01:00) gets an hour.
  const end = result.end && result.end > start ? result.end : addMinutes(start, allDay ? MINUTES_PER_DAY : 60);
  // The server's times are in the account's zone; the editor works in the device's.
  const onDevice = (wall: string) => {
    if (allDay) return wall;
    try {
      return convertWall(wall, zone, deviceTimeZone());
    } catch {
      return wall;
    }
  };
  useCalendarUi.getState().openEditor({
    occurrence: null,
    draft: { start: onDevice(start), end: onDevice(end), allDay, title: result.title, description: result.notes },
  });
}
