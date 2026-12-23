import { NyuScene } from "@/components/nyu/scenes";
import { Button, EmptyState, Icon, IconButton, ICONS, Menu, type MenuItem } from "@uwusuite/design";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Message } from "@/backend/types";
import { useT } from "@/i18n";
import { inTrash, useAccounts, useFolders, useMessageActions, useThread } from "@/lib/queries";
import { useUi } from "@/state/ui";
import { ListLabelChips } from "../assist/LabelChips";
import { ThreadAssistButton, ThreadSummary } from "../assist/ReaderAssist";
import { codeForMessages, useVerificationCodes } from "../codes/codes";
import { CodeHint } from "../codes/VerificationCodeBar";
import { MessageView, ReaderMenuContext } from "./MessageView";
import { useReaderActions } from "./readerActions";
import { menuEntries } from "../mobile/ActionMenu";
import { mailRights } from "./rights";
import { requestMove } from "./selection";
import { requestSnooze, someSnoozed, useSnooze } from "./snooze";
import { useNyuOnOpen } from "./nyuOnOpen";
import { replySource } from "@/features/compose/draft";

interface ThreadReaderProps {
  variant: "simple" | "pro";
  className?: string;
}

/** Messages that start expanded: the newest one plus every unread one. */
function initiallyExpanded(messages: Message[]) {
  const ids = new Set(messages.filter((m) => !m.flags.seen).map((m) => m.id));
  const last = messages[messages.length - 1];
  if (last) ids.add(last.id);
  return ids;
}

export function ThreadReader({ variant, className }: ThreadReaderProps) {
  const { t } = useT();
  const threadId = useUi((s) => s.selectedThreadId);
  const selectThread = useUi((s) => s.selectThread);
  const openCompose = useUi((s) => s.openCompose);
  const { data, isPending, isError, refetch, isRefetching } = useThread(threadId);
  const { data: accounts = [] } = useAccounts();
  const { data: folders = [] } = useFolders();
  const actions = useMessageActions();
  const codes = useVerificationCodes();
  const { unsnooze } = useSnooze();
  const reader = useReaderActions(threadId, data, accounts);
  const [menuOpen, setMenuOpen] = useState(false);
  const messages = data?.messages;
  const loadedThreadId = data?.thread.id;
  useNyuOnOpen(data);

  // Snapshot per thread: marking messages as read must not collapse them again.
  const initial = useMemo(
    () => (messages ? initiallyExpanded(messages) : new Set<string>()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loadedThreadId],
  );
  const [opened, setOpened] = useState<{ threadId: string; ids: Set<string> } | null>(null);
  const expanded = opened && opened.threadId === loadedThreadId ? opened.ids : initial;
  const expand = (ids: string[]) => {
    if (loadedThreadId) setOpened({ threadId: loadedThreadId, ids: new Set([...expanded, ...ids]) });
  };

  useEffect(() => {
    if (!messages) return;
    const unseen = messages.filter((m) => !m.flags.seen);
    // In a folder shared to read only, opening a mail leaves it unread for its owner.
    const allowed = mailRights(
      unseen.map((m) => m.folderId),
      folders,
    ).markSeen;
    if (unseen.length > 0 && allowed)
      void actions.setFlags(
        unseen.map((m) => m.id),
        { seen: true },
      );
    // Only when a different thread finished loading, not on every refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedThreadId]);

  if (!threadId) {
    return (
      <section className={clsx("flex h-full items-center justify-center bg-surface", className)}>
        <EmptyState
          art={<NyuScene name="pick" />}
          compact={variant === "pro"}
          title={t("reader.empty.title")}
          body={t("reader.empty.body")}
        />
      </section>
    );
  }

  if (isError && !data) {
    return (
      <section className={clsx("flex h-full items-center justify-center bg-surface", className)}>
        <EmptyState
          art={<NyuScene name="loadError" />}
          compact={variant === "pro"}
          title={t("reader.error.title")}
          body={t("reader.error.body")}
          action={
            <Button icon={ICONS.refresh} busy={isRefetching} onClick={() => void refetch()}>
              {t("reader.error.retry")}
            </Button>
          }
        />
      </section>
    );
  }

  if (isPending || !data) {
    return (
      <section className={clsx("flex h-full items-center justify-center bg-surface text-meta text-muted", className)}>
        {t("reader.loading")}
      </section>
    );
  }

  const all = data.messages;
  const latest = all[all.length - 1]!;
  const source = replySource(all);
  const ids = all.map((m) => m.id);
  const flagged = data.thread.flagged;
  const hiddenCount = all.filter((m) => !expanded.has(m.id)).length;
  const inJunk = all.every((m) => folders.find((f) => f.id === m.folderId)?.role === "junk");
  const trashed = inTrash(all, folders);
  const rights = mailRights(
    all.map((m) => m.folderId),
    folders,
  );
  const folder = folders.find((f) => f.id === latest.folderId);
  const code = codeForMessages(all, data.thread.id, codes);
  const snoozed = someSnoozed(all, folders);
  // The toolbar's fast path for the rarer actions, where it has room; the "…" has them all.
  const secondary: (MenuItem & { id: string; icon: LucideIcon; label: string })[] = [
    // Snoozed mail waits in the account's own Snoozed folder.
    ...(rights.remove && !rights.shared
      ? [
          {
            id: "snooze",
            icon: ICONS.reminder,
            label: t("snooze.action"),
            onSelect: () => requestSnooze(all, () => selectThread(null)),
          },
        ]
      : []),
    ...(snoozed
      ? [
          {
            id: "unsnooze",
            icon: ICONS.inbox,
            label: t("snooze.unsnooze"),
            onSelect: () => void unsnooze(all, [data.thread.id]).then(() => selectThread(null)),
          },
        ]
      : []),
    ...(rights.spam
      ? [
          {
            id: "spam",
            icon: inJunk ? ICONS.notSpam : ICONS.spam,
            label: inJunk ? t("reader.notSpam") : t("reader.spam"),
            onSelect: () => void actions.spam(ids, !inJunk).then(() => selectThread(null)),
          },
        ]
      : []),
    ...(rights.markSeen
      ? [
          {
            id: "unread",
            icon: ICONS.unread,
            label: t("reader.markUnread"),
            onSelect: () => void actions.setFlags([latest.id], { seen: false }).then(() => selectThread(null)),
          },
        ]
      : []),
  ];

  return (
    <section
      data-reader
      className={clsx("@container flex h-full min-w-0 flex-col bg-surface", className)}
      aria-label={data.thread.subject}
    >
      <header className="flex min-w-0 items-center gap-1 border-b border-hairline bg-surface px-3 py-2">
        {variant === "simple" && (
          <IconButton
            icon={ICONS.back}
            label={t("reader.back")}
            onClick={() => selectThread(null)}
            className="mr-1 lg:hidden"
          />
        )}
        <ReplyButton
          icon={ICONS.reply}
          label={t("reader.reply")}
          primary
          onClick={() => openCompose({ mode: "reply", source })}
        />
        <ReplyButton
          icon={ICONS.replyAll}
          label={t("reader.replyAll")}
          onClick={() => openCompose({ mode: "replyAll", source })}
        />
        <ReplyButton
          icon={ICONS.forward}
          label={t("reader.forward")}
          onClick={() => openCompose({ mode: "forward", source })}
        />
        <span className="min-w-2 flex-1" aria-hidden />
        {rights.archive && (
          <IconButton
            icon={ICONS.archive}
            label={t("reader.archive")}
            onClick={() => void actions.archive(ids).then(() => selectThread(null))}
          />
        )}
        {rights.remove && (
          <IconButton
            icon={ICONS.delete}
            label={trashed ? t("reader.deleteForever") : t("reader.trash")}
            onClick={() =>
              void actions.trash(all, { threadIds: [threadId] }).then((gone) => gone && selectThread(null))
            }
          />
        )}
        {rights.remove && (
          <IconButton
            icon={ICONS.move}
            label={t("reader.move")}
            onClick={() => requestMove(all, () => selectThread(null))}
          />
        )}
        {rights.flag && (
          <IconButton
            icon={ICONS.favorite}
            label={flagged ? t("reader.unflag") : t("reader.flag")}
            active={flagged}
            onClick={() => void actions.setFlags(flagged ? ids : [latest.id], { flagged: !flagged })}
          />
        )}
        {secondary.map((item) => (
          <IconButton
            key={item.id}
            icon={item.icon}
            label={item.label}
            onClick={item.onSelect}
            className="@max-[880px]:hidden"
          />
        ))}
        <ThreadAssistButton
          threadId={latest.threadId}
          messages={all}
          own={!rights.shared}
          mine={new Set(accounts.map((account) => account.email.toLowerCase()))}
        />
        {/* Every action of the page, also those the toolbar shows; built on opening, when the mails have put theirs in. */}
        {reader && (
          <Menu
            align="end"
            open={menuOpen}
            onOpenChange={setMenuOpen}
            label={t("mobile.reader.menu")}
            items={menuOpen ? menuEntries(reader.everything()) : []}
            trigger={({ toggle, ...aria }) => (
              <IconButton icon={ICONS.more} label={t("mobile.more")} onClick={toggle} {...aria} />
            )}
          />
        )}
        {rights.shared && !rights.flag && (
          <span className="ml-2 truncate text-caption font-semibold text-muted">{t("sharing.readOnly")}</span>
        )}
      </header>

      <div data-reader-scroll className="min-h-0 flex-1 overflow-y-auto">
        {/* The mail fills the reading pane; only very wide windows keep lines readable with a cap. */}
        <div className={clsx("mx-auto flex w-full max-w-[1400px] flex-col gap-3", variant === "pro" ? "p-4" : "p-3")}>
          <div className="flex flex-wrap items-center gap-1.5 px-1 pt-1">
            {folder && (
              <span className="inline-flex h-6 items-center rounded-full bg-elevated px-2.5 text-caption font-semibold text-muted">
                {folder.name}
              </span>
            )}
            <ListLabelChips keywords={data.thread.keywords} />
            {code && (
              <span className="inline-flex h-6 items-center rounded-full bg-accent-tint px-2.5 text-caption font-bold text-accent-ink">
                {t("codes.tag")}
              </span>
            )}
          </div>
          <h2 className="selectable -mt-1 px-1 pb-2 text-title leading-tight font-extrabold tracking-[-0.01em]">
            {data.thread.subject || t("reader.noSubject")}
          </h2>
          {code && <CodeHint code={code} />}
          <ThreadSummary threadId={latest.threadId} count={all.length} />
          {hiddenCount > 1 && (
            <button
              type="button"
              onClick={() => expand(ids)}
              className="self-start rounded-full bg-accent-tint px-3 py-1 text-meta font-semibold text-accent-ink hover:bg-accent-tint-strong"
            >
              {t("reader.earlier", { count: hiddenCount })}
            </button>
          )}
          <ReaderMenuContext.Provider value={reader && { menus: reader.menus, ownMenus: true }}>
            {all.map((message) => (
              <MessageView
                key={message.id}
                message={message}
                accounts={accounts}
                collapsed={!expanded.has(message.id)}
                onExpand={() => expand([message.id])}
              />
            ))}
          </ReaderMenuContext.Provider>
        </div>
      </div>
    </section>
  );
}

/** Reply, reply all and forward: with their names where the reader has room, else just the icon. */
function ReplyButton({
  icon: Glyph,
  label,
  primary,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  primary?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={clsx(
        "inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-2.5 text-meta font-semibold transition-colors @[720px]:px-3.5",
        primary
          ? "bg-accent-tint text-accent-ink hover:bg-accent-tint-strong"
          : "border border-line bg-surface text-ink hover:bg-elevated",
      )}
    >
      <Icon icon={Glyph} className="shrink-0" />
      <span className="hidden @[720px]:inline">{label}</span>
    </button>
  );
}
