import { create } from "zustand";
import type { ContactEntry, ContactEntryKind, ContactRecord } from "@/backend/types";
import { useUi } from "@/state/ui";

/** What a new contact starts with, e.g. the sender of a mail or a vCard someone sent. */
export interface ContactDraft {
  given?: string;
  surname?: string;
  organization?: string;
  title?: string;
  emails?: string[];
  phones?: string[];
  note?: string;
}

/** The editor: a contact to change, or a new one with what is already known. */
export interface ContactEditorRequest {
  contact: ContactRecord | null;
  draft?: ContactDraft;
}

/** The entry sheet: a new entry of a kind on a contact, or one to change. */
export interface EntrySheetRequest {
  kind: ContactEntryKind;
  contactId: string;
  entry?: ContactEntry;
}

/** "all" is the list; "overdue" the contacts due for a hello. */
export type ContactsView = "all" | "overdue";

/** With the PRM on: Heute, the address book, or the channels and assignment. */
export type ContactsPage = "today" | "list" | "channels";

/** The full chat view: one conversation, or all chats of a contact (in one channel). */
export interface ChatRequest {
  contactId: string;
  channelId?: string;
  conversationId?: string;
  /** The day to start at ("YYYY-MM-DD"), e.g. from a timeline row. */
  day?: string;
}

interface ContactsUiState {
  /** The address book on screen; null shows all of them. */
  bookId: string | null;
  search: string;
  selectedId: string | null;
  editor: ContactEditorRequest | null;
  /** The contact waiting for "really delete?". */
  deleting: ContactRecord | null;
  /** The PRM filters of the list: tags (all must match), only starred, the archive. */
  tags: string[];
  onlyFavorites: boolean;
  favoritesFirst: boolean;
  archive: boolean;
  view: ContactsView;
  entrySheet: EntrySheetRequest | null;
  /** Which page; null until the start page setting (`prm.start`) has been read. */
  page: ContactsPage | null;
  /** "Alle Kontakte" as a table with the PRM columns. */
  columns: boolean;
  chat: ChatRequest | null;
  setPage: (page: ContactsPage) => void;
  setBook: (bookId: string | null) => void;
  setSearch: (search: string) => void;
  select: (contactId: string | null) => void;
  openEditor: (request: ContactEditorRequest) => void;
  closeEditor: () => void;
  askDelete: (contact: ContactRecord | null) => void;
}

export const useContactsUi = create<ContactsUiState>((set) => ({
  bookId: null,
  search: "",
  selectedId: null,
  editor: null,
  deleting: null,
  tags: [],
  onlyFavorites: false,
  favoritesFirst: true,
  archive: false,
  view: "all",
  entrySheet: null,
  page: null,
  columns: false,
  chat: null,
  setPage: (page) => set({ page, selectedId: null }),
  setBook: (bookId) => set({ bookId, selectedId: null, page: "list" }),
  // Typing shows matching cards at once, whatever page was on screen.
  setSearch: (search) => set((s) => ({ search, page: search && s.page !== null ? "list" : s.page })),
  select: (selectedId) => set({ selectedId }),
  openEditor: (editor) => set({ editor }),
  closeEditor: () => set({ editor: null }),
  askDelete: (deleting) => set({ deleting }),
}));

/** A new contact, with what is known already. */
export function startNewContact(draft?: ContactDraft) {
  useContactsUi.getState().openEditor({ contact: null, draft });
}

/** Shows one contact in the contacts, from anywhere (a birthday in the calendar, a mail). */
export function showContact(contactId: string) {
  useUi.getState().setSection("contacts");
  useContactsUi.setState({
    bookId: null,
    search: "",
    selectedId: contactId,
    archive: false,
    view: "all",
    page: "list",
  });
}

/** Opens the sheet for a new entry, or for one to change. */
export function openEntry(request: EntrySheetRequest | null) {
  useContactsUi.setState({ entrySheet: request });
}
