import { Button, EmptyState, Icon, IconButton, ICONS } from "@uwusuite/design";
import clsx from "clsx";
import { useMemo, type ReactNode } from "react";
import type { NewsItem } from "@/backend/types";
import { NyuScene } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { formatListDate } from "@/lib/format";
import { itemDate, sourceName } from "@/lib/news";
import { filterOf, useNewsUi } from "./state";
import { useNewsActions, useNewsCollections, useNewsItems, useNewsSources } from "./useNews";

export const NEWS_SEARCH_ID = "news-search";

/** The items of the view, loaded page by page, as the list shows them. */
export function useVisibleNews() {
  const view = useNewsUi((s) => s.view);
  const search = useNewsUi((s) => s.search);
  const filter = useMemo(() => filterOf(view, search), [view, search]);
  const query = useNewsItems(filter);
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  return { items, query };
}

/** The view's name: a fixed one, a collection's or a source's. */
export function useViewTitle(): string {
  const { t } = useT();
  const view = useNewsUi((s) => s.view);
  const { data: sources = [] } = useNewsSources();
  const { data: collections = [] } = useNewsCollections();
  if (view.kind === "source") {
    const source = sources.find((s) => s.id === view.id);
    return source ? sourceName(source) : t("news.view.all");
  }
  if (view.kind === "collection") return collections.find((c) => c.id === view.id)?.name ?? t("news.view.all");
  return t(`news.view.${view.kind}`);
}

export function NewsList({ header, className }: { header?: ReactNode; className?: string }) {
  const { t } = useT();
  const { items, query } = useVisibleNews();
  const view = useNewsUi((s) => s.view);
  const search = useNewsUi((s) => s.search);
  const setSearch = useNewsUi((s) => s.setSearch);
  const { data: sources = [] } = useNewsSources();
  const actions = useNewsActions();
  const names = useMemo(() => new Map(sources.map((s) => [s.id, sourceName(s)])), [sources]);
  const scope =
    view.kind === "source" ? { sourceId: view.id } : view.kind === "collection" ? { collectionId: view.id } : {};
  const someUnread = items.some((item) => !item.isRead);

  return (
    <section className={clsx("flex min-h-0 flex-col bg-surface", className)} aria-label={t("news.title")}>
      <div className="flex flex-col gap-3 px-4 pt-3 pb-3">
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">{header}</div>
          {view.kind !== "starred" && (
            <IconButton
              icon={ICONS.done}
              label={t("news.markAllRead")}
              disabled={!someUnread}
              onClick={() => void actions.markAllRead(scope)}
            />
          )}
        </div>
        <div className="relative">
          <Icon
            icon={ICONS.search}
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
          />
          <input
            id={NEWS_SEARCH_ID}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setSearch("");
                event.currentTarget.blur();
              }
            }}
            placeholder={t("news.search")}
            aria-label={t("news.search")}
            className="h-10 w-full rounded-full border border-transparent bg-canvas pr-10 pl-10 text-body placeholder:text-muted focus:border-accent focus:bg-surface focus:shadow-focus focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {search && (
            <IconButton
              icon={ICONS.close}
              size="sm"
              label={t("list.clearSearch")}
              onClick={() => setSearch("")}
              className="absolute top-1/2 right-1 -translate-y-1/2"
            />
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {query.isError && items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 p-8 text-center">
            <p className="text-body text-muted">{t("news.loadFailed")}</p>
            <Button size="sm" onClick={() => void query.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : query.isPending ? (
          <p className="p-6 text-center text-meta text-muted" aria-live="polite">
            {t("news.loading")}
          </p>
        ) : items.length === 0 ? (
          <Empty searching={!!search.trim()} />
        ) : (
          <>
            <ul className="flex flex-col gap-0.5" aria-label={t("news.items")}>
              {items.map((item) => (
                <Row key={item.id} item={item} source={names.get(item.sourceId) ?? ""} />
              ))}
            </ul>
            {query.hasNextPage && (
              <div className="flex justify-center p-3">
                <Button size="sm" busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                  {t("news.more")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Empty({ searching }: { searching: boolean }) {
  const { t } = useT();
  const view = useNewsUi((s) => s.view);
  const { data: sources = [] } = useNewsSources();
  if (searching) return <EmptyState compact art={<NyuScene name="search" />} title={t("news.noMatches")} />;
  if (sources.length === 0)
    return (
      <EmptyState
        compact
        art={<NyuScene name="welcome" />}
        title={t("news.empty.title")}
        body={t("news.empty.body")}
        action={
          <Button variant="primary" size="sm" icon={ICONS.add} onClick={() => useNewsUi.setState({ adding: true })}>
            {t("news.add")}
          </Button>
        }
      />
    );
  if (view.kind === "unread") return <EmptyState compact art={<NyuScene name="done" />} title={t("news.allRead")} />;
  if (view.kind === "starred")
    return <EmptyState compact art={<NyuScene name="emptyFolder" />} title={t("news.noStarred")} />;
  return <EmptyState compact art={<NyuScene name="emptyFolder" />} title={t("news.noItems")} />;
}

function Row({ item, source }: { item: NewsItem; source: string }) {
  const { t, i18n } = useT();
  const selected = useNewsUi((s) => s.selectedId === item.id);
  const date = formatListDate(itemDate(item), i18n.language, t("common.yesterday"));
  return (
    <li>
      <button
        type="button"
        data-news-item={item.id}
        onClick={() => useNewsUi.getState().select(item.id, item)}
        aria-current={selected ? "true" : undefined}
        className={clsx(
          "flex w-full gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors",
          selected ? "bg-accent-tint" : "hover:bg-accent-tint/50",
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-1.5 text-meta text-muted">
            {!item.isRead && <span className="size-2 shrink-0 rounded-full bg-accent" aria-label={t("list.unread")} />}
            <span className="min-w-0 flex-1 truncate">{source}</span>
            {item.isStarred && (
              <Icon
                icon={ICONS.favorite}
                size="xs"
                className="shrink-0 text-accent-ink"
                aria-label={t("news.starred")}
              />
            )}
            <time dateTime={itemDate(item)} className="shrink-0 tabular-nums">
              {date}
            </time>
          </span>
          <span className={clsx("line-clamp-2 text-body", item.isRead ? "text-muted" : "font-semibold")}>
            {item.title || t("news.untitled")}
          </span>
          {item.summary && <span className="line-clamp-2 text-meta text-muted">{item.summary}</span>}
        </span>
        {item.imageUrl && (
          <img
            src={item.imageUrl}
            alt=""
            loading="lazy"
            className="size-16 shrink-0 self-center rounded-xl bg-canvas object-cover"
          />
        )}
      </button>
    </li>
  );
}
