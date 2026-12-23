import { NyuScene } from "@/components/nyu/scenes";
import { Button, EmptyState, Icon, IconButton, ICONS, useLongPress } from "@uwusuite/design";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import type { Message } from "@/backend/types";
import { useT } from "@/i18n";
import { useAccounts, useFolders, useMessageActions, useThread } from "@/lib/queries";
import { useUi } from "@/state/ui";
import { ListLabelChips } from "../assist/LabelChips";
import { ThreadSummary } from "../assist/ReaderAssist";
import { codeForMessages, useVerificationCodes } from "../codes/codes";
import { CodeHint } from "../codes/VerificationCodeBar";
import { MessageView, ReaderMenuContext } from "../mail/MessageView";
import { useReaderActions } from "../mail/readerActions";
import { ActionMenu, type PhoneAction } from "./ActionMenu";
import { mailRights } from "../mail/rights";
import { useNyuOnOpen } from "../mail/nyuOnOpen";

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
  const visible = useUi((s) => s.visibleThreadIds);
  const { data, isPending, isError, refetch, isRefetching } = useThread(threadId);
  const { data: accounts = [] } = useAccounts();
  const { data: folders = [] } = useFolders();
  const actions = useMessageActions();
  const codes = useVerificationCodes();
  const reader = useReaderActions(threadId, data, accounts);
  const [menu, setMenu] = useState<{ kind: "all" | "reply"; at: { x: number; y: number } } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [focused, setFocused] = useState(0);
  const messages = data?.messages;
  const loadedThreadId = data?.thread.id;
  useNyuOnOpen(data);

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
  const ids = all.map((m) => m.id);
  const hiddenCount = all.filter((m) => !expanded.has(m.id)).length;
  const code = codeForMessages(all, data.thread.id, codes);
  const { menus, replies, archive, move, remove, everything, toggleFlag, flagged, rights } = reader!;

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
            onClick={toggleFlag}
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

      {/* Only ever up and down: a mail wider than the phone is shrunk to fit (see fitAndZoom) and
          only pans inside itself when zoomed. HTML mails reach past the side padding (MessageView). */}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain overscroll-x-none">
        <div className="flex flex-col gap-2.5 overflow-x-clip px-2.5 pt-3 pb-[calc(6rem+env(safe-area-inset-bottom))]">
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
          <ReaderMenuContext.Provider value={{ menus, ownMenus: false }}>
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
        className="fixed inset-x-0 bottom-0 z-10 flex justify-around gap-2 border-t border-hairline bg-surface/95 px-[max(0.75rem,env(safe-area-inset-left))] pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] backdrop-blur"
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
