import {
  queryOptions,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { backend } from "@/backend/backend";
import { playNyu, type CameoName } from "@/components/nyu/cameo";
import type {
  Account,
  AttachmentContent,
  FlagChange,
  Folder,
  ListFilter,
  MailboxView,
  Message,
  MovedMessage,
  SharedAccount,
  ThreadPage,
  ThreadSummary,
} from "@/backend/types";
import { scopeFor, type ListScope } from "@/lib/arrangement";
import { errorText } from "@/lib/errorText";
import { movableMessages } from "@/lib/movable";
import { translate, useT } from "@/i18n";
import { confirmDeleteForever } from "@/state/deleteForever";
import { useSettings } from "@/state/settings";
import { toast } from "@/state/toasts";
import { announceMove } from "@/state/undo";
import { useUi } from "@/state/ui";
import { applyFlags, countOut, hideMessages, hideThreads } from "@/lib/optimistic";

export const queryKeys = {
  accounts: ["accounts"] as const,
  folders: ["folders"] as const,
  threads: ["threads"] as const,
  thread: ["thread"] as const,
  identities: ["identities"] as const,
  signatures: ["signatures"] as const,
  domainSignatures: ["domainSignatures"] as const,
  calendars: ["calendars"] as const,
  calendarEvents: ["calendarEvents"] as const,
  addressBooks: ["addressBooks"] as const,
  contacts: ["contacts"] as const,
  scheduled: ["scheduled"] as const,
  sharedAccounts: ["sharedAccounts"] as const,
  people: ["people"] as const,
  maskedOptions: ["maskedOptions"] as const,
  backupsAvailable: ["backupsAvailable"] as const,
  shipmentsAvailable: ["shipmentsAvailable"] as const,
  shipments: ["shipments"] as const,
  // Under `shipments`, so the same invalidation reloads it.
  hiddenShipments: ["shipments", "hidden"] as const,
  ignoredSenders: ["shipments", "ignoredSenders"] as const,
  newsSupport: ["newsSupport"] as const,
  uwudocs: ["uwudocs"] as const,
  // Everything else of News under `news`, so one invalidation reloads it all.
  news: ["news"] as const,
  newsSources: ["news", "sources"] as const,
  newsCollections: ["news", "collections"] as const,
  maskedAddresses: ["maskedAddresses"] as const,
  verificationCodes: ["verificationCodes"] as const,
  profilePicture: ["profilePicture"] as const,
  assistOptions: ["assistOptions"] as const,
  assistProviders: ["assistProviders"] as const,
  assistSettings: ["assistSettings"] as const,
  assistLabels: ["assistLabels"] as const,
  assistLabelLog: ["assistLabelLog"] as const,
  labelSettings: ["labelSettings"] as const,
  assistUsage: ["assistUsage"] as const,
  assistEstimate: ["assistEstimate"] as const,
  mcpOptions: ["mcpOptions"] as const,
  // The pending ones under `approvals`, so one invalidation reloads both.
  approvals: ["approvals"] as const,
  pendingApprovals: ["approvals", "pending"] as const,
};

/** People who share folders with the account; their folders come with useFolders. */
export function useSharedAccounts() {
  return useQuery({ queryKey: queryKeys.sharedAccounts, queryFn: () => backend().sharedAccounts() });
}

/** Whether folders and calendars can be shared from here. */
export function useSharingAvailable() {
  return useQuery({ queryKey: ["sharingAvailable"], queryFn: () => backend().sharingAvailable(), staleTime: Infinity });
}

/** The people on the server to share with. */
export function usePeople(enabled = true) {
  return useQuery({ queryKey: queryKeys.people, queryFn: () => backend().people(), enabled, staleTime: 5 * 60_000 });
}

export function useAccounts() {
  return useQuery({ queryKey: queryKeys.accounts, queryFn: () => backend().listAccounts() });
}

/** The mailbox on screen. The webmail always has exactly one, but the interface asks for a list. */
export function useVisibleAccounts() {
  const { data: accounts = [], isSuccess: loaded } = useAccounts();
  return { accounts, loaded, accountIds: undefined };
}

/**
 * Every mailbox this page shows, as synced settings name them: the own one and the people who
 * share folders with it (their folders carry their account id). Read-only ones can't be changed.
 */
export function mailboxesOf(accounts: readonly Account[], shared: readonly SharedAccount[]): MailboxRef[] {
  return [
    ...accounts.map((account) => ({
      id: account.id,
      email: account.email,
      protocol: account.protocol,
      readOnly: false,
    })),
    ...shared.map((owner) => ({
      id: owner.id,
      email: owner.email,
      protocol: "jmap" as const,
      readOnly: owner.readOnly,
    })),
  ];
}

export interface MailboxRef extends Pick<Account, "id" | "email" | "protocol"> {
  readOnly: boolean;
}

export function useMailboxes(): { mailboxes: MailboxRef[]; loaded: boolean } {
  const { data: accounts, isSuccess: loaded } = useAccounts();
  const { data: shared } = useSharedAccounts();
  const mailboxes = useMemo(() => mailboxesOf(accounts ?? [], shared ?? []), [accounts, shared]);
  return { mailboxes, loaded };
}

/**
 * What a list of `view` takes in: the unified views leave out the mailboxes hidden from them and
 * the unified inbox takes in the extra folders. The mailboxes are null until they have loaded,
 * when it matters.
 */
export function useListScope(view: MailboxView): {
  accountIds: string[] | undefined | null;
  includeFolderIds: string[] | undefined;
} {
  const { data: accounts = [], isSuccess: loaded } = useAccounts();
  const { data: folders = [] } = useFolders();
  const hidden = useSettings((s) => s.unifiedHidden);
  const extra = useSettings((s) => s.unifiedFolders);
  return useMemo(() => {
    const scope = listScopeOf(view, accounts, folders, hidden, extra);
    const waits = view.kind === "unified" && hidden.length > 0;
    return { ...scope, accountIds: waits && !loaded ? null : scope.accountIds };
  }, [view, accounts, folders, hidden, extra, loaded]);
}

function listScopeOf(
  view: MailboxView,
  accounts: readonly Account[],
  folders: readonly Folder[],
  hidden: readonly string[],
  extra: Parameters<typeof scopeFor>[1]["extra"],
): ListScope {
  // The unified views are the own mailbox's: only its folders join the unified inbox.
  return scopeFor(view, { accounts, visible: accounts, filtered: false, folders, hidden, extra });
}

/** The same, right now, from what is cached (for commands, which run outside components). */
export function listScopeNow(client: QueryClient, view: MailboxView): ListScope {
  const accounts = client.getQueryData<Account[]>(queryKeys.accounts) ?? [];
  const folders = client.getQueryData<Folder[]>(queryKeys.folders) ?? [];
  const { unifiedHidden, unifiedFolders } = useSettings.getState();
  return listScopeOf(view, accounts, folders, unifiedHidden, unifiedFolders);
}

/** Every address the mailboxes can send from. */
export function useIdentities() {
  return useQuery({ queryKey: queryKeys.identities, queryFn: () => backend().listIdentities() });
}

export function useSignatures() {
  return useQuery({ queryKey: queryKeys.signatures, queryFn: () => backend().listSignatures() });
}

/** Signatures per domain; null when the server has none (lib/domainSignatures). */
export function useDomainSignatures() {
  return useQuery({ queryKey: queryKeys.domainSignatures, queryFn: () => backend().domainSignatures() });
}

/** Where this server keeps signatures: on the sending addresses, in the settings extension, or not at all. */
export function useSignatureStore() {
  return useQuery({
    queryKey: ["signatureStore"],
    queryFn: () => backend().signatureStore(),
    staleTime: Infinity,
  });
}

/** Mail the server still holds back. Checked every minute too, since mail that went is no push of its own. */
export function useScheduledSends() {
  const { data: maxDelay = 0 } = useMaxSendDelay();
  return useQuery({
    queryKey: queryKeys.scheduled,
    queryFn: () => backend().scheduledSends(),
    enabled: maxDelay > 0,
    refetchInterval: 60_000,
  });
}

/** The largest file the server takes, in bytes; 0 when it doesn't say. */
export function useMaxUploadSize() {
  return useQuery({ queryKey: ["maxUploadSize"], queryFn: () => backend().maxUploadSize(), staleTime: Infinity });
}

/** How far ahead "send later" may go, in seconds; 0 where the server can't hold mail. */
export function useMaxSendDelay() {
  return useQuery({ queryKey: ["maxSendDelay"], queryFn: () => backend().maxSendDelay(), staleTime: Infinity });
}

/** The server's tracker rules for the account's mail; asked anew when the session changes. */
export function useTrackerPolicy(accountId: string) {
  return useQuery({
    queryKey: ["trackerPolicy", accountId],
    queryFn: () => backend().trackerPolicy(accountId),
    staleTime: Infinity,
  });
}

/**
 * Whether the account may only send to addresses on its own server. Asked anew when the session
 * changes, which is how the server tells that an administrator flipped the limit.
 */
export function useSendPolicy(accountId: string) {
  return useQuery({
    queryKey: ["sendPolicy", accountId],
    queryFn: () => backend().sendPolicy(accountId || undefined),
    staleTime: Infinity,
  });
}

export function useFolders() {
  return useQuery({ queryKey: queryKeys.folders, queryFn: () => backend().listFolders() });
}

const PAGE_SIZE = 50;
/** How many conversations the server hands out at once. */
export const PAGE_MAX = 500;

/** The pages of the loaded lists become one, so loading them anew is one request, not one per page. */
function joinPages(client: QueryClient) {
  client.setQueriesData<InfiniteData<ThreadPage, string | undefined>>({ queryKey: queryKeys.threads }, (data) => {
    const last = data?.pages?.at(-1);
    // Nothing given back leaves the query alone: one page, or not a list at all (the snooze times).
    if (!last || data!.pages.length < 2) return undefined;
    return { pages: [{ ...last, threads: flattenThreads(data!.pages) }], pageParams: [undefined] };
  });
}

/** The mail lists load again, with as many rows as they show. */
export function refreshLists(client: QueryClient) {
  joinPages(client);
  return client.invalidateQueries({ queryKey: queryKeys.threads });
}

/** Everything loads again. */
export function refreshAll(client: QueryClient) {
  joinPages(client);
  return client.invalidateQueries();
}

/** The list's conversations; `labels` are keywords every mail must have (see features/labels). */
export function useThreads(view: MailboxView, filter: ListFilter, search: string, labels: string[] = []) {
  const conversations = useSettings((s) => s.conversations);
  const { accountIds, includeFolderIds } = useListScope(view);
  return useInfiniteQuery({
    queryKey: [...queryKeys.threads, view, filter, search, labels, conversations, accountIds, includeFolderIds],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, client, queryKey }) => {
      const first = client.getQueryData<InfiniteData<ThreadPage>>(queryKey)?.pages[0]?.threads.length ?? 0;
      // shortcut: of a list longer than PAGE_MAX the rest loads on scrolling, once somebody needs more, page through it here.
      const loaded = Math.min(Math.max(Math.ceil(first / PAGE_SIZE), 1) * PAGE_SIZE, PAGE_MAX);
      return backend().listThreads({
        view,
        filter,
        search,
        ...(labels.length > 0 ? { labels } : {}),
        conversations,
        accountIds: accountIds ?? undefined,
        ...(includeFolderIds ? { includeFolderIds } : {}),
        cursor: pageParam,
        limit: pageParam === undefined ? loaded : PAGE_SIZE,
      });
    },
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: (previous) => previous,
    // With workspaces on, the list waits for the mailboxes instead of briefly showing none.
    enabled: accountIds !== null,
  });
}

/** A downloaded attachment as a blob URL, which `releaseAttachments` frees once nobody shows it. */
export function attachmentQuery(attachmentId: string | null) {
  return queryOptions({
    queryKey: ["attachment", attachmentId],
    // A file never changes: "everything loads again" must not fetch it twice, nor leave a second URL behind.
    queryFn: async ({ client, queryKey }): Promise<AttachmentContent> =>
      client.getQueryData<AttachmentContent>(queryKey) ?? (await backend().getAttachment(attachmentId!)),
    enabled: attachmentId !== null,
    staleTime: Infinity,
    retry: false,
  });
}

export function useAttachment(attachmentId: string | null) {
  return useQuery(attachmentQuery(attachmentId));
}

/** Frees a file's memory when its query leaves the cache. */
export function releaseAttachments(client: QueryClient) {
  return client.getQueryCache().subscribe(({ type, query }) => {
    if (type !== "removed" || query.queryKey[0] !== "attachment") return;
    const file = query.state.data as AttachmentContent | undefined;
    if (file) URL.revokeObjectURL(file.url);
  });
}

/**
 * The query key of an address's picture: one per address, whatever its case, and one per kind of
 * lookup (everything, or only what the server has itself).
 */
export function senderPictureKey(email: string, local: boolean, message?: string) {
  return ["senderPicture", email.trim().toLowerCase(), local ? "local" : "all", message ?? ""] as const;
}

/** How often pictures changed this session; after a change the server is asked past the browser's cache. */
let pictureRound = 0;

/** Every avatar asks again, e.g. after a contact's photo or a profile picture changed. */
export function refreshSenderPictures(client: QueryClient) {
  pictureRound += 1;
  return client.invalidateQueries({ queryKey: ["senderPicture"] });
}

/**
 * The picture for an address: a contact's photo, the person's own picture, or a company logo.
 * Asked once per address per session, however many avatars show it. With "sender pictures"
 * off, only what the server has itself: contacts' photos and people of the same server.
 */
export function useSenderPicture(email: string, message?: string) {
  const everywhere = useSettings((s) => s.senderPictures);
  const address = email.trim().toLowerCase();
  const at = address.lastIndexOf("@");
  const { data } = useQuery({
    queryKey: senderPictureKey(address, !everywhere, message),
    queryFn: () =>
      backend().getSenderPicture(address, {
        local: !everywhere,
        fresh: pictureRound > 0,
        ...(message ? { message } : {}),
      }),
    enabled: at > 0 && at < address.length - 1,
    staleTime: Infinity,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });
  return data ?? null;
}

/** Main domain of a company address; null for people at mail providers. */
export function useCompanyDomain(email: string) {
  const { data } = useQuery({
    queryKey: ["companyDomain", email.toLowerCase()],
    queryFn: () => backend().companyDomain(email),
    staleTime: Infinity,
    retry: false,
  });
  return data ?? null;
}

export function useThread(threadId: string | null) {
  const conversations = useSettings((s) => s.conversations);
  return useQuery({
    queryKey: [...queryKeys.thread, threadId, conversations],
    queryFn: () => backend().getThread(threadId!, conversations),
    enabled: threadId !== null,
  });
}

/** Lists, conversations and folder counts load again after mail changed. */
function invalidateMail(client: QueryClient) {
  return Promise.all([
    refreshLists(client),
    client.invalidateQueries({ queryKey: queryKeys.thread }),
    client.invalidateQueries({ queryKey: queryKeys.folders }),
    // Labels count their mail like folders do.
    client.invalidateQueries({ queryKey: queryKeys.assistLabels }),
  ]);
}

/**
 * Whether deleting these messages means for good: they all lie in their mailbox's trash, or in
 * folders somebody shares, which have no trash of this account to go to.
 */
export function inTrash(messages: Pick<Message, "folderId">[], folders: Folder[]) {
  return (
    messages.length > 0 &&
    messages.every((message) => {
      const folder = folders.find((candidate) => candidate.id === message.folderId);
      return folder?.role === "trash" || folder?.shared === true;
    })
  );
}

/** A conversation that goes away hands the selection to the next one, or closes if it was the last. */
export function leaveThread(threadId: string) {
  const ui = useUi.getState();
  if (ui.selectedThreadId === threadId) ui.selectRelative(1);
  if (useUi.getState().selectedThreadId === threadId) ui.selectThread(null);
}

/** Closes the reader, unless it shows another conversation by now. */
export function closeThread(threadId: string) {
  const ui = useUi.getState();
  if (ui.selectedThreadId === threadId) ui.selectThread(null);
}

/**
 * Whether trashing from the list on screen may mean deleting for good, which asks first: in a
 * trash or a shared folder, or in a search.
 */
function listMayDeleteForever(client: QueryClient) {
  const { view, search } = useUi.getState();
  if (search.trim() !== "") return true;
  if (view.kind !== "folder") return false;
  const folder = client.getQueryData<Folder[]>(queryKeys.folders)?.find((each) => each.id === view.folderId);
  return !folder || folder.role === "trash" || folder.shared === true;
}

/**
 * Moves mail into the trash, with undo. Mail that already lies there goes for good, but only
 * after Nyu asked. The mail leaves the screen at once and Nyu plays while the server works;
 * should the server refuse, it comes back with an error. `leave` runs right before it leaves;
 * `threadIds` are the list's rows that go with it, kept out until the server answered.
 * Resolves whether the mail left, without waiting for the server.
 */
export async function trashMail(
  client: QueryClient,
  messages: Message[] | Promise<Message[]>,
  { leave, threadIds = [] }: { leave?: () => void; threadIds?: string[] } = {},
) {
  const refresh = () => invalidateMail(client);
  let gone = false;
  const go = () => {
    if (gone) return;
    gone = true;
    leave?.();
    useUi.getState().holdThreads(threadIds);
  };
  const fail = (error: unknown) => {
    toast(errorText(error), "error");
    useUi.getState().releaseThreads(threadIds);
    void refresh();
    return false;
  };
  // Rows leave before their messages are loaded, unless Nyu might have to ask first.
  if (threadIds.length > 0 && !listMayDeleteForever(client)) go();
  let list: Message[];
  let forever: boolean;
  try {
    list = await messages;
    const folders = await client.ensureQueryData({
      queryKey: queryKeys.folders,
      queryFn: () => backend().listFolders(),
    });
    forever = inTrash(list, folders);
  } catch (error) {
    return fail(error);
  }
  const ids = list.map((message) => message.id);
  if (forever && !(await confirmDeleteForever(ids.length))) {
    useUi.getState().releaseThreads(threadIds);
    return false;
  }
  go();
  hideMessages(client, ids);
  countOut(client, list);
  playNyu(forever ? "deleted" : "trashed");
  void (async () => {
    try {
      if (forever) {
        const count = await backend().deleteForever(ids);
        toast(translate("toast.deletedForever", { count }), "success");
      } else {
        announceMove(await backend().trash(ids), translate("toast.trashed"), refresh);
      }
      // The rows stay out until the lists loaded without them.
      await refresh();
      useUi.getState().releaseThreads(threadIds);
    } catch (error) {
      fail(error);
    }
  })();
  return true;
}

/** Actions on messages with cache invalidation and friendly feedback. */
export function useMessageActions() {
  return messageActions(useQueryClient());
}

/** The same outside of React. What fails says so here; the promises resolve whether it worked. */
export function messageActions(client: QueryClient) {
  const invalidate = () => invalidateMail(client);

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
      return true;
    } catch (error) {
      toast(errorText(error), "error");
      // Undo what the screen already showed; success reloads through the backend's change event.
      await invalidate();
      return false;
    }
  };

  /**
   * Moves mail and offers to put it back (also with "z"). `restore` runs when the move failed or
   * is undone, e.g. to show the rows the list hid right away. Takes whole conversations, and
   * leaves in place what `movableMessages` leaves out of them.
   */
  const moveWithUndo = async (
    messages: Message[],
    move: (ids: string[]) => Promise<MovedMessage[]>,
    success: string,
    cameo?: CameoName,
    restore?: () => void,
  ) => {
    const folders = client.getQueryData<Folder[]>(queryKeys.folders) ?? [];
    const moving = movableMessages(messages, folders, useUi.getState().view);
    hideMessages(
      client,
      messages.map((message) => message.id),
    );
    try {
      announceMove(await move(moving.map((message) => message.id)), success, invalidate, restore);
      if (cameo) playNyu(cameo);
      return true;
    } catch (error) {
      restore?.();
      toast(errorText(error), "error");
      await invalidate();
      return false;
    }
  };

  return {
    setFlags: (ids: string[], change: FlagChange) => {
      applyFlags(client, ids, change);
      return run(() => backend().setFlags(ids, change));
    },
    archive: (messages: Message[]) =>
      moveWithUndo(messages, (ids) => backend().archive(ids), translate("toast.archived"), "archived"),
    /** Into the trash, or out of it for good after asking; see `trashMail`. */
    trash: (messages: Message[] | Promise<Message[]>, options?: Parameters<typeof trashMail>[2]) =>
      trashMail(client, messages, options),
    /** `folder.name` is the path as the sidebar shows it; `count` what the toast counts (default: the messages). */
    move: (
      messages: Message[],
      folder: { id: string; name: string },
      options: { count?: number; restore?: () => void } = {},
    ) =>
      moveWithUndo(
        messages,
        (ids) => backend().moveMessages(ids, folder.id),
        translate("toast.movedCount", { count: options.count ?? messages.length, folder: folder.name }),
        undefined,
        options.restore,
      ),
    spam: (messages: Message[], spam: boolean) =>
      moveWithUndo(
        messages,
        (ids) => backend().markSpam(ids, spam),
        translate(spam ? "toast.markedSpam" : "toast.markedNotSpam"),
      ),
    refresh: () => run(() => backend().syncNow()),
  };
}

/** Actions on a whole thread straight from the list, without opening it first. */
export function useThreadActions() {
  const client = useQueryClient();
  const actions = useMessageActions();

  const messagesOf = async (thread: ThreadSummary) => {
    const { conversations } = useSettings.getState();
    const detail = await client.fetchQuery({
      queryKey: [...queryKeys.thread, thread.id, conversations],
      queryFn: () => backend().getThread(thread.id, conversations),
    });
    return detail.messages;
  };
  const withMessages = async (thread: ThreadSummary, act: (messages: Message[]) => Promise<unknown>) => {
    try {
      await act(await messagesOf(thread));
    } catch (error) {
      toast(errorText(error), "error");
      void invalidateMail(client); // brings back a row hidden for nothing
    }
  };
  const ids = (messages: Message[]) => messages.map((message) => message.id);

  return {
    archive: (thread: ThreadSummary) => {
      hideThreads(client, [thread.id]);
      return withMessages(thread, (messages) => {
        leaveThread(thread.id);
        return actions.archive(messages);
      });
    },
    /** Into junk (and the filter learns where the server does), or back out of it with `spam` false. */
    spam: (thread: ThreadSummary, spam: boolean) => {
      hideThreads(client, [thread.id]);
      return withMessages(thread, (messages) => {
        leaveThread(thread.id);
        return actions.spam(messages, spam);
      });
    },
    trash: (thread: ThreadSummary) =>
      actions.trash(messagesOf(thread), { leave: () => leaveThread(thread.id), threadIds: [thread.id] }),
    toggleRead: (thread: ThreadSummary) =>
      withMessages(thread, (messages) => {
        if (thread.unreadCount > 0) return actions.setFlags(ids(messages), { seen: true });
        // An open thread would mark itself as read again right away.
        if (useUi.getState().selectedThreadId === thread.id) useUi.getState().selectThread(null);
        return actions.setFlags(ids(messages.slice(-1)), { seen: false });
      }),
    toggleFlag: (thread: ThreadSummary) =>
      withMessages(thread, (messages) => actions.setFlags(ids(messages), { flagged: !thread.flagged })),
  };
}

/** Keeps queries fresh when the engine reports changes. Mount once. */
export function useBackendEvents() {
  const client = useQueryClient();
  const { t } = useT();

  useEffect(() => {
    // A mailto: link opened UwUMail, now or while it was already running.
    const openMailto = async () => {
      const draft = await backend().takeMailto();
      if (draft) useUi.getState().openCompose({ mode: "new", ...draft });
    };
    void openMailto();
    return backend().subscribe((event) => {
      switch (event.type) {
        case "compose:mailto":
          void openMailto();
          break;
        case "mail:changed":
          void refreshLists(client);
          // The open conversation too: a reply or a draft may have joined it. Unchanged data keeps its objects.
          void client.invalidateQueries({ queryKey: queryKeys.thread });
          void client.invalidateQueries({ queryKey: queryKeys.folders });
          void client.invalidateQueries({ queryKey: queryKeys.assistLabels });
          // A new mail may carry a code; the server has no changes for the list, so it is asked anew.
          void client.invalidateQueries({ queryKey: queryKeys.verificationCodes });
          break;
        case "accounts:changed":
          void client.invalidateQueries({ queryKey: queryKeys.sharedAccounts });
          void client.invalidateQueries({ queryKey: queryKeys.folders });
          // The session came anew: which domains masked addresses may use can have changed with it,
          // and whether a public profile picture is allowed.
          void client.invalidateQueries({ queryKey: queryKeys.maskedOptions });
          // And whether the admin lets people search the backups.
          void client.invalidateQueries({ queryKey: queryKeys.backupsAvailable });
          void client.invalidateQueries({ queryKey: ["profilePictureOptions"] });
          // And what the AI assistant may do: the session names its features.
          void client.invalidateQueries({ queryKey: queryKeys.assistOptions });
          // And whether it reads verification codes at all.
          void client.invalidateQueries({ queryKey: queryKeys.verificationCodes });
          // And whether the account may only send to addresses on its own server.
          void client.invalidateQueries({ queryKey: ["sendPolicy"] });
          // And the admin's tracker rules.
          void client.invalidateQueries({ queryKey: ["trackerPolicy"] });
          // And whether parcels are on: the admin or the account may have switched them off.
          void client.invalidateQueries({ queryKey: queryKeys.shipmentsAvailable });
          // And whether the admin has News on.
          void client.invalidateQueries({ queryKey: queryKeys.newsSupport });
          // And whether AI assistants are allowed, which approving needs.
          void client.invalidateQueries({ queryKey: queryKeys.mcpOptions });
          // And whether the server can file documents.
          void client.invalidateQueries({ queryKey: queryKeys.uwudocs });
          break;
        case "scheduled:changed":
          void client.invalidateQueries({ queryKey: queryKeys.scheduled });
          break;
        case "mail:received":
          toast(t("toast.newMail", { count: event.messageIds.length }), "info");
          break;
        case "account:status":
          void client.invalidateQueries({ queryKey: queryKeys.accounts });
          break;
        case "settings:changed":
          void client.invalidateQueries({ queryKey: queryKeys.signatures });
          void client.invalidateQueries({ queryKey: queryKeys.identities });
          break;
        case "calendar:changed":
          void client.invalidateQueries({ queryKey: queryKeys.calendars });
          void client.invalidateQueries({ queryKey: queryKeys.calendarEvents });
          // The card of a scheduling mail shows the event as the calendar has it, and the server
          // applies such a mail only after it was delivered.
          void client.invalidateQueries({ queryKey: ["invitation"] });
          break;
        case "contacts:changed":
          void client.invalidateQueries({ queryKey: queryKeys.addressBooks });
          void client.invalidateQueries({ queryKey: queryKeys.contacts });
          // A contact's photo comes first among the pictures for their addresses.
          void refreshSenderPictures(client);
          break;
        case "profile:changed":
          void client.invalidateQueries({ queryKey: queryKeys.profilePicture });
          void refreshSenderPictures(client);
          break;
        case "masked:changed":
          void client.invalidateQueries({ queryKey: queryKeys.maskedAddresses });
          break;
        case "shipments:changed":
          void client.invalidateQueries({ queryKey: queryKeys.shipments });
          break;
        case "news:changed":
          void client.invalidateQueries({ queryKey: queryKeys.news });
          break;
        case "approvals:changed":
          void client.invalidateQueries({ queryKey: queryKeys.approvals });
          break;
        case "assist:changed":
          for (const key of [
            queryKeys.assistProviders,
            queryKeys.assistSettings,
            queryKeys.assistLabels,
            queryKeys.assistLabelLog,
            queryKeys.labelSettings,
            queryKeys.assistUsage,
            queryKeys.assistEstimate,
          ]) {
            void client.invalidateQueries({ queryKey: key });
          }
          break;
      }
    });
  }, [client, t]);
}

/** The loaded pages as one list; a thread that moved to the next page while it loaded shows once. */
export function flattenThreads(pages: { threads: ThreadSummary[] }[] | undefined): ThreadSummary[] {
  const seen = new Set<string>();
  return (pages?.flatMap((page) => page.threads) ?? []).filter(
    (thread) => !seen.has(thread.id) && !!seen.add(thread.id),
  );
}
