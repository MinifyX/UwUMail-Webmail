import type { Folder, MailboxView, Message } from "@/backend/types";

/**
 * The messages of a conversation that archiving, spam and moving take along: not the own sent mail,
 * drafts or what's in the trash, unless the list on screen is that very folder. A conversation of
 * nothing but sent mail goes as it is.
 */
export function movableMessages(messages: Message[], folders: Folder[], view: MailboxView): Message[] {
  const roleOf = (message: Message) => folders.find((folder) => folder.id === message.folderId)?.role;
  const here = (message: Message) =>
    view.kind === "folder"
      ? view.folderId === message.folderId
      : view.kind === "unified" && view.role === roleOf(message);
  const kept = messages.filter(
    (message) => here(message) || (!message.flags.draft && !["drafts", "trash"].includes(roleOf(message) ?? "")),
  );
  const received = kept.filter((message) => here(message) || roleOf(message) !== "sent");
  return [received, kept].find((list) => list.length > 0) ?? messages;
}
