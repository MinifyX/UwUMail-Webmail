import { useQuery, useQueryClient } from "@tanstack/react-query";
import { backend, BackendError } from "@/backend/backend";
import { JmapMethodError } from "@/backend/jmap/client";
import type {
  JournalInput,
  SpaceNote,
  SpaceNoteFilter,
  SpaceNoteInput,
  SpaceTask,
  SpaceTaskInput,
} from "@/backend/types";
import { translate } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";

/** What the server allows; null without Space (it needs CalDAV for the account). */
export function useSpaceSupport() {
  return useQuery({ queryKey: queryKeys.spaceSupport, queryFn: () => backend().spaceSupport(), staleTime: Infinity });
}

/** Whether Space is there at all; while false, nothing about it shows or is asked for. */
export function useSpaceAvailable() {
  const { data } = useSpaceSupport();
  return { data: data === undefined ? undefined : data !== null };
}

export function useSpaceNotes(filter: SpaceNoteFilter) {
  const { data: available = false } = useSpaceAvailable();
  return useQuery({
    queryKey: [...queryKeys.space, "notes", filter],
    queryFn: () => backend().spaceNotes(filter),
    enabled: available,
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

export function useJournal(range: { after?: string; before?: string }) {
  const { data: available = false } = useSpaceAvailable();
  return useQuery({
    queryKey: [...queryKeys.space, "journal", range],
    queryFn: () => backend().journal(range),
    enabled: available,
    placeholderData: (previous) => previous,
  });
}

/** What went wrong, in the reader's language. */
export function spaceErrorText(error: unknown): string {
  if (error instanceof JmapMethodError && error.type === "overQuota") return translate("space.error.quota");
  const code = error instanceof BackendError ? error.code : "internal";
  if (code === "invalid_input" && error instanceof BackendError && error.message === "alreadyExists")
    return translate("space.journal.taken");
  if (code === "not_found") return translate("space.error.notFound");
  if (code === "forbidden") return translate("space.error.quota");
  if (code === "invalid_input") return translate("space.error.invalid");
  if (code === "connection_failed") return translate("space.error.connection");
  return translate("space.error.generic");
}

/** Every change in Space, with the toasts and the refresh after each; undefined when it failed. */
export function useSpaceActions() {
  const client = useQueryClient();
  const run = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await work();
    } catch (error) {
      toast(spaceErrorText(error), "error");
      return undefined;
    } finally {
      await client.invalidateQueries({ queryKey: queryKeys.space });
    }
  };
  const saveTask = (id: string | null, input: SpaceTaskInput) => run(() => backend().saveSpaceTask(id, input));
  const saveNote = (id: string | null, input: SpaceNoteInput) => run(() => backend().saveSpaceNote(id, input));
  const undoable = (message: string, undo: () => void) =>
    toast(message, "success", undefined, { action: { label: translate("space.undo"), run: undo } });
  return {
    capture: (text: string) => run(() => backend().spaceCapture(text)),
    saveTask,
    saveNote,
    saveJournal: (id: string | null, input: JournalInput) => run(() => backend().saveJournal(id, input)),
    removeJournal: (id: string) => run(() => backend().removeJournal(id)),
    /** Checks it off; it leaves the open lists, so with undo. */
    checkOff: async (task: SpaceTask) => {
      if ((await saveTask(task.id, { done: true })) === undefined) return;
      undoable(translate("space.task.checkedOff"), () => void saveTask(task.id, { done: false }));
    },
    removeTask: (id: string) => run(() => backend().removeSpaceTask(id)),
    /** Deletes it; undo writes it again as a new note with the same text, tags and pin. */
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
        () => void saveNote(null, { state: note.state, text: note.text, tags: note.tags, pinned: note.pinned }),
      );
    },
    /** A captured note becomes a task in the inbox; the note goes. */
    toTask: async (note: SpaceNote) => {
      const text = note.text.trim();
      const title = text.split("\n")[0]!.slice(0, 1000);
      const id = await saveTask(null, { title, notes: text === title ? "" : text, bucket: "inbox" });
      if (id === undefined) return;
      await run(() => backend().removeSpaceNote(note.id));
      toast(translate("space.note.madeTask"), "success");
    },
  };
}
