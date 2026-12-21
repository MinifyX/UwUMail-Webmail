import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { AssistError, backend, BackendError } from "@/backend/backend";
import { JmapMethodError } from "@/backend/jmap/client";
import type {
  JournalEntry,
  JournalFilter,
  JournalInput,
  SpaceNote,
  SpaceNoteFilter,
  SpaceNoteInput,
  SpaceResult,
  SpaceSupport,
  SpaceTask,
  SpaceTaskInput,
} from "@/backend/types";
import { translate } from "@/i18n";
import { todayKey } from "@/lib/calendarDates";
import { queryKeys } from "@/lib/queries";
import { todayIn } from "@/lib/space";
import { tableValue } from "../contacts/presets";
import { useCalendars } from "../calendar/useCalendarData";
import { toast } from "@/state/toasts";
import { stopSorting, watchSorting } from "./state";

/** The user setting that lets the AI sort captured notes by itself; on unless set to false. */
export const SPACE_AI_SETTING = "space.ai";
const spaceSettingsKey = [...queryKeys.space, "settings"] as const;

/**
 * Space's settings with their value in the presets off, balanced and on (the server's quiet,
 * balanced, all; docs/jmap-settings.md#presets). A key not set counts as its balanced value.
 * `space.journal.reviewTime` is in no preset.
 */
export const SPACE_PRESETS = {
  "space.ai": [false, true, true],
  "space.journal.mood": [false, true, true],
  "space.journal.photos": [false, true, true],
  "space.journal.prompts": ["off", "list", "ai"],
  "space.journal.review": [false, false, true],
  "space.review.december": [false, true, true],
} as const;
export type SpaceSettingKey = keyof typeof SPACE_PRESETS;

/** The stored `space.*` settings. */
const loadSpaceSettings = async () =>
  Object.fromEntries(
    Object.entries((await backend().loadUserSettings()).values).filter(([key]) => key.startsWith("space.")),
  );

/**
 * Whether the server sorts a captured note by itself: the person lets it (`space.ai`) and a
 * provider may summarize for them. False when that can't be found out.
 */
async function sortsByItself(client: QueryClient): Promise<boolean> {
  try {
    const [settings, assist] = await Promise.all([
      client.fetchQuery({ queryKey: spaceSettingsKey, queryFn: loadSpaceSettings }),
      client.fetchQuery({ queryKey: queryKeys.assistSettings, queryFn: () => backend().assistSettings() }),
    ]);
    return settings[SPACE_AI_SETTING] !== false && assist.effective.summarize !== null;
  } catch {
    return false;
  }
}

/** The `space.*` settings as stored; see SPACE_PRESETS for what a missing one means. */
export function useSpaceSettings() {
  const { data: available = false } = useSpaceAvailable();
  return useQuery({ queryKey: spaceSettingsKey, queryFn: loadSpaceSettings, enabled: available });
}

/** One setting's value: stored, else its balanced default; undefined while loading. */
export function useSpaceSetting(key: SpaceSettingKey): unknown {
  const { data } = useSpaceSettings();
  return data && tableValue(SPACE_PRESETS, data, key);
}

/** Saves `space.*` settings in one call; returns whether it worked. */
export function useSaveSpaceSettings() {
  const client = useQueryClient();
  return async (patch: Record<string, unknown>): Promise<boolean> => {
    const outcome = await backend()
      .saveUserSettings(patch)
      .catch(() => ({ ok: false, type: "connection" }) as const);
    if (!outcome.ok) toast(translate("space.error.generic"), "error");
    await client.invalidateQueries({ queryKey: spaceSettingsKey });
    return outcome.ok;
  };
}

/** "Task “Call Tom”": one thing the AI made, by its kind and title. */
export function resultLabel(result: SpaceResult): string {
  const kind = translate(`space.result.kind.${result.type}`);
  return result.title ? translate("space.result.item", { kind, title: result.title }) : kind;
}

/** What the server allows; null without Space (it needs CalDAV for the account). */
export function useSpaceSupport() {
  return useQuery({ queryKey: queryKeys.spaceSupport, queryFn: () => backend().spaceSupport(), staleTime: Infinity });
}

/** Whether Space is there at all; while false, nothing about it shows or is asked for. */
export function useSpaceAvailable() {
  const { data } = useSpaceSupport();
  return { data: data === undefined ? undefined : data !== null };
}

export function useSpaceNotes(filter: SpaceNoteFilter, enabled = true) {
  const { data: available = false } = useSpaceAvailable();
  return useQuery({
    queryKey: [...queryKeys.space, "notes", filter],
    queryFn: () => backend().spaceNotes(filter),
    enabled: available && enabled,
    placeholderData: (previous) => previous,
  });
}

/** The open tasks; every view picks its own from them. */
export function useSpaceTasks() {
  const { data: available = false } = useSpaceAvailable();
  return useQuery({
    queryKey: [...queryKeys.space, "tasks"],
    queryFn: () => backend().spaceTasks({ done: false }),
    enabled: available,
  });
}

export function useJournal(filter: JournalFilter) {
  const { data: available = false } = useSpaceAvailable();
  return useQuery({
    queryKey: [...queryKeys.space, "journal", filter],
    queryFn: () => backend().journal(filter),
    enabled: available,
    placeholderData: (previous) => previous,
  });
}

/**
 * Today the way the server reads buckets: in the zone of the account's default calendar. The
 * device's day until the calendars are there.
 */
export function useSpaceToday(): string {
  const zone = useSpaceZone();
  return zone === undefined ? todayKey() : todayIn(zone);
}

/**
 * The account's zone, the default calendar's (null: UTC, also when the calendars can't be loaded);
 * undefined while they load.
 */
export function useSpaceZone(): string | null | undefined {
  const { data: calendars, isError } = useCalendars();
  if (!calendars) return isError ? null : undefined;
  return calendars.find((calendar) => calendar.isDefault && !calendar.sharedBy)?.timeZone ?? null;
}

/** The latest tasks ticked off, newest change first, for the evening review. */
export function useDoneTasks(enabled: boolean) {
  const { data: available = false } = useSpaceAvailable();
  return useQuery({
    queryKey: [...queryKeys.space, "tasks", "done"],
    queryFn: () => backend().spaceTasks({ done: true }),
    enabled: available && enabled,
  });
}

/**
 * The year reviews, newest first. While one is being written it asks again now and then: the push
 * that it is done may come while the connection is away.
 */
export function useYearReviews() {
  const { data: available = false } = useSpaceAvailable();
  return useQuery({
    queryKey: [...queryKeys.space, "journal", { review: true }],
    queryFn: () => backend().journal({ review: true }),
    enabled: available,
    refetchInterval: (query) => (query.state.data?.some((entry) => entry.review?.pending) ? 15_000 : false),
  });
}

/** Why a year review couldn't start, in the reader's language. */
export function yearReviewErrorText(error: unknown): string {
  if (error instanceof AssistError) {
    if (error.type === "nothingFound") return translate("space.yearReview.error.nothingFound");
    if (error.type === "assistUnavailable") return translate("space.error.noAi");
    if (error.type === "overQuota") return translate("space.yearReview.error.overQuota");
    // Only one review at a time.
    if (error.type === "providerFailed" && error.retryAfter) return translate("space.yearReview.error.running");
    if (error.type === "providerFailed") return translate("space.yearReview.error.failed");
  }
  return spaceErrorText(error);
}

/** What went wrong, in the reader's language. */
export function spaceErrorText(error: unknown): string {
  if (error instanceof JmapMethodError && error.type === "overQuota") return translate("space.error.quota");
  const code = error instanceof BackendError ? error.code : "internal";
  if (code === "invalid_input" && error instanceof BackendError && error.message === "alreadyExists")
    return translate("space.journal.taken");
  // The server refuses ticking off a repeating task (RRULE): its calendar app does that.
  if (code === "invalid_input" && error instanceof BackendError && error.message.startsWith("done:"))
    return translate("space.task.repeating");
  if (code === "not_found") return translate("space.error.notFound");
  if (code === "not_supported") return translate("space.error.noAi");
  if (code === "forbidden") return translate("space.error.quota");
  if (code === "invalid_input") return translate("space.error.invalid");
  if (code === "connection_failed") return translate("space.error.connection");
  return translate("space.error.generic");
}

/** What a change in Space doesn't touch: titles of linked things, link candidates, the prompt and settings. */
const UNTOUCHED: unknown[] = ["linkInfo", "linkMails", "linkEvents", "prompt", "settings"];

/** Every change in Space, with the toasts and the refresh after each; undefined when it failed. */
export function useSpaceActions() {
  const client = useQueryClient();
  const refresh = () =>
    client.invalidateQueries({
      queryKey: queryKeys.space,
      predicate: (query) => !UNTOUCHED.includes(query.queryKey[1]),
    });
  const run = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await work();
    } catch (error) {
      toast(spaceErrorText(error), "error");
      return undefined;
    } finally {
      await refresh();
    }
  };
  const saveTask = (id: string | null, input: SpaceTaskInput) => run(() => backend().saveSpaceTask(id, input));
  const saveNote = (id: string | null, input: SpaceNoteInput) => run(() => backend().saveSpaceNote(id, input));
  const undoable = (message: string, undo: () => void) =>
    toast(message, "success", undefined, { action: { label: translate("space.undo"), run: undo } });
  return {
    /** Stores it; while the AI sorts by itself, the note shows as being sorted. */
    capture: async (text: string) => {
      const at = Date.now();
      const id = await run(() => backend().spaceCapture(text));
      if (id !== undefined && (await sortsByItself(client))) watchSorting([{ id, updatedAt: null }], at);
      return id;
    },
    /** Has the AI sort these inbox notes ("Neu sortieren"), also with the switch off. */
    process: async (notes: SpaceNote[]) => {
      const at = Date.now();
      const sorting = await run(() => backend().processSpaceNotes(notes.map((note) => note.id)));
      if (sorting)
        watchSorting(
          notes.filter((note) => sorting.includes(note.id)),
          at,
        );
    },
    /** Takes back what the AI made of a note; it goes back to the inbox. */
    undoSort: async (note: SpaceNote) => {
      stopSorting([note.id]);
      if (
        (await run(() =>
          backend()
            .undoSpaceNote(note.id)
            .then(() => true),
        )) === true
      )
        toast(translate("space.result.undone"), "success");
    },
    /** Moves today's open tasks to tomorrow (the evening review's "move the rest"). */
    moveToTomorrow: async () => {
      const moved = await run(() => backend().moveSpaceTasksToTomorrow(null));
      if (moved !== undefined) toast(translate("space.review.moved", { count: moved }), "success");
      return moved;
    },
    /** Has the AI write a review of these years; the id of its journal entry. Throws: the view says why. */
    startYearReview: async (years: number[], language: string) => {
      try {
        return await backend().startYearReview(years, language);
      } finally {
        await refresh();
      }
    },
    /** Deletes a year review; no undo, since its contents are the server's own. `quiet`: no toast (a retry replaces it). */
    removeYearReview: async (id: string, quiet = false) => {
      if (
        (await run(() =>
          backend()
            .removeJournal(id)
            .then(() => true),
        )) === true &&
        !quiet
      )
        toast(translate("space.yearReview.deleted"), "success");
    },
    saveTask,
    saveNote,
    saveJournal: (id: string | null, input: JournalInput) => run(() => backend().saveJournal(id, input)),
    /** Deletes it; undo writes the same day, text, privacy, mood, prompt and links again (not the photos). */
    removeJournal: async (entry: JournalEntry) => {
      if (
        (await run(() =>
          backend()
            .removeJournal(entry.id)
            .then(() => true),
        )) !== true
      )
        return;
      undoable(
        translate("space.journal.deleted"),
        () =>
          void run(() =>
            // Its photos went with it: the server deletes them with the entry.
            backend().saveJournal(null, {
              date: entry.date,
              text: entry.text,
              private: entry.private,
              mood: entry.mood,
              prompt: entry.prompt,
              links: entry.links,
            }),
          ),
      );
    },
    /** Checks it off; it leaves the open lists, so with undo. */
    checkOff: async (task: SpaceTask) => {
      if ((await saveTask(task.id, { done: true })) === undefined) return;
      undoable(translate("space.task.checkedOff"), () => void saveTask(task.id, { done: false }));
    },
    /**
     * Deletes it; undo writes it again as a new task (new id) with the same title, notes, due,
     * bucket and list. Its sub-tasks stay, without their list.
     */
    removeTask: async (task: SpaceTask) => {
      if (
        (await run(() =>
          backend()
            .removeSpaceTask(task.id)
            .then(() => true),
        )) !== true
      )
        return;
      undoable(
        translate("space.task.deleted"),
        () =>
          void saveTask(null, {
            title: task.title,
            notes: task.notes,
            due: task.due,
            bucket: task.bucket,
            parentId: task.parentId,
            alert: task.alert,
            links: task.links,
          }),
      );
    },
    /**
     * Deletes it; undo writes it again as a new note (new id and createdAt, no sourceNoteId: the
     * server sets that) with the same text, tags and pin.
     */
    removeNote: async (note: SpaceNote) => {
      if (
        (await run(() =>
          backend()
            .removeSpaceNote(note.id)
            .then(() => true),
        )) !== true
      )
        return;
      undoable(
        translate("space.note.deleted"),
        () =>
          void saveNote(null, {
            state: note.state === "inbox" ? "inbox" : "note",
            text: note.text,
            tags: note.tags,
            pinned: note.pinned,
            links: note.links,
          }),
      );
    },
    /** A captured note becomes a task in the inbox; the note goes. */
    toTask: async (note: SpaceNote) => {
      const text = note.text.trim();
      const max = client.getQueryData<SpaceSupport | null>(queryKeys.spaceSupport)?.maxTitleChars ?? 1000;
      // By code points: half an emoji would make the request invalid JSON for the server.
      const title = [...text.split("\n")[0]!].slice(0, max).join("");
      const id = await saveTask(null, { title, notes: text === title ? "" : text, bucket: "inbox" });
      if (id === undefined) return;
      try {
        await backend().removeSpaceNote(note.id);
        toast(translate("space.note.madeTask"), "success");
      } catch {
        toast(translate("space.note.madeTaskNoteKept"), "error");
      } finally {
        await refresh();
      }
    },
  };
}
