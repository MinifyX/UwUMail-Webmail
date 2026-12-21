import { Button, IconButton, ICONS, Segmented } from "@uwusuite/design";
import { useMemo } from "react";
import type { CalendarOccurrence } from "@/backend/types";
import { useT } from "@/i18n";
import { addDays, atMidnight, todayKey, type DateKey } from "@/lib/calendarDates";
import { dueDay } from "@/lib/space";
import { eventColor, formatDayLong, formatRangeTitle, formatTime, weekStart } from "../calendar/format";
import { useCalendars, useCalendarsAvailable, useOccurrences, visibleDays } from "../calendar/useCalendarData";
import { useSpaceUi } from "./state";
import { TaskRow } from "./Tasks";
import { useJournal, useSpaceTasks, useSpaceToday } from "./useSpace";

/** A day or a week: the events, the tasks due and the day's journal entry. */
export function PlannerView() {
  const { t } = useT();
  const mode = useSpaceUi((s) => s.plannerMode);
  const date = useSpaceUi((s) => s.plannerDate);
  const days = useMemo(() => visibleDays(mode, date, weekStart()), [mode, date]);
  const step = mode === "day" ? 1 : 7;
  const { data: calendar = false } = useCalendarsAvailable();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label={t("space.view.planner")}
          value={mode}
          onChange={(plannerMode) => useSpaceUi.setState({ plannerMode })}
          options={[
            { value: "day", label: t("space.planner.day") },
            { value: "week", label: t("space.planner.week") },
          ]}
        />
        <IconButton
          icon={ICONS.previous}
          label={t("space.planner.previous")}
          onClick={() => useSpaceUi.setState({ plannerDate: addDays(date, -step) })}
        />
        <IconButton
          icon={ICONS.next}
          label={t("space.planner.next")}
          onClick={() => useSpaceUi.setState({ plannerDate: addDays(date, step) })}
        />
        <Button size="sm" variant="ghost" onClick={() => useSpaceUi.setState({ plannerDate: todayKey() })}>
          {t("common.today")}
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-body font-semibold" aria-live="polite">
          {formatRangeTitle(days[0]!, days[days.length - 1]!)}
        </h2>
      </div>
      {calendar ? <WithEvents days={days} /> : <Days days={days} events={[]} />}
    </div>
  );
}

function WithEvents({ days }: { days: DateKey[] }) {
  const { data: events = [] } = useOccurrences(days);
  return <Days days={days} events={events} />;
}

function Days({ days, events }: { days: DateKey[]; events: CalendarOccurrence[] }) {
  const { t } = useT();
  const { data: tasks = [] } = useSpaceTasks();
  const { data: entries = [] } = useJournal({
    after: days[0],
    before: addDays(days[days.length - 1]!, 1),
    review: false,
  });
  const { data: calendars = [] } = useCalendars();
  const today = useSpaceToday();
  return (
    <ol className="flex flex-col gap-3">
      {days.map((day) => {
        const from = atMidnight(day);
        const to = atMidnight(addDays(day, 1));
        const dayEvents = events.filter((event) => event.start < to && event.end > from);
        // Today also carries what is overdue.
        const due = tasks.filter((task) => {
          const on = dueDay(task.due);
          return on !== null && (on === day || (day === today && on < today));
        });
        const entry = entries.find((item) => item.date === day);
        const empty = dayEvents.length === 0 && due.length === 0 && !entry;
        return (
          <li
            key={day}
            className="flex flex-col gap-2 rounded-card border border-hairline bg-surface p-3"
            aria-label={formatDayLong(day)}
          >
            {days.length > 1 && (
              <h3 className={day === today ? "text-body font-bold text-accent-ink" : "text-body font-semibold"}>
                {formatDayLong(day)}
              </h3>
            )}
            {dayEvents.length > 0 && (
              <ul className="flex flex-col gap-1" aria-label={t("space.planner.events")}>
                {dayEvents.map((event) => (
                  <li key={event.id} className="flex items-center gap-2 text-body">
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: eventColor(event, calendars) }}
                      aria-hidden
                    />
                    <span className="w-24 shrink-0 text-meta text-muted tabular-nums">
                      {event.allDay ? t("space.planner.allDay") : `${formatTime(event.start)}–${formatTime(event.end)}`}
                    </span>
                    <span className="min-w-0 truncate">{event.title}</span>
                  </li>
                ))}
              </ul>
            )}
            {due.length > 0 && (
              <ul className="-mx-1 flex flex-col" aria-label={t("space.planner.due")}>
                {due.map((task) => (
                  <li key={task.id}>
                    <TaskRow task={task} />
                  </li>
                ))}
              </ul>
            )}
            {entry ? (
              <button
                type="button"
                onClick={() => useSpaceUi.setState({ view: "journal", journalDate: day })}
                className="rounded-xl bg-canvas px-3 py-2 text-left text-body hover:bg-accent-tint/50"
              >
                <span className="block text-caption font-bold tracking-wide text-muted uppercase">
                  {t("space.view.journal")}
                </span>
                <span className="line-clamp-3 whitespace-pre-wrap">{entry.text}</span>
              </button>
            ) : (
              <div className="flex items-center justify-between gap-2">
                {empty && <p className="text-meta text-muted">{t("space.planner.nothing")}</p>}
                <Button
                  size="sm"
                  variant="ghost"
                  icon={ICONS.edit}
                  className="ml-auto"
                  onClick={() => useSpaceUi.setState({ view: "journal", journalDate: day })}
                >
                  {t("space.planner.writeJournal")}
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
