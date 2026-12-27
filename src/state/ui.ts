import { create } from "zustand";
import type { Address, ListFilter, MailboxView, Message, OutgoingAttachment } from "@/backend/types";
import { extendSelection, stepThrough } from "@/lib/listSelection";

export type ComposeMode = "new" | "reply" | "replyAll" | "forward";

export interface ComposeRequest {
  key: number;
  mode: ComposeMode;
  source?: Message;
  to?: Address[];
  /** Prefilled from a mailto: link. */
  cc?: Address[];
  bcc?: Address[];
  subject?: string;
  body?: string;
  /** Files shared from another app. */
  attachments?: OutgoingAttachment[];
  /** A draft to keep writing: from the Drafts folder, or kept on this device. */
  restore?: SavedDraft;
}

/** A draft to continue: kept on this device, or opened from the Drafts folder. */
export interface SavedDraft {
  mode: ComposeMode;
  accountId: string;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  html: string;
  inReplyTo?: string;
  /** Its Message-ID in the Drafts folder, once saved there. */
  draftKey?: string;
  /** Its mail id there, for drafts of other apps that have no Message-ID. */
  draftId?: string;
  /** Which composer's copy on this device it is (see compose/localDraft). */
  copyId?: string;
  /** The sender address when it isn't the mailbox's own. */
  fromEmail?: string;
  /** False while the newest text only exists on this device. */
  savedToServer?: boolean;
  /**
   * Set on the copy kept on this device once the draft is in the Drafts folder: then only this id
   * is kept (no addresses, subject or text), and the draft is opened from the server again.
   */
  emailId?: string;
}

/** Mail waiting for "Move to…". */
export interface MoveRequest {
  messageIds: string[];
  accountIds: string[];
  /** Runs once moved, e.g. to close the conversation. */
  onMoved?: () => void;
}

/** Mail waiting for "Snooze until…". */
export interface SnoozeRequest {
  messages: Message[];
  /** Runs once snoozed, e.g. to close the conversation. */
  onSnoozed?: () => void;
}

export type SettingsSection =
  | "appearance"
  | "mail"
  | "compose"
  | "templates"
  | "profile"
  | "rules"
  | "masked"
  | "labels"
  | "assistant"
  | "news"
  | "uwudocs"
  | "templates"
  | "security"
  | "accounts"
  | "about";

/** The parts of the app the switch at the top of the sidebar leads to. */
export type AppSection = "mail" | "calendar" | "contacts" | "shipments" | "news";

interface UiState {
  section: AppSection;
  view: MailboxView;
  filter: ListFilter;
  search: string;
  selectedThreadId: string | null;
  /** Thread ids in the order the list currently shows them. */
  visibleThreadIds: string[];
  folderDrawerOpen: boolean;
  /** The phone's "More" tab: settings, account and server, shortcuts. */
  moreOpen: boolean;
  compose: ComposeRequest | null;
  composeMinimized: boolean;
  settingsOpen: SettingsSection | null;
  /** A form inside the settings dialog (e.g. a signature being edited) has unsaved input. */
  settingsFormDirty: boolean;
  addAccountOpen: boolean;
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  /** Conversations ticked in the list (Ctrl/Shift+click or x). */
  checkedThreadIds: string[];
  /** Conversations dropped on a folder: the list leaves them out before the server answered. */
  hiddenThreadIds: string[];
  /** Conversations on their way to the trash: left out until the server answered, whatever the lists load meanwhile. */
  leavingThreadIds: string[];
  /** Where a Shift range starts: the conversation last clicked or opened. */
  selectionAnchor: string | null;
  /** Where a Shift range ends: the row Shift+↑/↓ last reached. */
  selectionCursor: string | null;
  moving: MoveRequest | null;
  snoozing: SnoozeRequest | null;
  /** Label keywords the list is narrowed to (the chips next to the filters). */
  labelFilter: string[];
  /** Conversations the quick label picker (L) works on. */
  labelPicker: { threadIds: string[] } | null;
  /** The mail "Label again" asks the assistant about. */
  labelSuggest: { emailId: string } | null;
  /** The approvals of AI assistants: the list (`id` null) or one approval. */
  approvals: { id: string | null } | null;

  setSection: (section: AppSection) => void;
  /** Also switches back to the mail. */
  setView: (view: MailboxView) => void;
  setFilter: (filter: ListFilter) => void;
  setSearch: (search: string) => void;
  selectThread: (id: string | null) => void;
  setVisibleThreadIds: (ids: string[]) => void;
  selectRelative: (offset: 1 | -1) => void;
  setFolderDrawerOpen: (open: boolean) => void;
  setMoreOpen: (open: boolean) => void;
  openCompose: (request: Omit<ComposeRequest, "key">) => void;
  closeCompose: () => void;
  setComposeMinimized: (minimized: boolean) => void;
  openSettings: (section?: SettingsSection) => void;
  closeSettings: () => void;
  setSettingsFormDirty: (dirty: boolean) => void;
  setAddAccountOpen: (open: boolean) => void;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setCheckedThreadIds: (ids: string[]) => void;
  hideThreads: (ids: string[]) => void;
  /** Shows hidden conversations again: the move failed or was undone, or they left the list. */
  showThreads: (ids: string[]) => void;
  holdThreads: (ids: string[]) => void;
  releaseThreads: (ids: string[]) => void;
  setSelectionAnchor: (id: string | null, cursor?: string | null) => void;
  /** Shift+↑/↓: grows or shrinks the ticked range from the anchor by one row. */
  extendSelection: (offset: 1 | -1) => void;
  /** Ticks every conversation the list has loaded so far. */
  checkAllVisible: () => void;
  openMove: (request: MoveRequest) => void;
  closeMove: () => void;
  openSnooze: (request: SnoozeRequest) => void;
  closeSnooze: () => void;
  toggleLabelFilter: (keyword: string) => void;
  setLabelFilter: (keywords: string[]) => void;
  openLabelPicker: (threadIds: string[]) => void;
  closeLabelPicker: () => void;
  openLabelSuggest: (emailId: string) => void;
  closeLabelSuggest: () => void;
  /** Opens the approvals of AI assistants, at one of them when an id is given. */
  openApprovals: (id?: string | null) => void;
  closeApprovals: () => void;
}

export const useUi = create<UiState>()((set, get) => ({
  section: "mail",
  view: { kind: "unified", role: "inbox" },
  filter: "all",
  search: "",
  selectedThreadId: null,
  visibleThreadIds: [],
  folderDrawerOpen: false,
  moreOpen: false,
  compose: null,
  composeMinimized: false,
  settingsOpen: null,
  settingsFormDirty: false,
  addAccountOpen: false,
  paletteOpen: false,
  shortcutsOpen: false,
  checkedThreadIds: [],
  hiddenThreadIds: [],
  leavingThreadIds: [],
  selectionAnchor: null,
  selectionCursor: null,
  moving: null,
  snoozing: null,
  labelFilter: [],
  labelPicker: null,
  labelSuggest: null,
  approvals: null,

  setSection: (section) => set({ section, folderDrawerOpen: false, moreOpen: false, paletteOpen: false }),
  setView: (view) =>
    set({
      section: "mail",
      view,
      selectedThreadId: null,
      folderDrawerOpen: false,
      moreOpen: false,
      labelFilter: [],
      checkedThreadIds: [],
      selectionAnchor: null,
      selectionCursor: null,
    }),
  setFilter: (filter) =>
    set({ filter, selectedThreadId: null, checkedThreadIds: [], selectionAnchor: null, selectionCursor: null }),
  // A new search shows other mail, so what was checked in the old list goes, as with a new filter.
  setSearch: (search) =>
    set((state) =>
      state.search === search ? {} : { search, checkedThreadIds: [], selectionAnchor: null, selectionCursor: null },
    ),
  selectThread: (id) =>
    set(id ? { selectedThreadId: id, selectionAnchor: id, selectionCursor: null } : { selectedThreadId: null }),
  setVisibleThreadIds: (ids) => set({ visibleThreadIds: ids }),
  selectRelative: (offset) => {
    const { visibleThreadIds, selectedThreadId } = get();
    const next = stepThrough(visibleThreadIds, selectedThreadId, offset);
    if (next) set({ selectedThreadId: next, selectionAnchor: next, selectionCursor: null });
  },
  setFolderDrawerOpen: (open) => set(open ? { folderDrawerOpen: true, moreOpen: false } : { folderDrawerOpen: false }),
  setMoreOpen: (open) => set(open ? { moreOpen: true, folderDrawerOpen: false } : { moreOpen: false }),
  openCompose: (request) => set({ compose: { ...request, key: Date.now() }, composeMinimized: false }),
  closeCompose: () => set({ compose: null, composeMinimized: false }),
  setComposeMinimized: (minimized) => set({ composeMinimized: minimized }),
  openSettings: (section = "appearance") => set({ settingsOpen: section, paletteOpen: false }),
  closeSettings: () => set({ settingsOpen: null, settingsFormDirty: false }),
  setSettingsFormDirty: (dirty) => set({ settingsFormDirty: dirty }),
  setAddAccountOpen: (open) => set({ addAccountOpen: open }),
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  setShortcutsOpen: (open) => set({ shortcutsOpen: open }),
  setCheckedThreadIds: (ids) =>
    set(ids.length > 0 ? { checkedThreadIds: ids } : { checkedThreadIds: [], selectionCursor: null }),
  hideThreads: (ids) => set((state) => ({ hiddenThreadIds: [...new Set([...state.hiddenThreadIds, ...ids])] })),
  showThreads: (ids) =>
    set((state) =>
      state.hiddenThreadIds.some((id) => ids.includes(id))
        ? { hiddenThreadIds: state.hiddenThreadIds.filter((id) => !ids.includes(id)) }
        : {},
    ),
  holdThreads: (ids) => set((state) => ({ leavingThreadIds: [...new Set([...state.leavingThreadIds, ...ids])] })),
  releaseThreads: (ids) =>
    set((state) => ({ leavingThreadIds: state.leavingThreadIds.filter((id) => !ids.includes(id)) })),
  setSelectionAnchor: (id, cursor = null) => set({ selectionAnchor: id, selectionCursor: cursor }),
  extendSelection: (offset) => {
    const { visibleThreadIds, checkedThreadIds, selectionAnchor, selectionCursor, selectedThreadId } = get();
    const next = extendSelection(
      visibleThreadIds,
      {
        checked: checkedThreadIds,
        anchor: selectionAnchor ?? selectedThreadId,
        // A fresh range starts at the anchor again once nothing is ticked.
        cursor: checkedThreadIds.length > 0 ? selectionCursor : null,
      },
      offset,
    );
    set({ checkedThreadIds: next.checked, selectionAnchor: next.anchor, selectionCursor: next.cursor });
  },
  checkAllVisible: () => set((state) => ({ checkedThreadIds: [...state.visibleThreadIds] })),
  openMove: (request) => set({ moving: request }),
  closeMove: () => set({ moving: null }),
  openSnooze: (request) => set({ snoozing: request }),
  closeSnooze: () => set({ snoozing: null }),
  toggleLabelFilter: (keyword) =>
    set((state) => ({
      labelFilter: state.labelFilter.includes(keyword)
        ? state.labelFilter.filter((entry) => entry !== keyword)
        : [...state.labelFilter, keyword],
      selectedThreadId: null,
      checkedThreadIds: [],
      selectionAnchor: null,
      selectionCursor: null,
    })),
  setLabelFilter: (keywords) => set({ labelFilter: keywords }),
  openLabelPicker: (threadIds) => set(threadIds.length > 0 ? { labelPicker: { threadIds } } : {}),
  closeLabelPicker: () => set({ labelPicker: null }),
  openLabelSuggest: (emailId) => set({ labelSuggest: { emailId } }),
  closeLabelSuggest: () => set({ labelSuggest: null }),
  // Over everything else: the settings and the phone's "More" make room for it.
  openApprovals: (id = null) => set({ approvals: { id }, settingsOpen: null, moreOpen: false, paletteOpen: false }),
  closeApprovals: () => set({ approvals: null }),
}));
