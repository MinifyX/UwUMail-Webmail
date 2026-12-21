import { create } from "zustand";
import type { SpaceBucket } from "@/backend/types";
import { todayKey, type DateKey } from "@/lib/calendarDates";
import { JMAP_ID } from "@/push/shared";

/** What Space shows: a task bucket (the inbox with the captured notes), the planner, journal or notes. */
export type SpaceView = SpaceBucket | "planner" | "journal" | "notes" | "processed";

export const TASK_VIEWS: SpaceBucket[] = ["inbox", "today", "soon", "planned", "someday"];

interface SpaceUiState {
  view: SpaceView;
  captureOpen: boolean;
  /** The task in the editor; id null for a new one, with the list it goes into. */
  editingTask: { id: string | null; parentId?: string | null } | null;
  /** The note in the editor; "new" for a new one. */
  editingNote: string | null;
  noteSearch: string;
  noteTag: string | null;
  plannerMode: "day" | "week";
  plannerDate: DateKey;
  journalDate: DateKey;
  /** The evening review's day while it shows. */
  reviewDate: DateKey | null;
  /** The item whose links are being picked. */
  linking: LinkTarget | null;
  /**
   * Notes the AI is sorting, by id: the note's `updatedAt` when it started (null right after
   * capture) and when it was asked for; lists loaded before that say nothing about it yet.
   */
  sorting: Record<string, { updatedAt: string | null; at: number }>;
  setView: (view: SpaceView) => void;
}

export const useSpaceUi = create<SpaceUiState>((set) => ({
  view: "today",
  captureOpen: false,
  editingTask: null,
  editingNote: null,
  noteSearch: "",
  noteTag: null,
  plannerMode: "day",
  plannerDate: todayKey(),
  journalDate: todayKey(),
  reviewDate: null,
  linking: null,
  sorting: {},
  setView: (view) => set({ view }),
}));

export const openCapture = () => useSpaceUi.setState({ captureOpen: true });

/** A Space item whose links the picker edits. */
export type LinkTarget = { type: "SpaceNote" | "Journal" | "SpaceTask"; id: string };

export const openLinks = (linking: LinkTarget) => useSpaceUi.setState({ linking });

/** Shows the evening review of a day. */
export const openReview = (date: DateKey) => useSpaceUi.setState({ reviewDate: date });

/** Opens a Space item from a link to it (a contact's or a mail's "In Space"). */
export function openSpaceItem(item: LinkTarget & { date?: string }) {
  if (item.type === "SpaceTask") openSpaceTask(item.id);
  else if (item.type === "SpaceNote") useSpaceUi.setState({ editingNote: item.id });
  else if (item.date) useSpaceUi.setState({ view: "journal", journalDate: item.date });
}

/** Opens a task in Space, e.g. from its reminder. */
export const openSpaceTask = (id: string) => useSpaceUi.setState({ editingTask: { id } });

/**
 * `?task=st4`: a click on a reminder opened the webmail. The parameter is spent at once, so a
 * reload or going back doesn't open it again.
 */
export function openTaskFromAddress(location: Pick<Location, "search" | "pathname" | "hash"> = window.location) {
  const params = new URLSearchParams(location.search);
  const id = params.get("task");
  // `?review=2026-12-21`: a click on the evening review, the same way.
  const review = params.get("review");
  if (id === null && review === null) return;
  params.delete("task");
  params.delete("review");
  const rest = params.toString();
  window.history.replaceState(
    window.history.state,
    "",
    `${location.pathname}${rest ? `?${rest}` : ""}${location.hash}`,
  );
  if (id !== null && JMAP_ID.test(id)) openSpaceTask(id);
  if (review !== null && /^\d{4}-\d{2}-\d{2}$/.test(review)) openReview(review);
}

/** Shows these notes as being sorted until they change; `at` is when the sort was asked for. */
export const watchSorting = (notes: { id: string; updatedAt: string | null }[], at = Date.now()) =>
  useSpaceUi.setState((state) => ({
    sorting: {
      ...state.sorting,
      ...Object.fromEntries(notes.map((note) => [note.id, { updatedAt: note.updatedAt, at }])),
    },
  }));

export const stopSorting = (ids: string[]) =>
  useSpaceUi.setState((state) => ({
    sorting: Object.fromEntries(Object.entries(state.sorting).filter(([id]) => !ids.includes(id))),
  }));
