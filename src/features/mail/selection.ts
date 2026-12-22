import { backend } from "@/backend/backend";
import type { Folder, Message } from "@/backend/types";
import { translate } from "@/i18n";
import { useMessageActions } from "@/lib/queries";
import { useSettings } from "@/state/settings";
import { toast } from "@/state/toasts";
import { moveBack, rememberUndo } from "@/state/undo";
import { useUi } from "@/state/ui";
import { replySource } from "../compose/draft";
import { requestSnooze, useSnooze } from "./snooze";

/** Drag data type of mail list rows, for the looks of the drag only. */
export const THREAD_DRAG_TYPE = "application/x-uwumail-threads";

/**
 * What a drag of mail list rows carries. It stays in @uwusuite/design's drag session and is never
 * read from the DataTransfer, so a drag from another page can't move mail.
 */
export interface ThreadDrag {
  threads: { id: string; accountId: string }[];
  /** Where the rows are: a folder, or the role of a unified view (all inboxes). */
  from: { folderId?: string; role?: string };
}

/** Whether a folder takes a mail drag: not where the mail already is, and mail of its account. */
export function takesThreadDrag(drag: ThreadDrag, folder: Folder, accountId: string): boolean {
  if (!folder.selectable || folder.rights?.mayAddItems === false) return false;
  if (drag.from.folderId === folder.id || (drag.from.role && drag.from.role === folder.role)) return false;
  return drag.threads.some((thread) => thread.accountId === accountId);
}

const ids = (messages: Message[]) => messages.map((message) => message.id);

/** Opens "Move to…" for these messages; `onMoved` runs once they moved. */
export function requestMove(messages: Message[], onMoved?: () => void) {
  if (messages.length === 0) return;
  useUi.getState().openMove({
    messageIds: ids(messages),
    accountIds: [...new Set(messages.map((message) => message.accountId))],
    onMoved,
  });
}

/** Blocks an address or @domain, on the account's UwUMail server where there is one, and puts these messages into junk, with undo. */
export async function blockSender(entry: string, accountId: string, messageIds: string[], refresh: () => unknown) {
  try {
    const blocked = await backend().blockSender(entry, accountId);
    const moved = await backend().markSpam(messageIds, true);
    const undo = () => {
      void backend()
        .unblockSender(blocked)
        .then(() => moveBack(moved))
        .then(() => toast(translate("toast.unblocked", { entry: blocked.entry })))
        .catch((error: unknown) => toast(error instanceof Error ? error.message : String(error), "error"))
        .finally(() => void refresh());
    };
    rememberUndo(undo);
    const text = blocked.serverId ? "toast.blockedOnServer" : "toast.blocked";
    toast(translate(text, { entry: blocked.entry }), "success", undefined, {
      duration: 8000,
      action: { label: translate("toast.undo"), run: undo },
    });
  } catch (error) {
    toast(error instanceof Error ? error.message : String(error), "error");
  } finally {
    await refresh();
  }
}

/** Actions on several conversations of the list at once. */
export function useSelectionActions() {
  const actions = useMessageActions();
  const conversations = useSettings((s) => s.conversations);
  const snoozing = useSnooze();

  // One request for the whole selection, without bodies: the actions need only ids, folders and flags.
  const messagesOf = (threadIds: string[]) => backend().selectionMessages(threadIds, conversations);

  return {
    messagesOf,
    archive: async (threadIds: string[]) => actions.archive(ids(await messagesOf(threadIds))),
    trash: (threadIds: string[]) => actions.trash(messagesOf(threadIds), { threadIds }),
    spam: async (threadIds: string[], spam: boolean) => actions.spam(ids(await messagesOf(threadIds)), spam),
    read: async (threadIds: string[], seen: boolean) => actions.setFlags(ids(await messagesOf(threadIds)), { seen }),
    flag: async (threadIds: string[], flagged: boolean) =>
      actions.setFlags(ids(await messagesOf(threadIds)), { flagged }),
    move: async (threadIds: string[], onMoved?: () => void) => requestMove(await messagesOf(threadIds), onMoved),
    snooze: async (threadIds: string[], onSnoozed?: () => void) =>
      requestSnooze(await messagesOf(threadIds), onSnoozed),
    unsnooze: async (threadIds: string[]) => snoozing.unsnooze(await messagesOf(threadIds), threadIds),
    /** Reply, reply all or forward, as from the reader: to the conversation's newest mail that is no draft. */
    answer: async (threadId: string, mode: "reply" | "replyAll" | "forward") => {
      const { messages } = await backend().getThread(threadId, conversations);
      useUi.getState().openCompose({ mode, source: replySource(messages) });
    },
  };
}
