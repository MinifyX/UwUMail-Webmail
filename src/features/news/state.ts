import { create } from "zustand";
import type { NewsFilter, NewsItem } from "@/backend/types";
import { useUi } from "@/state/ui";

/** What the list shows: a fixed view, a collection or one source. */
export type NewsView =
  | { kind: "all" }
  | { kind: "unread" }
  | { kind: "starred" }
  | { kind: "collection"; id: string }
  | { kind: "source"; id: string };

interface NewsUiState {
  view: NewsView;
  search: string;
  selectedId: string | null;
  /** The item as it was picked: shown on while a reloaded list (e.g. "Unread") no longer has it. */
  picked: NewsItem | null;
  adding: boolean;
  /** The source whose settings are open. */
  editingSource: string | null;
  /** The collection in the editor; "new" for a new one. */
  editingCollection: string | null;
  /** The mail "Als News-Quelle" was picked on. */
  fromMail: string | null;
  setView: (view: NewsView) => void;
  setSearch: (search: string) => void;
  select: (id: string | null, item?: NewsItem) => void;
}

export const useNewsUi = create<NewsUiState>((set) => ({
  view: { kind: "all" },
  search: "",
  selectedId: null,
  picked: null,
  adding: false,
  editingSource: null,
  editingCollection: null,
  fromMail: null,
  setView: (view) => set({ view, selectedId: null, picked: null }),
  setSearch: (search) => set({ search }),
  select: (selectedId, item) => set({ selectedId, picked: item ?? null }),
}));

/** The view as the server's filter, with the search on top. */
export function filterOf(view: NewsView, search: string): NewsFilter {
  const text = search.trim() || undefined;
  switch (view.kind) {
    case "unread":
      return { isUnread: true, text };
    case "starred":
      return { isStarred: true, text };
    case "collection":
      return { collectionId: view.id, text };
    case "source":
      return { sourceId: view.id, text };
    default:
      return { text };
  }
}

/** Shows one source's items in News, from anywhere (e.g. right after adding it). */
export function showNewsSource(id: string) {
  useUi.getState().setSection("news");
  useNewsUi.getState().setView({ kind: "source", id });
}
