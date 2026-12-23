import { Button, GroupedList, Icon, ICONS, ListRow, ListSection } from "@uwusuite/design";
import { useMemo } from "react";
import type { CalendarOccurrence, SpaceTask } from "@/backend/types";
import { useT } from "@/i18n";
import { addDays, atMidnight, todayKey, type DateKey } from "@/lib/calendarDates";
import { dueDay } from "@/lib/space";
import { useUi } from "@/state/ui";
import { eventColor, formatDayLong, formatTime } from "../calendar/format";
import { useCalendarUi } from "../calendar/state";
import { useCalendars, useCalendarsAvailable, useOccurrences } from "../calendar/useCalendarData";
import { CaptureBar } from "./CaptureBar";
import { dueToday, upcoming } from "./home";
import { EmptyRow, HomeCard } from "./HomeCard";
import { MOODS, MoodPicker, usePrompt } from "./Journal";
import { openReview, useSpaceUi, type SpaceView } from "./state";
import { CapturedNote, TaskRow } from "./Tasks";
import { useJournal, useSpaceActions, useSpaceNotes, useSpaceSetting, useSpaceTasks, useSpaceToday } from "./useSpace";

const DUE_ROWS = 6;
const INBOX_ROWS = 3;
const UPCOMING_ROWS = 6;
const UPCOMING_DAYS = 7;

const go = (view: SpaceView) => useSpaceUi.getState().setView(view);

/** Heute: the capture bar and what matters today; `more` adds the "Mehr" list (no sidebar). */
export function SpaceHome({ more }: { more: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <CaptureBar />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(340px,100%),1fr))] items-start gap-3">
        <DueCard />
        <InboxCard />
        <JournalCard />
        <UpcomingCard />
      </div>
      {more && <MoreList />}
    </div>
  );
}

function AllButton({ count, view }: { count: number; view: SpaceView }) {
  const { t } = useT();
  return (
    <Button size="sm" variant="ghost" onClick={() => go(view)}>
      {t("space.home.all", { count })}
    </Button>
  );
}

function DueCard() {
  const { t } = useT();
  const query = useSpaceTasks();
  const today = useSpaceToday();
  const due = useMemo(() => dueToday(query.data ?? [], today), [query.data, today]);
  // "Alle" opens Für heute, which holds only the today bucket, not the tasks with an alert today.
  const inToday = (query.data ?? []).filter((task) => task.bucket === "today").length;
  return (
    <HomeCard
      icon={ICONS.time}
      title={t("space.home.due")}
      count={due.length}
      loading={query.isPending}
      onRetry={query.isError && !query.data ? () => void query.refetch() : undefined}
      action={
        <>
          <Button size="sm" variant="ghost" icon={ICONS.review} onClick={() => openReview(today)}>
            {t("space.home.dayReview")}
          </Button>
          {inToday > 0 && <AllButton count={inToday} view="today" />}
        </>
      }
    >
      {due.length === 0 ? (
        <EmptyRow scene="done" text={t("space.empty.today")} />
      ) : (
        <ul className="-mx-2 flex flex-col" aria-label={t("space.home.due")}>
          {due.slice(0, DUE_ROWS).map((task) => (
            <li key={task.id}>
              <TaskRow task={task} />
            </li>
          ))}
        </ul>
      )}
    </HomeCard>
  );
}

function InboxCard() {
  const { t } = useT();
  const notesQuery = useSpaceNotes({ state: "inbox" });
  const tasksQuery = useSpaceTasks();
  const actions = useSpaceActions();
  const sorting = useSpaceUi((s) => s.sorting);
  const notes = useMemo(
    () => [...(notesQuery.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [notesQuery.data],
  );
  const tasks = useMemo(() => (tasksQuery.data ?? []).filter((task) => task.bucket === "inbox"), [tasksQuery.data]);
  const count = notes.length + tasks.length;
  // Like the inbox page: a note the AI found nothing in is only sorted again on its own button.
  const unsorted = notes.filter((note) => !sorting[note.id] && note.sortError !== "nothingFound");
  const shownNotes = notes.slice(0, INBOX_ROWS);
  const shownTasks = tasks.slice(0, INBOX_ROWS - shownNotes.length);
  return (
    <HomeCard
      icon={ICONS.inbox}
      title={t("space.home.inbox")}
      count={count}
      loading={notesQuery.isPending}
      onRetry={notesQuery.isError && !notesQuery.data ? () => void notesQuery.refetch() : undefined}
      action={
        <>
          {unsorted.length > 1 && (
            <Button size="sm" variant="ghost" icon={ICONS.ai} onClick={() => void actions.process(unsorted)}>
              {t("space.sortAll")}
            </Button>
          )}
          {count > 0 && <AllButton count={count} view="inbox" />}
        </>
      }
    >
      {count === 0 ? (
        <EmptyRow scene="inbox" text={t("space.inboxEmpty")} />
      ) : (
        <ul className="-mr-2 flex flex-col" aria-label={t("space.home.inbox")}>
          {shownNotes.map((note) => (
            <CapturedNote key={note.id} note={note} compact />
          ))}
          {shownTasks.map((task) => (
            <li key={task.id} className="-ml-2">
              <TaskRow task={task} />
            </li>
          ))}
        </ul>
      )}
    </HomeCard>
  );
}

function JournalCard() {
  const { t } = useT();
  const actions = useSpaceActions();
  const today = todayKey();
  const query = useJournal({ after: today, before: addDays(today, 1), review: false });
  const entry = query.data?.find((item) => item.date === today && !item.review) ?? null;
  const moodOn = useSpaceSetting("space.journal.mood") === true;
  const promptsOn = useSpaceSetting("space.journal.prompts");
  const { data: prompt } = usePrompt(today, entry === null && promptsOn !== undefined && promptsOn !== "off");
  const write = () => useSpaceUi.setState({ view: "journal", journalDate: today });
  return (
    <HomeCard
      icon={ICONS.notebook}
      title={t("space.home.journal")}
      loading={query.isPending}
      onRetry={query.isError && !query.data ? () => void query.refetch() : undefined}
      action={
        <Button size="sm" variant="ghost" icon={ICONS.edit} onClick={write}>
          {t("space.home.write")}
        </Button>
      }
    >
      {entry ? (
        <button
          type="button"
          onClick={write}
          className="-mx-2 flex items-start gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-accent-tint/40"
        >
          {entry.mood !== null && (
            <span className="shrink-0 text-lg" role="img" aria-label={t(`space.journal.moods.${entry.mood}`)}>
              {MOODS[entry.mood - 1]}
            </span>
          )}
          {entry.private ? (
            <span className="flex items-center gap-1.5 text-body text-muted">
              <Icon icon={ICONS.locked} size="sm" />
              {t("space.journal.private")}
            </span>
          ) : (
            <span className="line-clamp-3 min-w-0 text-body whitespace-pre-wrap">
              {entry.text || t("space.journal.placeholder")}
            </span>
          )}
        </button>
      ) : !prompt && !moodOn ? (
        <EmptyRow scene="pick" text={t("space.journal.placeholder")} />
      ) : (
        <div className="flex flex-col gap-3">
          {prompt && (
            <p className="rounded-card bg-accent-tint px-3 py-2 text-body text-accent-ink">
              <span className="font-semibold">{t("space.journal.prompt")}</span> {prompt}
            </p>
          )}
          {moodOn && (
            <MoodPicker
              labelAbove
              value={null}
              onChange={(mood) =>
                void actions.saveJournal(null, {
                  date: today,
                  text: "",
                  private: false,
                  mood,
                  prompt: null,
                  photos: [],
                  links: [],
                })
              }
            />
          )}
        </div>
      )}
    </HomeCard>
  );
}

type Upcoming = { day: DateKey; task: SpaceTask } | { day: DateKey; event: CalendarOccurrence };

/** The next week: events and tasks with a due day, from tomorrow on; hidden when there are none. */
function UpcomingCard() {
  const { data: calendar = false } = useCalendarsAvailable();
  const today = useSpaceToday();
  const days = useMemo(() => Array.from({ length: UPCOMING_DAYS }, (_, i) => addDays(today, i + 1)), [today]);
  return calendar ? <WithEvents days={days} today={today} /> : <UpcomingList days={days} today={today} events={[]} />;
}

function WithEvents({ days, today }: { days: DateKey[]; today: DateKey }) {
  const { data: events = [] } = useOccurrences(days);
  return <UpcomingList days={days} today={today} events={events} />;
}

function UpcomingList({ days, today, events }: { days: DateKey[]; today: DateKey; events: CalendarOccurrence[] }) {
  const { t } = useT();
  const { data: tasks = [] } = useSpaceTasks();
  const { data: calendars = [] } = useCalendars();
  const items = useMemo(() => {
    const first = days[0]!;
    const end = atMidnight(addDays(days[days.length - 1]!, 1));
    const fromEvents: Upcoming[] = events
      .filter((event) => event.end > atMidnight(first) && event.start < end)
      // A longer event that began before tomorrow shows on tomorrow.
      .map((event) => ({ day: event.start.slice(0, 10) < first ? first : event.start.slice(0, 10), event }));
    const fromTasks: Upcoming[] = upcoming(tasks, today, days.length).map((task) => ({ day: dueDay(task.due)!, task }));
    const when = (item: Upcoming) => ("task" in item ? item.task.due! : item.event.start);
    return [...fromEvents, ...fromTasks]
      .sort((a, b) => a.day.localeCompare(b.day) || when(a).localeCompare(when(b)))
      .slice(0, UPCOMING_ROWS);
  }, [days, events, tasks, today]);
  if (items.length === 0) return null;
  const groups = new Map<DateKey, Upcoming[]>();
  for (const item of items) groups.set(item.day, [...(groups.get(item.day) ?? []), item]);
  return (
    <HomeCard
      icon={ICONS.agenda}
      title={t("space.home.upcoming")}
      action={
        <Button size="sm" variant="ghost" onClick={() => go("planner")}>
          {t("space.home.openPlanner")}
        </Button>
      }
    >
      <div className="flex flex-col gap-2">
        {[...groups].map(([day, dayItems]) => (
          <section key={day} aria-label={formatDayLong(day)}>
            <h3 className="text-meta font-semibold text-muted">{formatDayLong(day)}</h3>
            <ul className="-mx-2 flex flex-col">
              {dayItems.map((item) =>
                "task" in item ? (
                  <li key={item.task.id}>
                    <TaskRow task={item.task} />
                  </li>
                ) : (
                  <li key={item.event.id}>
                    <button
                      type="button"
                      onClick={() => {
                        useUi.getState().setSection("calendar");
                        useCalendarUi.getState().setDate(day);
                      }}
                      className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-left text-body hover:bg-accent-tint/40"
                    >
                      <span
                        className="ml-3.5 size-2.5 shrink-0 rounded-full"
                        style={{ background: eventColor(item.event, calendars) }}
                        aria-hidden
                      />
                      <span className="ml-3 w-20 shrink-0 truncate text-meta whitespace-nowrap text-muted tabular-nums">
                        {item.event.allDay ? t("space.planner.allDay") : formatTime(item.event.start)}
                      </span>
                      <span className="min-w-0 truncate">{item.event.title}</span>
                    </button>
                  </li>
                ),
              )}
            </ul>
          </section>
        ))}
      </div>
    </HomeCard>
  );
}

/** Planer, the day's and the year's review and what the AI sorted: where there is no sidebar. */
function MoreList() {
  const { t } = useT();
  const today = useSpaceToday();
  return (
    <GroupedList className="-mx-4">
      <ListSection header={t("space.top.more")}>
        <ListRow title={t("space.view.planner")} icon={ICONS.overview} iconTone="pink" onClick={() => go("planner")} />
        <ListRow
          title={t("space.home.dayReview")}
          icon={ICONS.review}
          iconTone="warning"
          chevron={false}
          onClick={() => openReview(today)}
        />
        <ListRow
          title={t("space.home.yearReview")}
          icon={ICONS.history}
          iconTone="success"
          onClick={() => {
            go("yearReview");
            useSpaceUi.setState({ yearReviewId: null });
          }}
        />
        <ListRow title={t("space.view.processed")} icon={ICONS.ai} iconTone="neutral" onClick={() => go("processed")} />
      </ListSection>
    </GroupedList>
  );
}
