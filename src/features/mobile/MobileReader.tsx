import { NyuScene } from "@/components/nyu/scenes";
import { Button, EmptyState, Icon, IconButton, ICONS, useLongPress } from "@uwusuite/design";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Message } from "@/backend/types";
import { useT } from "@/i18n";
import { inTrash, useAccounts, useFolders, useMessageActions, useThread } from "@/lib/queries";
import { useUi } from "@/state/ui";
import { ListLabelChips } from "../assist/LabelChips";
import { ThreadSummary, useThreadAssistActions } from "../assist/ReaderAssist";
import { useAssistOptions } from "../assist/useAssist";
import { useMcpOptions } from "../approvals/useApprovals";
import { codeForMessages, useVerificationCodes } from "../codes/codes";
import { CodeHint } from "../codes/VerificationCodeBar";
import { MessageView, ReaderMenuContext, type MessageMenuGroups } from "../mail/MessageView";
import { ActionMenu, type PhoneAction } from "./ActionMenu";
import { requestMove } from "../mail/selection";
import { requestSnooze, someSnoozed, useSnooze } from "../mail/snooze";
import { mailRights } from "../mail/rights";
import { useNyuOnOpen } from "../mail/nyuOnOpen";
import { replySource } from "@/features/compose/draft";

/** Messages that start expanded: the newest one plus every unread one. */
function initiallyExpanded(messages: Message[]) {
  const ids = new Set(messages.filter((m) => !m.flags.seen).map((m) => m.id));
  const last = messages[messages.length - 1];
  if (last) ids.add(last.id);
  return ids;
}

/**
 * One of the four big buttons at the bottom: an icon only, its name for screen readers and as a
 * tooltip, and shown above it on a long press.
 */
function BarButton({
  icon: Glyph,
  label,
  onClick,
  onHint,
  tabIndex,
  danger,
  popup,
}: {
  icon: LucideIcon;
  label: string;
  onClick: (at: { x: number; y: number }) => void;
  onHint: (label: string | null) => void;
  tabIndex: number;
  danger?: boolean;
  popup?: boolean;
}) {
  const press = useLongPress(() => onHint(label));
  return (
    <button
      type="button"
      {...press}
      onPointerUp={() => {
        press.onPointerUp();
        onHint(null);
      }}
      onPointerCancel={() => {
        press.onPointerCancel();
        onHint(null);
      }}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        onClick({ x: box.left + box.width / 2, y: box.top });
      }}
      aria-label={label}
      aria-haspopup={popup ? "menu" : undefined}
      title={label}
      tabIndex={tabIndex}
      className={clsx(
        "grid h-12 min-w-12 flex-1 place-items-center rounded-2xl focus-visible:shadow-focus focus-visible:outline-none active:bg-accent-tint",
        danger ? "text-danger-ink" : "text-accent-ink",
      )}
    >
      <Icon icon={Glyph} size="lg" />
    </button>
  );
}

/** A conversation on the phone: back, previous/next, star and one "…" on top, the four main actions at thumb height. */
export function MobileReader({ threadId }: { threadId: string }) {
  const { t } = useT();
  const selectThread = useUi((s) => s.selectThread);
  const openCompose = useUi((s) => s.openCompose);
  const visible = useUi((s) => s.visibleThreadIds);
  const { data, isPending, isError, refetch, isRefetching } = useThread(threadId);
  const { data: accounts = [] } = useAccounts();
  const { data: folders = [] } = useFolders();
  const { data: assistOptions } = useAssistOptions();
  const { data: mcpOptions } = useMcpOptions();
  const actions = useMessageActions();
  const codes = useVerificationCodes();
  // Each open mail puts its own actions (print, block, parcel …) here for the one "…" menu.
  const [messageMenus] = useState(() => new Map<string, MessageMenuGroups>());
  const [menu, setMenu] = useState<{ kind: "all" | "reply"; at: { x: number; y: number } } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [focused, setFocused] = useState(0);
  const [barHidden, setBarHidden] = useState(false);
  const lastScroll = useRef(0);
  const messages = data?.messages;
  const loadedThreadId = data?.thread.id;
  useNyuOnOpen(data);
  const mine = useMemo(() => new Set(accounts.map((account) => account.email.toLowerCase())), [accounts]);
  const shared = (messages ?? []).some((m) => folders.find((f) => f.id === m.folderId)?.shared === true);
  const assist = useThreadAssistActions({ threadId, messages: messages ?? [], own: !shared, mine });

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

  const back = () => selectThread(null);
  const { unsnooze } = useSnooze();
  // The previous and next conversation of the list the reader was opened from.
  const position = visible.indexOf(threadId);
  const previousId = position > 0 ? visible[position - 1] : undefined;
  const nextId = position >= 0 ? visible[position + 1] : undefined;

  const backHeader = (
    <header className="flex h-14 items-center px-2">
      <IconButton icon={ICONS.back} label={t("reader.back")} onClick={back} />
    </header>
  );

  if (isError && !data) {
    return (
      <section className="flex h-full flex-col bg-canvas">
        {backHeader}
        <EmptyState
          art={<NyuScene name="loadError" />}
          title={t("reader.error.title")}
          body={t("reader.error.body")}
          action={
            <Button icon={ICONS.refresh} busy={isRefetching} onClick={() => void refetch()}>
              {t("reader.error.retry")}
            </Button>
          }
          className="flex-1"
        />
      </section>
    );
  }

  if (isPending || !data) {
    return (
      <section className="flex h-full flex-col bg-canvas">
        {backHeader}
        <p className="flex flex-1 items-center justify-center text-meta text-muted">{t("reader.loading")}</p>
      </section>
    );
  }

  const all = data.messages;
  const latest = all[all.length - 1]!;
  const source = replySource(all);
  const ids = all.map((m) => m.id);
  const flagged = data.thread.flagged;
  const hiddenCount = all.filter((m) => !expanded.has(m.id)).length;
  const leaveAfter = (work: Promise<unknown>) => void work.then(back);
  const inJunk = all.every((m) => folders.find((f) => f.id === m.folderId)?.role === "junk");
  const rights = mailRights(
    all.map((m) => m.folderId),
    folders,
  );
  const trashed = inTrash(all, folders);
  const code = codeForMessages(all, data.thread.id, codes);
  const labelsAvailable = Boolean(assistOptions) || Boolean(mcpOptions);

  const replies: PhoneAction[] = [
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
  const archive: PhoneAction[] = rights.archive
    ? [
        {
          id: "archive",
          icon: ICONS.archive,
          label: t("reader.archive"),
          onSelect: () => leaveAfter(actions.archive(ids)),
        },
      ]
    : [];
  const move: PhoneAction[] = rights.remove
    ? [{ id: "move", icon: ICONS.move, label: t("reader.move"), onSelect: () => requestMove(all, back) }]
    : [];
  const remove: PhoneAction[] = rights.remove
    ? [
        {
          id: "delete",
          icon: ICONS.delete,
          label: trashed || rights.shared ? t("reader.deleteForever") : t("reader.trash"),
          danger: true,
          onSelect: () => void actions.trash(all, { threadIds: [threadId] }).then((gone) => gone && back()),
        },
      ]
    : [];

  /** Every action of the page, in the order Lorin asked for; the bottom bar repeats four of them. */
  const everything = (): PhoneAction[][] => {
    // The newest open mail that put its actions in (drafts have none).
    const own = [...all].reverse().find((m) => messageMenus.has(m.id));
    const fromMail = own ? messageMenus.get(own.id)! : { parcel: [], more: [] };
    return [
      replies,
      [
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
                onSelect: () => void actions.setFlags(flagged ? ids : [latest.id], { flagged: !flagged }),
              },
            ]
          : []),
        ...(rights.flag && labelsAvailable
          ? [
              {
                id: "label",
                icon: ICONS.label,
                label: t("mobile.reader.label"),
                onSelect: () => useUi.getState().openLabelPicker([threadId]),
              },
            ]
          : []),
      ],
      [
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
        ...(rights.remove && !rights.shared
          ? [
              {
                id: "snooze",
                icon: ICONS.reminder,
                label: t("snooze.action"),
                onSelect: () => requestSnooze(all, back),
              },
            ]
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
      ],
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

  const bar: { action: PhoneAction; popup?: boolean }[] = [
    ...remove.map((action) => ({ action })),
    ...archive.map((action) => ({ action })),
    ...move.map((action) => ({ action })),
    {
      action: { id: "replies", icon: ICONS.reply, label: t("reader.reply"), onSelect: () => undefined },
      popup: true,
    },
  ];
  const active = Math.min(focused, bar.length - 1);
  // One stop in the tab order; the arrow keys move along the bar (toolbar pattern).
  const onBarKey = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (active + step + bar.length) % bar.length;
    setFocused(next);
    event.currentTarget.querySelectorAll("button")[next]?.focus();
  };

  return (
    <section className="flex h-full min-w-0 flex-col bg-canvas" aria-label={data.thread.subject}>
      <header className="relative flex h-14 shrink-0 items-center gap-0.5 border-b border-hairline bg-surface px-1.5">
        <IconButton icon={ICONS.back} label={t("reader.back")} onClick={back} />
        <IconButton
          icon={ICONS.collapse}
          label={t("mobile.reader.previous")}
          disabled={!previousId}
          onClick={() => previousId && selectThread(previousId)}
        />
        <IconButton
          icon={ICONS.expand}
          label={t("mobile.reader.next")}
          disabled={!nextId}
          onClick={() => nextId && selectThread(nextId)}
        />
        <span className="flex-1" aria-hidden />
        {rights.flag && (
          <IconButton
            icon={ICONS.favorite}
            label={flagged ? t("reader.unflag") : t("reader.flag")}
            active={flagged}
            onClick={() => void actions.setFlags(flagged ? ids : [latest.id], { flagged: !flagged })}
          />
        )}
        <IconButton
          icon={ICONS.more}
          label={t("mobile.more")}
          aria-haspopup="menu"
          aria-expanded={menu?.kind === "all"}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setMenu({ kind: "all", at: { x: box.right, y: box.bottom } });
          }}
        />
        {rights.shared && !rights.flag && !rights.remove && <span className="sr-only">{t("sharing.readOnly")}</span>}
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        onScroll={(event) => {
          const top = event.currentTarget.scrollTop;
          const atBottom = top + event.currentTarget.clientHeight >= event.currentTarget.scrollHeight - 8;
          if (Math.abs(top - lastScroll.current) > 8) setBarHidden(top > lastScroll.current && top > 40 && !atBottom);
          lastScroll.current = top;
        }}
      >
        <div className="flex flex-col gap-2.5 px-2.5 pt-3 pb-[calc(6rem+env(safe-area-inset-bottom))]">
          {(code || (data.thread.keywords?.length ?? 0) > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 px-1.5">
              <ListLabelChips keywords={data.thread.keywords} />
              {code && (
                <span className="inline-flex h-6 items-center rounded-full bg-accent-tint px-2.5 text-caption font-bold text-accent-ink">
                  {t("codes.tag")}
                </span>
              )}
            </div>
          )}
          <h1 className="selectable px-1.5 pb-1 text-title leading-tight font-extrabold tracking-[-0.01em]">
            {data.thread.subject || t("reader.noSubject")}
          </h1>
          {code && <CodeHint code={code} />}
          <ThreadSummary threadId={latest.threadId} count={all.length} />
          {hiddenCount > 1 && (
            <button
              type="button"
              onClick={() => expand(ids)}
              className="self-start rounded-full bg-accent-tint px-3 py-1.5 text-meta font-semibold text-accent-ink"
            >
              {t("reader.earlier", { count: hiddenCount })}
            </button>
          )}
          <ReaderMenuContext.Provider value={messageMenus}>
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

      {hint && (
        <p
          role="status"
          className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mx-auto w-max max-w-[80vw] animate-pop truncate rounded-full bg-elevated px-3.5 py-1.5 text-meta font-semibold shadow-float"
        >
          {hint}
        </p>
      )}
      <nav
        role="toolbar"
        aria-label={t("mobile.actions")}
        onKeyDown={onBarKey}
        className={clsx(
          "fixed inset-x-0 bottom-0 z-10 flex justify-around gap-2 border-t border-hairline bg-surface/95 px-[max(0.75rem,env(safe-area-inset-left))] pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] backdrop-blur transition-transform duration-200",
          barHidden && "translate-y-full",
        )}
      >
        {bar.map(({ action, popup }, index) => (
          <BarButton
            key={action.id}
            icon={action.icon}
            label={action.label}
            popup={popup}
            tabIndex={index === active ? 0 : -1}
            onHint={setHint}
            onClick={(at) => {
              setFocused(index);
              if (popup) setMenu({ kind: "reply", at });
              else action.onSelect();
            }}
          />
        ))}
      </nav>

      <ActionMenu
        open={menu !== null}
        onClose={() => setMenu(null)}
        at={menu?.at}
        label={menu?.kind === "reply" ? t("reader.reply") : t("mobile.reader.menu")}
        groups={menu?.kind === "reply" ? [replies] : menu ? everything() : []}
      />
    </section>
  );
}
