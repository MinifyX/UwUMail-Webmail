import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { backend, BackendError } from "@/backend/backend";
import type { NewsCollectionInput, NewsFilter, NewsItem, NewsSourceInput, NewsSourcePatch } from "@/backend/types";
import { translate } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { useNewsUi } from "./state";

/** What the server allows; null while the admin has News off. Asked anew when the session changes. */
export function useNewsSupport() {
  return useQuery({ queryKey: queryKeys.newsSupport, queryFn: () => backend().newsSupport(), staleTime: Infinity });
}

/** Whether News is there at all; while false, nothing about it shows or is asked for. */
export function useNewsAvailable() {
  const { data } = useNewsSupport();
  return { data: data === undefined ? undefined : data !== null };
}

export function useNewsSources() {
  const { data: available = false } = useNewsAvailable();
  return useQuery({ queryKey: queryKeys.newsSources, queryFn: () => backend().newsSources(), enabled: available });
}

export function useNewsCollections() {
  const { data: available = false } = useNewsAvailable();
  return useQuery({
    queryKey: queryKeys.newsCollections,
    queryFn: () => backend().newsCollections(),
    enabled: available,
  });
}

export function useNewsItems(filter: NewsFilter) {
  const { data: available = false } = useNewsAvailable();
  return useInfiniteQuery({
    queryKey: [...queryKeys.news, "items", filter],
    queryFn: ({ pageParam }) => backend().newsItems(filter, pageParam),
    initialPageParam: 0,
    getNextPageParam: (page, pages) => {
      const loaded = pages.reduce((sum, p) => sum + p.items.length, 0);
      return page.items.length > 0 && (page.total === null || loaded < page.total) ? loaded : undefined;
    },
    enabled: available,
  });
}

/** How many are unread, for the sidebar. */
export function useUnreadNewsCount() {
  const { data: available = false } = useNewsAvailable();
  const { data } = useQuery({
    queryKey: [...queryKeys.news, "items", { isUnread: true }, "count"],
    queryFn: () => backend().newsItems({ isUnread: true }, 0),
    enabled: available,
  });
  return data?.total ?? null;
}

export function useNewsContent(id: string | null) {
  return useQuery({
    queryKey: [...queryKeys.news, "content", id],
    queryFn: () => backend().newsContent(id!),
    enabled: id !== null,
    // The content of an item doesn't change with its marks.
    staleTime: Infinity,
  });
}

/** What went wrong, in the reader's language. */
export function newsErrorText(error: unknown): string {
  const code = error instanceof BackendError ? error.code : "internal";
  if (code === "invalid_input" && error instanceof BackendError && error.message === "alreadyExists")
    return translate("news.error.exists");
  if (code === "not_found") return translate("news.error.notFound");
  if (code === "forbidden") return translate("news.error.quota");
  if (code === "connection_failed") return translate("news.error.connection");
  return translate("news.error.generic");
}

/** Marks, sources and collections, with the toasts and the refresh after each. */
export function useNewsActions() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: queryKeys.news });
  const run = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await work();
    } catch (error) {
      toast(newsErrorText(error), "error");
      return undefined;
    } finally {
      await refresh();
    }
  };
  const set = (ids: string[], patch: { isRead?: boolean; isStarred?: boolean }) =>
    run(() => backend().setNewsItems(ids, patch));
  return {
    setRead: (item: NewsItem, isRead: boolean) => set([item.id], { isRead }),
    toggleStar: (item: NewsItem) => set([item.id], { isStarred: !item.isStarred }),
    /** Everything unread in the scope read, with undo. */
    markAllRead: async (scope: { sourceId?: string; collectionId?: string }) => {
      const ids = await run(() => backend().markAllNewsRead(scope));
      if (!ids?.length) return;
      toast(translate("news.toast.allRead", { count: ids.length }), "success", undefined, {
        action: { label: translate("news.undo"), run: () => void set(ids, { isRead: false }) },
      });
    },
    add: (input: NewsSourceInput) => run(() => backend().addNewsSource(input)),
    updateSource: (id: string, patch: NewsSourcePatch) => run(() => backend().updateNewsSource(id, patch)),
    removeSource: async (id: string) => {
      if (
        (await run(() =>
          backend()
            .removeNewsSource(id)
            .then(() => true),
        )) !== true
      )
        return;
      const ui = useNewsUi.getState();
      if (ui.view.kind === "source" && ui.view.id === id) ui.setView({ kind: "all" });
      toast(translate("news.toast.removed"), "success");
    },
    saveCollection: (id: string | null, input: NewsCollectionInput) =>
      run(() => backend().saveNewsCollection(id, input)),
    removeCollection: async (id: string) => {
      if (
        (await run(() =>
          backend()
            .removeNewsCollection(id)
            .then(() => true),
        )) !== true
      )
        return;
      const ui = useNewsUi.getState();
      if (ui.view.kind === "collection" && ui.view.id === id) ui.setView({ kind: "all" });
    },
  };
}
