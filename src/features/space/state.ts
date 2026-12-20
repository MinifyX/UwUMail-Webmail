import { create } from "zustand";
import type { SpaceBucket } from "@/backend/types";
import { todayKey, type DateKey } from "@/lib/calendarDates";

/** What Space shows: a task bucket (the inbox with the captured notes), the planner, journal or notes. */
export type SpaceView = SpaceBucket | "planner" | "journal" | "notes";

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
  setView: (view) => set({ view }),
}));

export const openCapture = () => useSpaceUi.setState({ captureOpen: true });
