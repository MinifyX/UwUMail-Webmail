import { ICONS } from "@uwusuite/design";
import { useMemo, useState } from "react";
import type { Account, ThreadDetail } from "@/backend/types";
import { useT } from "@/i18n";
import { inTrash, useFolders, useMessageActions } from "@/lib/queries";
import { useUi } from "@/state/ui";
import { useThreadAssistActions } from "../assist/ReaderAssist";
import { useAssistOptions } from "../assist/useAssist";
import { useMcpOptions } from "../approvals/useApprovals";
import { replySource } from "@/features/compose/draft";
import type { MessageMenuGroups, ReaderAction } from "./MessageView";
import { mailRights } from "./rights";
import { requestMove } from "./selection";
import { requestSnooze, someSnoozed, useSnooze } from "./snooze";

/**
 * Every action of a conversation for the reader's one "…" menu, in the order Lorin asked for:
 * Antworten · Markieren · Ablegen · Paket · KI · Mehr · Löschen. Phone and desktop share it; their
 * toolbars only repeat some of these as a fast path.
 */
export function useReaderActions(threadId: string | null, data: ThreadDetail | undefined, accounts: Account[]) {
  const { t } = useT();
  const selectThread = useUi((s) => s.selectThread);
  const openCompose = useUi((s) => s.openCompose);
  const { data: folders = [] } = useFolders();
  const { data: assistOptions } = useAssistOptions();
  const { data: mcpOptions } = useMcpOptions();
  const actions = useMessageActions();
  const { unsnooze } = useSnooze();
  // Each mail puts its own actions (parcel, print, block …) here; see ReaderMenuContext.
  const [menus] = useState(() => new Map<string, MessageMenuGroups>());
  const mine = useMemo(() => new Set(accounts.map((account) => account.email.toLowerCase())), [accounts]);
  const messages = data?.messages ?? [];
  const shared = messages.some((m) => folders.find((f) => f.id === m.folderId)?.shared === true);
  const assist = useThreadAssistActions({ threadId: threadId ?? "", messages, own: !shared, mine });

  if (!data || messages.length === 0) return null;
  const back = () => selectThread(null);
  const all = messages;
  const latest = all[all.length - 1]!;
  const source = replySource(all);
  const ids = all.map((m) => m.id);
  const flagged = data.thread.flagged;
  const leaveAfter = (work: Promise<unknown>) => void work.then(back);
  const inJunk = all.every((m) => folders.find((f) => f.id === m.folderId)?.role === "junk");
  const rights = mailRights(
    all.map((m) => m.folderId),
    folders,
  );
  const trashed = inTrash(all, folders);
  const labelsAvailable = Boolean(assistOptions) || Boolean(mcpOptions);

  const replies: ReaderAction[] = [
    {
      id: "reply",
      icon: ICONS.reply,
      label: t("reader.reply"),
      onSelect: () => openCompose({ mode: "reply", source }),
    },
    {
      id: "replyAll",
      icon: ICONS.replyAll,
      label: t("reader.replyAll"),
      onSelect: () => openCompose({ mode: "replyAll", source }),
    },
    {
      id: "forward",
      icon: ICONS.forward,
      label: t("reader.forward"),
      onSelect: () => openCompose({ mode: "forward", source }),
    },
  ];
  const archive: ReaderAction[] = rights.archive
    ? [
        {
          id: "archive",
          icon: ICONS.archive,
          label: t("reader.archive"),
          onSelect: () => leaveAfter(actions.archive(ids)),
        },
      ]
    : [];
  const move: ReaderAction[] = rights.remove
    ? [{ id: "move", icon: ICONS.move, label: t("reader.move"), onSelect: () => requestMove(all, back) }]
    : [];
  const remove: ReaderAction[] = rights.remove
    ? [
        {
          id: "delete",
          icon: ICONS.delete,
          label: trashed || rights.shared ? t("reader.deleteForever") : t("reader.trash"),
          danger: true,
          onSelect: () => void actions.trash(all, { threadIds: [data.thread.id] }).then((gone) => gone && back()),
        },
      ]
    : [];
  const toggleFlag = () => void actions.setFlags(flagged ? ids : [latest.id], { flagged: !flagged });
  const mark: ReaderAction[] = [
    ...(rights.markSeen
      ? [
          {
            id: "unread",
            icon: ICONS.unread,
            label: t("reader.markUnread"),
            onSelect: () => leaveAfter(actions.setFlags([latest.id], { seen: false })),
          },
        ]
      : []),
    ...(rights.flag
      ? [
          {
            id: "flag",
            icon: ICONS.favorite,
            label: flagged ? t("reader.unflag") : t("reader.flag"),
            onSelect: toggleFlag,
          },
        ]
      : []),
    ...(rights.flag && labelsAvailable
      ? [
          {
            id: "label",
            icon: ICONS.label,
            label: t("mobile.reader.label"),
            onSelect: () => useUi.getState().openLabelPicker([data.thread.id]),
          },
        ]
      : []),
  ];
  const file: ReaderAction[] = [
    ...archive,
    ...move,
    ...(rights.spam
      ? [
          {
            id: "spam",
            icon: inJunk ? ICONS.notSpam : ICONS.spam,
            label: inJunk ? t("reader.notSpam") : t("reader.spam"),
            onSelect: () => leaveAfter(actions.spam(ids, !inJunk)),
          },
        ]
      : []),
    // Snoozed mail waits in the account's own Snoozed folder.
    ...(rights.remove && !rights.shared
      ? [{ id: "snooze", icon: ICONS.reminder, label: t("snooze.action"), onSelect: () => requestSnooze(all, back) }]
      : []),
    ...(someSnoozed(all, folders)
      ? [
          {
            id: "unsnooze",
            icon: ICONS.inbox,
            label: t("snooze.unsnooze"),
            onSelect: () => leaveAfter(unsnooze(all, [data.thread.id])),
          },
        ]
      : []),
  ];

  /** The whole list; read when the menu opens, so the mails have put their actions in. */
  const everything = (): ReaderAction[][] => {
    // Parcel and blocking are about the newest mail that came in, not one's own reply after it.
    const newest = (received: boolean) =>
      [...all].reverse().find((m) => menus.has(m.id) && (!received || !mine.has(m.from.email.toLowerCase())));
    const mail = newest(true) ?? newest(false);
    const fromMail = mail ? menus.get(mail.id)! : { parcel: [], more: [] };
    return [
      replies,
      mark,
      file,
      fromMail.parcel,
      assist.map((action, index) => ({
        id: `ai${index}`,
        icon: action.icon,
        label: action.text,
        onSelect: action.onSelect,
      })),
      fromMail.more,
      remove,
    ];
  };

  return { menus, replies, archive, move, remove, file, toggleFlag, flagged, rights, everything };
}
