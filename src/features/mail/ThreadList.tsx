import { NyuScene } from "@/components/nyu/scenes";
import { Button, EmptyState, Icon, IconButton, ICONS, Menu, Pill, Segmented } from "@uwusuite/design";
import clsx from "clsx";
import type { ReactNode } from "react";
import { Fragment, useEffect, useRef, useState } from "react";
import type { ListFilter, ThreadSummary } from "@/backend/types";
import type { SceneName } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { flattenThreads, useAccounts, useMessageActions, useThreadActions, useVisibleAccounts } from "@/lib/queries";
import { openFolderDialog } from "@/state/folderDialog";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { chipStyle } from "../assist/labels";
import { useAssistLabels } from "../assist/useAssist";
import { codeForThread, useVerificationCodes } from "../codes/codes";
import { VerificationCodeBar } from "../codes/VerificationCodeBar";
import { BackupSearchButton, BackupSearchDialog, backupsHere, useBackupsAvailable } from "../backups/BackupSearch";
import { openDraftThread } from "../compose/openDraft";
import { LabelDot, ThreadLabelMenu } from "../labels/LabelMenus";
import { groupByLabel } from "../labels/logic";
import { useListThreads } from "../labels/useLabels";
import { useSelectionActions } from "./selection";
import { formatDayHeading, groupByDay } from "./dayGroups";
import { useSnoozedRows } from "./snooze";
import { ThreadRow } from "./ThreadRow";
import { useViewInfo } from "./view";

/** In the switch beside the title; the others sit in the menu. */
const SEGMENTS: ListFilter[] = ["all", "unread"];
const MORE_FILTERS: ListFilter[] = ["flagged", "attachments"];

/** The menu draws plain items, so the state is said in words too. */
function Checked({ on, children }: { on: boolean; children: ReactNode }) {
  const { t } = useT();
  return (
    <span className="flex items-center gap-2">
      <Icon icon={ICONS.done} className={clsx("size-4 shrink-0 text-pink", !on && "invisible")} />
      {children}
      {on && <span className="sr-only">, {t("list.chosen")}</span>}
    </span>
  );
}

const EMPTY_SCENES = {
  offline: "offline",
  search: "search",
  inbox: "inbox",
  other: "emptyFolder",
} as const satisfies Record<string, SceneName>;

interface ThreadListProps {
  variant: "simple" | "pro";
  className?: string;
  /** Shows the button for the folder drawer, when the folders don't fit beside the list. */
  showMenu?: boolean;
}

export function ThreadList({ variant, className, showMenu = false }: ThreadListProps) {
  const { t, i18n } = useT();
  const view = useUi((s) => s.view);
  const filter = useUi((s) => s.filter);
  const search = useUi((s) => s.search);
  const selectedThreadId = useUi((s) => s.selectedThreadId);
  const { setFilter, selectThread, setVisibleThreadIds, setFolderDrawerOpen } = useUi.getState();
  const info = useViewInfo(view);
  const snoozedRows = useSnoozedRows(view);
  const { data: accounts = [] } = useAccounts();
  const { accounts: shown } = useVisibleAccounts();
  const { refresh } = useMessageActions();
  const threadActions = useThreadActions();
  const density = useSettings((s) => s.listDensity);
  const grouped = useSettings((s) => s.groupByLabel);
  const updateSettings = useSettings((s) => s.update);
  const { data: labels = [] } = useAssistLabels();
  const labelFilter = useUi((s) => s.labelFilter);
  const toggleLabelFilter = useUi((s) => s.toggleLabelFilter);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; threadIds: string[] } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [backupsOpen, setBackupsOpen] = useState(false);
  const { data: backupsAvailable } = useBackupsAvailable(backupsHere(info.folder));
  const searchBackups = backupsHere(info.folder) && backupsAvailable === true;
  const checked = useUi((s) => s.checkedThreadIds);
  const setChecked = useUi((s) => s.setCheckedThreadIds);
  const selection = useSelectionActions();
  // Where a Shift+click range starts, and where Shift+↑/↓ last got to.
  const cursor = useUi((s) => s.selectionCursor);
  const setAnchor = useUi((s) => s.setSelectionAnchor);

  const codes = useVerificationCodes();
  const codeFor = (thread: ThreadSummary) => codeForThread(codes, thread.id);

  const query = useListThreads(view, filter, search);
  const loaded = flattenThreads(query.data?.pages);
  // In sections per label the list reads (and the keyboard walks) in the sections' order.
  const sections = grouped && labels.length > 0 ? groupByLabel(loaded, labels) : null;
  const threads = sections ? sections.flatMap((section) => section.threads) : loaded;
  const ids = threads.map((thread) => thread.id).join("|");
  useEffect(() => {
    setVisibleThreadIds(ids ? ids.split("|") : []);
  }, [ids, setVisibleThreadIds]);

  const listRef = useRef<HTMLDivElement>(null);
  // Keeps the row the keyboard moved to in sight.
  const focusRow = cursor ?? selectedThreadId;
  useEffect(() => {
    if (!focusRow) return;
    listRef.current?.querySelector(`[data-thread-id="${CSS.escape(focusRow)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [focusRow]);

  const showAccount = shown.length > 1 && view.kind === "unified";
  const checkedThreads = threads.filter((thread) => checked.includes(thread.id));
  // Actions reach only what the list shows: a checked mail a search hid stays untouched.
  const checkedIds = checkedThreads.map((thread) => thread.id);
  const anyUnread = checkedThreads.some((thread) => thread.unreadCount > 0);
  const allFlagged = checkedThreads.length > 0 && checkedThreads.every((thread) => thread.flagged);
  const runOnChecked = (action: (threadIds: string[]) => Promise<unknown>) => {
    const ids = checkedIds;
    setChecked([]);
    void action(ids);
  };
  const chipLabels = labels.filter((label) => view.kind !== "label" || label.keyword !== view.keyword);
  const empty =
    search || labelFilter.length > 0
      ? "search"
      : shown.length > 0 && shown.every((account) => account.status.state === "offline")
        ? "offline"
        : info.isInbox && filter === "all"
          ? "inbox"
          : "other";

  const openRowMenu = (thread: ThreadSummary, event: React.MouseEvent) => {
    if (labels.length === 0 || !info.rights.flag) return;
    event.preventDefault();
    setMenu({
      at: { x: event.clientX, y: event.clientY },
      threadIds: checked.includes(thread.id) ? checkedIds : [thread.id],
    });
  };

  const renderRow = (thread: ThreadSummary) => (
    <ThreadRow
      key={thread.id}
      thread={thread}
      variant={variant}
      density={density}
      selected={thread.id === selectedThreadId}
      accounts={accounts}
      showAccount={showAccount}
      actions={threadActions}
      checked={checked.includes(thread.id)}
      dragIds={checked.includes(thread.id) ? checkedIds : [thread.id]}
      inTrash={info.isTrash}
      inJunk={info.isJunk}
      snoozedUntil={snoozedRows?.get(thread.id)}
      rights={info.rights}
      code={codeFor(thread)}
      onContextMenu={(event) => openRowMenu(thread, event)}
      onSelect={(event) => {
        const anchor = useUi.getState().selectionAnchor ?? selectedThreadId;
        if (event.ctrlKey || event.metaKey) {
          setChecked(checked.includes(thread.id) ? checked.filter((id) => id !== thread.id) : [...checked, thread.id]);
          setAnchor(thread.id);
        } else if (event.shiftKey && anchor) {
          const order = threads.map((item) => item.id);
          const start = order.indexOf(anchor);
          const end = order.indexOf(thread.id);
          if (start >= 0) {
            const range = order.slice(Math.min(start, end), Math.max(start, end) + 1);
            setChecked([...new Set([...checked, ...range])]);
            // Shift+↑/↓ carry on from here.
            setAnchor(anchor, thread.id);
          }
        } else if (info.isDrafts) {
          setAnchor(thread.id);
          void openDraftThread(thread.id);
        } else {
          selectThread(thread.id);
        }
      }}
    />
  );

  return (
    <section className={clsx("flex h-full min-w-0 flex-col bg-surface", className)} aria-label={info.title}>
      <header className={clsx("flex flex-col gap-3 pt-4", variant === "pro" ? "px-5 pb-3" : "px-4 pb-2")}>
        <div className="flex items-center gap-2">
          {showMenu && (
            <IconButton
              icon={ICONS.menu}
              label={t("nav.menu")}
              onClick={() => setFolderDrawerOpen(true)}
              className="-ml-1"
            />
          )}
          <div className="min-w-24 flex-1">
            <h1 className="truncate text-title leading-tight font-extrabold tracking-[-0.01em]">{info.title}</h1>
            {info.subtitle && <p className="truncate text-caption text-muted">{info.subtitle}</p>}
          </div>
          {(info.isTrash || info.isJunk) && info.folder && threads.length > 0 && (
            <IconButton
              icon={ICONS.delete}
              label={t(`folders.empty.${info.isJunk ? "junk" : "trash"}`)}
              onClick={() => openFolderDialog({ kind: "empty", folder: info.folder! })}
            />
          )}
          <Segmented
            label={t("list.filterMenu")}
            value={filter}
            onChange={setFilter}
            options={SEGMENTS.map((item) => ({ value: item, label: t(`filter.${item}`) }))}
          />
          <Menu
            align="end"
            items={[
              { heading: t("list.filterGroup") },
              ...MORE_FILTERS.map((item) => ({
                label: <Checked on={filter === item}>{t(`filter.${item}`)}</Checked>,
                onSelect: () => setFilter(filter === item ? "all" : item),
              })),
              { heading: t("list.viewGroup") },
              ...(labels.length > 0
                ? [
                    {
                      label: <Checked on={grouped}>{t("labels.group.on")}</Checked>,
                      onSelect: () => updateSettings({ groupByLabel: !grouped }),
                    },
                  ]
                : []),
              // The empty trash offers it as a button; with mail in it, the header has no room for one.
              ...(searchBackups && threads.length > 0
                ? [
                    {
                      label: (
                        <span className="flex items-center gap-2">
                          <span className="size-4 shrink-0" aria-hidden />
                          {t("backups.open")}
                        </span>
                      ),
                      onSelect: () => setBackupsOpen(true),
                    },
                  ]
                : []),
              {
                label: (
                  <span className="flex items-center gap-2">
                    <span className="size-4 shrink-0" aria-hidden />
                    {t("list.refresh")}
                  </span>
                ),
                onSelect: async () => {
                  setRefreshing(true);
                  await refresh();
                  setRefreshing(false);
                },
              },
            ]}
            trigger={({ open: _open, toggle, ...aria }) => (
              <IconButton
                {...aria}
                icon={ICONS.rules}
                label={t("list.filterMenu")}
                active={MORE_FILTERS.includes(filter)}
                className={clsx(refreshing && "animate-pulse")}
                onClick={toggle}
              />
            )}
          />
        </div>

        {checkedIds.length > 0 ? (
          <div
            className="flex h-9 items-center gap-0.5 rounded-full bg-pink-tint pr-1 pl-1 text-pink-ink"
            role="toolbar"
            aria-label={t("list.selected", { count: checkedIds.length })}
          >
            <IconButton icon={ICONS.close} size="sm" label={t("list.clearSelection")} onClick={() => setChecked([])} />
            {/* Just the number: the actions need the room. The toolbar's label says it in words. */}
            <span className="min-w-0 flex-1 truncate px-1 text-meta font-bold tabular-nums" aria-hidden>
              {checkedIds.length}
            </span>
            {info.rights.archive && (
              <IconButton
                icon={ICONS.archive}
                size="sm"
                label={t("reader.archive")}
                onClick={() => runOnChecked(selection.archive)}
              />
            )}
            {info.rights.remove && (
              <IconButton
                icon={ICONS.delete}
                size="sm"
                label={info.isTrash ? t("reader.deleteForever") : t("reader.trash")}
                onClick={() => runOnChecked(selection.trash)}
              />
            )}
            {info.rights.markSeen && (
              <IconButton
                icon={ICONS.unread}
                size="sm"
                label={anyUnread ? t("list.markRead") : t("reader.markUnread")}
                onClick={() => runOnChecked((ids) => selection.read(ids, anyUnread))}
              />
            )}
            {info.rights.flag && (
              <IconButton
                icon={ICONS.favorite}
                size="sm"
                label={t("reader.flag")}
                onClick={() => runOnChecked((ids) => selection.flag(ids, !allFlagged))}
              />
            )}
            {info.rights.remove && (
              <IconButton
                icon={ICONS.move}
                size="sm"
                label={t("reader.move")}
                onClick={() => runOnChecked(selection.move)}
              />
            )}
            {!info.rights.shared && info.rights.remove && (
              <IconButton
                icon={ICONS.reminder}
                size="sm"
                label={t("snooze.action")}
                onClick={() => runOnChecked(selection.snooze)}
              />
            )}
            {info.isSnoozed && (
              <IconButton
                icon={ICONS.inbox}
                size="sm"
                label={t("snooze.unsnooze")}
                onClick={() => runOnChecked(selection.unsnooze)}
              />
            )}
            {info.rights.flag && labels.length > 0 && (
              <IconButton
                icon={ICONS.label}
                size="sm"
                label={t("labels.quick.button")}
                onClick={() => useUi.getState().openLabelPicker(checkedIds)}
              />
            )}
            {info.rights.spam && (
              <IconButton
                icon={info.isJunk ? ICONS.notSpam : ICONS.spam}
                size="sm"
                label={info.isJunk ? t("reader.notSpam") : t("reader.spam")}
                onClick={() => runOnChecked((ids) => selection.spam(ids, !info.isJunk))}
              />
            )}
          </div>
        ) : (
          (MORE_FILTERS.includes(filter) || chipLabels.length > 0) && (
            <div
              className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
              role="toolbar"
              aria-label={t("list.filterMenu")}
            >
              {MORE_FILTERS.includes(filter) && (
                <Pill active onClick={() => setFilter("all")} title={t("list.clearFilter")}>
                  {t(`filter.${filter}`)}
                  <Icon icon={ICONS.close} size="xs" />
                </Pill>
              )}
              {chipLabels.map((label) => {
                const active = labelFilter.includes(label.keyword);
                return (
                  <Pill
                    key={label.id}
                    active={active}
                    title={t("labels.filter.title", { name: label.name })}
                    onClick={() => toggleLabelFilter(label.keyword)}
                    style={active ? chipStyle(label.color) : undefined}
                    className={clsx(active && label.color && "border")}
                  >
                    <LabelDot color={label.color} />
                    {label.name}
                  </Pill>
                );
              })}
            </div>
          )
        )}
      </header>
      <VerificationCodeBar codes={codes} />

      <div
        ref={listRef}
        data-thread-list
        className={clsx(
          "flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-4",
          density === "compact" ? "gap-px" : "gap-1",
          variant === "pro" && "border-t border-hairline pt-2",
        )}
      >
        {query.isPending ? (
          <p className="px-6 py-10 text-center text-meta text-muted">{t("list.loading")}</p>
        ) : threads.length === 0 ? (
          <EmptyState
            art={<NyuScene name={EMPTY_SCENES[empty]} />}
            compact={variant === "pro"}
            title={t(`list.empty.${empty}.title`)}
            body={t(`list.empty.${empty}.body`)}
            action={backupsHere(info.folder) && !search ? <BackupSearchButton /> : undefined}
            className="h-full"
          />
        ) : (
          <>
            {sections === null &&
              groupByDay(threads).map((group) => (
                <Fragment key={group.key}>
                  <h2 className="sticky top-0 z-10 bg-surface/95 px-3 pt-3 pb-1.5 text-caption font-bold tracking-wide text-muted uppercase backdrop-blur-sm">
                    {group.day === "date" ? formatDayHeading(group.date, i18n.language) : t(`common.${group.day}`)}
                  </h2>
                  {group.threads.map((thread) => renderRow(thread))}
                </Fragment>
              ))}
            {(sections ?? []).map((section) => (
              <Fragment key={section.label === undefined ? "all" : (section.label?.id ?? "none")}>
                {section.label !== undefined && (
                  <h2 className="sticky top-0 z-10 flex items-center gap-2 bg-surface/95 px-3 pt-3 pb-1.5 text-caption font-bold tracking-wide text-muted uppercase backdrop-blur-sm">
                    {section.label ? <LabelDot color={section.label.color} /> : <Icon icon={ICONS.label} size="xs" />}
                    <span className="min-w-0 truncate normal-case">
                      {section.label ? section.label.name : t("labels.group.none")}
                    </span>
                    <span className="font-semibold tabular-nums">{section.threads.length}</span>
                  </h2>
                )}
                {section.threads.map((thread) => renderRow(thread))}
              </Fragment>
            ))}
            {query.hasNextPage && (
              <div className="flex justify-center p-4">
                <Button size="sm" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                  {t("list.loadMore")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      <ThreadLabelMenu
        at={menu?.at ?? null}
        threadIds={menu?.threadIds ?? []}
        threads={threads}
        onClose={() => setMenu(null)}
      />
      {searchBackups && <BackupSearchDialog open={backupsOpen} onClose={() => setBackupsOpen(false)} />}
    </section>
  );
}
