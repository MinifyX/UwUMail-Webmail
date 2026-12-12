import { ICONS } from "@uwusuite/design";
import type { LucideIcon } from "lucide-react";
import type { ThreadSummary } from "@/backend/types";
import type { MailRights } from "./rights";

export type ListCommandId =
  | "reply"
  | "replyAll"
  | "forward"
  | "archive"
  | "trash"
  | "read"
  | "flag"
  | "move"
  | "snooze"
  | "unsnooze"
  | "labels"
  | "spam";

export interface ListCommand {
  id: ListCommandId;
  icon: LucideIcon;
  label: string;
  danger?: boolean;
}

interface Where {
  rights: MailRights;
  isTrash: boolean;
  isJunk: boolean;
  isSnoozed: boolean;
  isDrafts: boolean;
  hasLabels: boolean;
}

/**
 * What can be done with these conversations of the list, in the order of the selection bar.
 * Answering is only offered for one conversation, and not for drafts.
 */
export function listCommands(targets: ThreadSummary[], where: Where, t: (key: string) => string): ListCommand[] {
  const { rights } = where;
  const anyUnread = targets.some((thread) => thread.unreadCount > 0);
  const allFlagged = targets.length > 0 && targets.every((thread) => thread.flagged);
  const single = targets.length === 1 && !where.isDrafts;
  const all: (ListCommand | false)[] = [
    single && { id: "reply", icon: ICONS.reply, label: t("reader.reply") },
    single && { id: "replyAll", icon: ICONS.replyAll, label: t("reader.replyAll") },
    single && { id: "forward", icon: ICONS.forward, label: t("reader.forward") },
    rights.archive && { id: "archive", icon: ICONS.archive, label: t("reader.archive") },
    rights.remove && {
      id: "trash",
      icon: ICONS.delete,
      label: where.isTrash ? t("reader.deleteForever") : t("reader.trash"),
      danger: true,
    },
    rights.markSeen && {
      id: "read",
      icon: ICONS.unread,
      label: anyUnread ? t("list.markRead") : t("reader.markUnread"),
    },
    rights.flag && { id: "flag", icon: ICONS.favorite, label: allFlagged ? t("reader.unflag") : t("reader.flag") },
    rights.remove && { id: "move", icon: ICONS.move, label: t("reader.move") },
    // Snoozed mail waits in the account's own Snoozed folder.
    !rights.shared && rights.remove && { id: "snooze", icon: ICONS.reminder, label: t("snooze.action") },
    where.isSnoozed && { id: "unsnooze", icon: ICONS.inbox, label: t("snooze.unsnooze") },
    rights.flag && where.hasLabels && { id: "labels", icon: ICONS.label, label: t("labels.quick.button") },
    rights.spam && {
      id: "spam",
      icon: where.isJunk ? ICONS.notSpam : ICONS.spam,
      label: where.isJunk ? t("reader.notSpam") : t("reader.spam"),
    },
  ];
  return all.filter((command) => command !== false);
}

/** The right-click menu's order: answering first, deleting last; the labels get their own section there. */
export function menuOrder(commands: ListCommand[]): ListCommand[] {
  const rest = commands.filter((command) => command.id !== "labels");
  return [...rest.filter((command) => command.id !== "trash"), ...rest.filter((command) => command.id === "trash")];
}
