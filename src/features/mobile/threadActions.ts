import { useQueryClient } from "@tanstack/react-query";
import { backend } from "@/backend/backend";
import type { ThreadSummary } from "@/backend/types";
import { queryKeys, useMessageActions } from "@/lib/queries";
import { useSettings } from "@/state/settings";
import type { SwipeAction } from "@/state/settings";
import { orToast } from "../mail/selection";
import { requestSnooze } from "../mail/snooze";

/** Swipe and selection actions work on whole conversations, so they first look up the messages. */
export function useThreadActions() {
  const client = useQueryClient();
  const conversations = useSettings((s) => s.conversations);
  const actions = useMessageActions();

  const conversationsOf = (threads: ThreadSummary[]) =>
    Promise.all(
      threads.map((thread) =>
        client.fetchQuery({
          queryKey: [...queryKeys.thread, thread.id, conversations],
          queryFn: () => backend().getThread(thread.id, conversations),
          staleTime: 30_000,
        }),
      ),
    );

  /** `inJunk`: the threads lie in junk, so "spam" takes them back out. */
  const act = async (action: Exclude<SwipeAction, "none">, threads: ThreadSummary[], inJunk = false) => {
    // The rows leave at once; their messages load behind it.
    if (action === "trash")
      return actions.trash(
        conversationsOf(threads).then((details) => details.flatMap((detail) => detail.messages)),
        { threadIds: threads.map((thread) => thread.id) },
      );
    const details = await conversationsOf(threads);
    const messages = details.flatMap((detail) => detail.messages);
    const ids = messages.map((message) => message.id);
    switch (action) {
      case "read": {
        const anyUnread = threads.some((thread) => thread.unreadCount > 0);
        if (anyUnread) return actions.setFlags(ids, { seen: true });
        // Marking unread only needs the newest message of each conversation.
        const latest = details.map((detail) => detail.messages.at(-1)?.id);
        return actions.setFlags(
          latest.filter((id): id is string => id !== undefined),
          { seen: false },
        );
      }
      case "flag": {
        const allFlagged = threads.every((thread) => thread.flagged);
        return actions.setFlags(ids, { flagged: !allFlagged });
      }
      case "archive":
        return actions.archive(messages);
      case "spam":
        return actions.spam(messages, !inJunk);
      case "snooze":
        return requestSnooze(messages);
    }
  };

  /** Resolves whether it worked; what didn't shows as a toast. */
  const run = (...args: Parameters<typeof act>) => orToast(act(...args));

  return { run };
}
