import { backend } from "@/backend/backend";
import type { Folder, Message } from "@/backend/types";
import { translate } from "@/i18n";
import { errorText } from "@/lib/errorText";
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
    messages,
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
        .catch((error: unknown) => toast(errorText(error), "error"))
        .finally(() => void refresh());
    };
    rememberUndo(undo);
    const text = blocked.serverId ? "toast.blockedOnServer" : "toast.blocked";
    toast(translate(text, { entry: blocked.entry }), "success", undefined, {
      duration: 8000,
      action: { label: translate("toast.undo"), run: undo },
    });
  } catch (error) {
    toast(errorText(error), "error");
  } finally {
    await refresh();
  }
}

/** Resolves whether the action worked; what it couldn't even start with shows as a toast. */
export async function orToast(work: Promise<unknown>): Promise<boolean> {
  try {
    return (await work) !== false;
  } catch (error) {
    toast(errorText(error), "error");
    return false;
  }
}

/** Actions on several conversations of the list at once; each resolves whether it worked. */
export function useSelectionActions() {
  const actions = useMessageActions();
  const conversations = useSettings((s) => s.conversations);
  const snoozing = useSnooze();

  // One request for the whole selection, without bodies: the actions need only ids, folders and flags.
  const messagesOf = (threadIds: string[]) => backend().selectionMessages(threadIds, conversations);

  return {
    messagesOf,
    archive: (threadIds: string[]) => orToast(messagesOf(threadIds).then(actions.archive)),
    trash: (threadIds: string[]) => actions.trash(messagesOf(threadIds), { threadIds }),
    spam: (threadIds: string[], spam: boolean) =>
      orToast(messagesOf(threadIds).then((messages) => actions.spam(messages, spam))),
    read: (threadIds: string[], seen: boolean) =>
      orToast(messagesOf(threadIds).then((messages) => actions.setFlags(ids(messages), { seen }))),
    flag: (threadIds: string[], flagged: boolean) =>
      orToast(messagesOf(threadIds).then((messages) => actions.setFlags(ids(messages), { flagged }))),
    /** Opens the question where to; `onMoved` runs once they moved. */
    move: (threadIds: string[], onMoved?: () => void) =>
      orToast(messagesOf(threadIds).then((messages) => requestMove(messages, onMoved))),
    /** Opens the question until when; `onSnoozed` runs once they're away. */
    snooze: (threadIds: string[], onSnoozed?: () => void) =>
      orToast(messagesOf(threadIds).then((messages) => requestSnooze(messages, onSnoozed))),
    unsnooze: (threadIds: string[]) =>
      orToast(messagesOf(threadIds).then((messages) => snoozing.unsnooze(messages, threadIds))),
    /** Reply, reply all or forward, as from the reader: to the conversation's newest mail that is no draft. */
    answer: (threadId: string, mode: "reply" | "replyAll" | "forward") =>
      orToast(
        backend()
          .getThread(threadId, conversations)
          .then(({ messages }) => useUi.getState().openCompose({ mode, source: replySource(messages) })),
      ),
  };
}
