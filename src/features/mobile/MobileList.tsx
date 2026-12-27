import { LoadFailed } from "@/components/LoadFailed";
import { NyuScene } from "@/components/nyu/scenes";
import { EmptyState, Icon, IconButton, ICONS, Pill } from "@uwusuite/design";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import type { ListFilter, ThreadSummary } from "@/backend/types";
import { ActionMenu, type PhoneAction } from "./ActionMenu";
import type { SceneName } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { codeForThread, useVerificationCodes } from "../codes/codes";
import { VerificationCodeBar } from "../codes/VerificationCodeBar";
import { BackupSearchButton, backupsHere } from "../backups/BackupSearch";
import { SEARCH_INPUT_ID } from "../shell/search";
import { useBackLayer } from "@/lib/backStack";
import {
  flattenThreads,
  useAccounts,
  useMessageActions,
  useThreadActions as useCardActions,
  useVisibleAccounts,
} from "@/lib/queries";
import { openFolderDialog } from "@/state/folderDialog";
import { useSettings } from "@/state/settings";
import { useUi } from "@/state/ui";
import { ThreadRow } from "../mail/ThreadRow";
import { useViewInfo } from "../mail/view";
import { SearchHelp } from "../mail/SearchHelp";
import { useSnoozedRows } from "../mail/snooze";
import { withSearchTerm } from "@/lib/searchQuery";
import { openDraftThread } from "../compose/openDraft";
import { useSelectionActions } from "../mail/selection";
import { useListThreads } from "../labels/useLabels";
import { PullToRefresh } from "./PullToRefresh";
import { SwipeRow } from "./SwipeRow";
import { useThreadActions } from "./threadActions";
import type { MailRights } from "../mail/rights";
import type { SwipeAction } from "@/state/settings";

const FILTERS: ListFilter[] = ["all", "unread", "flagged", "attachments"];

const EMPTY_SCENES = {
  offline: "offline",
  search: "search",
  inbox: "inbox",
  other: "emptyFolder",
} as const satisfies Record<string, SceneName>;

/** The phone's first screen: one column of mail with search, filters, swipes and Nyu's pull to refresh. */
export function MobileList() {
  const { t } = useT();
  const view = useUi((s) => s.view);
  const filter = useUi((s) => s.filter);
  const search = useUi((s) => s.search);
  const { setFilter, setSearch, selectThread, setVisibleThreadIds, openCompose } = useUi.getState();
  const density = useSettings((s) => s.listDensity);
  const swipeRight = useSettings((s) => s.swipeRight);
  const swipeLeft = useSettings((s) => s.swipeLeft);
  const info = useViewInfo(view);
  const snoozedRows = useSnoozedRows(view);
  const { data: accounts = [] } = useAccounts();
  const { accounts: shown, accountIds } = useVisibleAccounts();
  const { refresh } = useMessageActions();
  const threadActions = useThreadActions();
  const selectionActions = useSelectionActions();
  // The card's own quick actions only show on hover, so they stay out of the way on touch.
  const cardActions = useCardActions();
  const [draftSearch, setDraftSearch] = useState(search);
  // A selection belongs to one folder, filter, search and workspace; switching ends it.
  const [selection, setSelection] = useState<{ key: string; ids: Set<string> }>({ key: "", ids: new Set() });
  const [searchOpen, setSearchOpen] = useState(search !== "");
  const scroller = useRef<HTMLDivElement>(null);
  const codes = useVerificationCodes();

  useEffect(() => {
    const timer = setTimeout(() => setSearch(draftSearch), 180);
    return () => clearTimeout(timer);
  }, [draftSearch, setSearch]);

  const query = useListThreads(view, filter, search);
  // Mail on its way to the trash stays out even when the list loads anew before the server answered.
  const leaving = useUi((s) => s.leavingThreadIds);
  const threads = flattenThreads(query.data?.pages).filter((thread) => !leaving.includes(thread.id));
  const ids = threads.map((thread) => thread.id).join("|");
  useEffect(() => {
    setVisibleThreadIds(ids ? ids.split("|") : []);
  }, [ids, setVisibleThreadIds]);

  const selectionKey = JSON.stringify([view, filter, search, accountIds]);
  const selected = selection.key === selectionKey ? selection.ids : new Set<string>();
  const setSelected = (ids: Set<string>) => setSelection({ key: selectionKey, ids });

  const selecting = selected.size > 0;
  useBackLayer(selecting, () => setSelected(new Set()));

  const codeFor = (thread: { id: string }) => codeForThread(codes, thread.id);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const showAccount = shown.length > 1 && view.kind === "unified";
  const empty = search
    ? "search"
    : shown.length > 0 && shown.every((account) => account.status.state === "offline")
      ? "offline"
      : info.isInbox && filter === "all"
        ? "inbox"
        : "other";

  const chosen = threads.filter((thread) => selected.has(thread.id));
  const runOnSelection = (action: "read" | "archive" | "trash" | "flag") => {
    void threadActions.run(action, chosen).then((done) => done && setSelected(new Set()));
  };
  // A long press opens every action a swipe or the selection bar has, and "Select" to start one.
  const [pressed, setPressed] = useState<ThreadSummary | null>(null);
  const rowActions = (thread: ThreadSummary): PhoneAction[][] => {
    const run = (action: Exclude<SwipeAction, "none">) => () => void threadActions.run(action, [thread], info.isJunk);
    const can = (action: SwipeAction) => swipeAllowed(action, info.rights);
    const unread = thread.unreadCount > 0;
    return [
      [
        ...(can("read")
          ? [
              {
                id: "read",
                icon: unread ? ICONS.notSpam : ICONS.unread,
                label: unread ? t("mobile.swipe.read") : t("reader.markUnread"),
                onSelect: run("read"),
              },
            ]
          : []),
        ...(can("flag")
          ? [
              {
                id: "flag",
                icon: ICONS.favorite,
                label: thread.flagged ? t("reader.unflag") : t("reader.flag"),
                onSelect: run("flag"),
              },
            ]
          : []),
        { id: "select", icon: ICONS.done, label: t("mobile.list.select"), onSelect: () => toggle(thread.id) },
      ],
      [
        ...(can("archive")
          ? [{ id: "archive", icon: ICONS.archive, label: t("reader.archive"), onSelect: run("archive") }]
          : []),
        ...(info.rights.remove
          ? [
              {
                id: "move",
                icon: ICONS.move,
                label: t("reader.move"),
                onSelect: () => void selectionActions.move([thread.id]),
              },
            ]
          : []),
        ...(can("spam")
          ? [
              {
                id: "spam",
                icon: info.isJunk ? ICONS.notSpam : ICONS.spam,
                label: info.isJunk ? t("reader.notSpam") : t("reader.spam"),
                onSelect: run("spam"),
              },
            ]
          : []),
        ...(can("snooze")
          ? [{ id: "snooze", icon: ICONS.reminder, label: t("snooze.action"), onSelect: run("snooze") }]
          : []),
      ],
      can("trash")
        ? [
            {
              id: "trash",
              icon: ICONS.delete,
              label: info.isTrash ? t("reader.deleteForever") : t("reader.trash"),
              danger: true,
              onSelect: run("trash"),
            },
          ]
        : [],
    ];
  };
  const moveSelection = () => {
    void selectionActions.move(
      chosen.map((thread) => thread.id),
      () => setSelected(new Set()),
    );
  };

  return (
    <section className="flex h-full min-w-0 flex-col bg-surface" aria-label={info.title}>
      <header className="flex flex-col gap-2.5 px-3 pt-2 pb-2">
        {selecting ? (
          <div className="flex h-12 items-center gap-1 rounded-2xl bg-accent-tint px-1 text-accent-ink">
            <IconButton icon={ICONS.close} label={t("mobile.selection.clear")} onClick={() => setSelected(new Set())} />
            <p className="min-w-0 flex-1 truncate text-reading font-bold">
              {t("mobile.selected", { count: selected.size })}
            </p>
            {info.rights.markSeen && (
              <IconButton icon={ICONS.notSpam} label={t("mobile.swipe.read")} onClick={() => runOnSelection("read")} />
            )}
            {info.rights.flag && (
              <IconButton icon={ICONS.favorite} label={t("reader.flag")} onClick={() => runOnSelection("flag")} />
            )}
            {info.rights.archive && (
              <IconButton icon={ICONS.archive} label={t("reader.archive")} onClick={() => runOnSelection("archive")} />
            )}
            {info.rights.remove && (
              <IconButton
                icon={ICONS.delete}
                label={info.isTrash ? t("reader.deleteForever") : t("reader.trash")}
                onClick={() => runOnSelection("trash")}
              />
            )}
            {info.rights.remove && <IconButton icon={ICONS.move} label={t("reader.move")} onClick={moveSelection} />}
          </div>
        ) : (
          <div className="flex items-end gap-1 pt-2">
            <div className="min-w-0 flex-1 px-1">
              <h1 className="truncate text-large leading-tight font-extrabold tracking-[-0.02em]">{info.title}</h1>
              {info.subtitle && <p className="truncate text-meta text-muted">{info.subtitle}</p>}
            </div>
            {(info.isTrash || info.isJunk) && info.folder && threads.length > 0 && (
              <IconButton
                icon={ICONS.delete}
                label={t(`folders.empty.${info.isJunk ? "junk" : "trash"}`)}
                onClick={() => openFolderDialog({ kind: "empty", folder: info.folder! })}
              />
            )}
            {backupsHere(info.folder) && <BackupSearchButton icon />}
            <IconButton
              icon={ICONS.refresh}
              label={t("list.refresh")}
              className={clsx(query.isFetching && "[&>svg]:animate-spin")}
              onClick={() => void refresh()}
            />
            <IconButton
              icon={ICONS.search}
              label={t("list.search")}
              active={searchOpen}
              onClick={() => {
                if (searchOpen) {
                  setDraftSearch("");
                  setSearchOpen(false);
                } else setSearchOpen(true);
              }}
            />
            {accounts.length > 0 && (
              <IconButton icon={ICONS.compose} label={t("nav.compose")} onClick={() => openCompose({ mode: "new" })} />
            )}
          </div>
        )}

        {searchOpen && (
          <div className="relative">
            <Icon
              icon={ICONS.search}
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
            />
            <input
              id={SEARCH_INPUT_ID}
              type="search"
              value={draftSearch}
              autoFocus={search === ""}
              onChange={(event) => setDraftSearch(event.target.value)}
              placeholder={t("nav.searchAll")}
              aria-label={t("nav.searchAll")}
              enterKeyHint="search"
              className="h-11 w-full rounded-full border border-transparent bg-canvas pr-[5.5rem] pl-10 text-reading placeholder:text-muted focus:border-accent focus:bg-surface focus:shadow-focus focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            <div className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center">
              <SearchHelp onInsert={(term) => setDraftSearch(withSearchTerm(draftSearch, term))} />
              {draftSearch && (
                <IconButton icon={ICONS.close} label={t("list.clearSearch")} onClick={() => setDraftSearch("")} />
              )}
            </div>
          </div>
        )}

        <div className="uwu-scroller -mx-3 gap-2 px-3 pb-0.5" role="toolbar">
          {FILTERS.map((item) => (
            <Pill key={item} active={filter === item} onClick={() => setFilter(item)}>
              {t(`filter.${item}`)}
            </Pill>
          ))}
        </div>
      </header>
      <VerificationCodeBar codes={codes} />

      <PullToRefresh scrollRef={scroller} onRefresh={refresh}>
        <div
          ref={scroller}
          onScroll={(event) => {
            const top = event.currentTarget.scrollTop;
            if (
              query.hasNextPage &&
              !query.isFetchingNextPage &&
              top + event.currentTarget.clientHeight > event.currentTarget.scrollHeight - 600
            ) {
              void query.fetchNextPage();
            }
          }}
          className="h-full overflow-y-auto overscroll-contain pb-4"
        >
          {query.isPending ? (
            <p className="px-6 py-10 text-center text-meta text-muted">{t("list.loading")}</p>
          ) : query.isError && !query.data ? (
            <LoadFailed text={t("list.loadFailed")} retry={query.refetch} className="min-h-full justify-center" />
          ) : threads.length === 0 ? (
            <EmptyState
              art={<NyuScene name={EMPTY_SCENES[empty]} />}
              title={t(`list.empty.${empty}.title`)}
              body={t(`list.empty.${empty}.body`)}
              className="min-h-full"
            />
          ) : (
            <ul data-long-list className={clsx("flex flex-col px-2", density === "compact" ? "gap-px" : "gap-1")}>
              {threads.map((thread) => {
                const isSelected = selected.has(thread.id);
                return (
                  <li key={thread.id}>
                    <SwipeRow
                      right={swipeAllowed(swipeRight, info.rights) ? swipeRight : "none"}
                      left={swipeAllowed(swipeLeft, info.rights) ? swipeLeft : "none"}
                      unread={thread.unreadCount > 0}
                      selecting={selecting}
                      inJunk={info.isJunk}
                      onSwipe={(action) => void threadActions.run(action, [thread], info.isJunk)}
                      onLongPress={() => (selecting ? toggle(thread.id) : setPressed(thread))}
                    >
                      <div className="relative">
                        <ThreadRow
                          thread={thread}
                          variant="simple"
                          density={density}
                          selected={isSelected}
                          accounts={accounts}
                          showAccount={showAccount}
                          actions={cardActions}
                          inTrash={info.isTrash}
                          inJunk={info.isJunk}
                          snoozedUntil={snoozedRows?.get(thread.id)}
                          rights={info.rights}
                          code={codeFor(thread)}
                          onSelect={() =>
                            selecting
                              ? toggle(thread.id)
                              : info.isDrafts
                                ? void openDraftThread(thread.id)
                                : selectThread(thread.id)
                          }
                        />
                        {isSelected && (
                          // Covers the sender picture, wherever the card's density puts it.
                          <span
                            aria-hidden
                            className={clsx(
                              "pointer-events-none absolute grid animate-pop place-items-center rounded-full bg-accent-solid text-on-accent",
                              density === "compact" ? "top-2 left-6 size-7" : "top-3 left-[26px] size-10",
                            )}
                          >
                            <Icon icon={ICONS.done} className={density === "compact" ? "size-4" : "size-5"} />
                          </span>
                        )}
                      </div>
                    </SwipeRow>
                  </li>
                );
              })}
              {query.isFetchingNextPage && (
                <li className="py-4 text-center text-meta text-muted">{t("list.loading")}</li>
              )}
            </ul>
          )}
        </div>
      </PullToRefresh>
      <ActionMenu
        open={pressed !== null}
        onClose={() => setPressed(null)}
        groups={pressed ? rowActions(pressed) : []}
        label={pressed ? t("mobile.list.actionsFor", { subject: pressed.subject || t("reader.noSubject") }) : ""}
      />
    </section>
  );
}

/** A swipe only does what the folder allows; in a folder shared to read, swipes do nothing. */
function swipeAllowed(action: SwipeAction, rights: MailRights): boolean {
  switch (action) {
    case "read":
      return rights.markSeen;
    case "flag":
      return rights.flag;
    case "archive":
      return rights.archive;
    case "spam":
      return rights.spam;
    case "trash":
      return rights.remove;
    case "snooze":
      // Snoozed mail waits in the account's own Snoozed folder.
      return !rights.shared && rights.remove;
    case "none":
      return true;
  }
}
