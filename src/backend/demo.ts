import type { TrackerPolicy } from "@/features/mail/trackers";
import { BackendError, type Backend } from "./backend";
import { textToHtml } from "@/lib/format";
import { isDangerous } from "@/lib/attachments";
import type { SaveOutcome } from "@/lib/settingsSyncQueue";
import { demoAttachmentBlob } from "./demo-attachments";
import { DemoCalendar } from "./demo-calendar";
import { DemoContacts } from "./demo-contacts";
import { DemoEntries, demoDay } from "./demo-prm";
import { subtractAmount } from "@/features/contacts/prm";
import { DemoPrm2 } from "./demo-prm2";
import { DemoApprovals } from "./demo-approvals";
import { DemoAssist } from "./demo-assist";
import { sampleBackupMails, searchDemoBackups } from "./demo-backups";
import { DemoMasked } from "./demo-masked";
import { DEMO_GRACE_DAYS, DemoReceipts } from "./demo-receipts";
import { DEMO_LOOKUP_CARRIERS, DemoShipments } from "./demo-shipments";
import { DemoNews } from "./demo-news";
import { DemoSpace } from "./demo-space";
import { DemoSignatures } from "./demo-signatures";
import type { DomainSignatureChange } from "@/lib/domainSignatures";
import { rulesToSieve } from "@/lib/sieveRules";
import { matchesSearch, parseSearch } from "@/lib/searchQuery";
import { SNOOZED_FOLDER, isSnoozedFolder } from "@/lib/snooze";
import { runUnsubscribe } from "@/lib/unsubscribe";
import { OPEN_SEND_POLICY, undeliverableRecipients } from "@/lib/internalOnly";
import { resolveLanguage } from "@/i18n";
import { useSettings } from "@/state/settings";
import {
  ALL_RIGHTS,
  buildFolders,
  buildMessages,
  buildSharedMailbox,
  DEMO_ACCOUNTS,
  DEMO_IMAGE_TEXT,
  DEMO_PEOPLE,
  demoRules,
  welcomeMessage,
} from "./demo-data";
import { DEMO_LINKED_PHOTOS, DEMO_PROFILE_PICTURES, DEMO_REMOTE_PICTURES, demoSenderPicture } from "./demo-pictures";
import { contactPhotoSource } from "./jmap/contacts";
import type {
  BirthdayImportEntry,
  BirthdayImportResult,
  BirthdayScan,
  AssistComposeRequest,
  AssistEstimateRequest,
  AssistLabelInput,
  AssistLabelPatch,
  LabelBase,
  LabelSettings,
  AssistProviderInput,
  AssistSettingsPatch,
  AssistStreamHandlers,
  AssistSummarizeRequest,
  BlockedSender,
  Account,
  AttachmentContent,
  Address,
  BackendEvent,
  Contact,
  ContactEntry,
  ContactEntryInput,
  Money,
  ContactInput,
  DraftContent,
  DraftSaveResult,
  EventDeleteScope,
  EventInput,
  FlagChange,
  MarkReadScope,
  Folder,
  FolderRights,
  Identity,
  MailScheduling,
  MailtoDraft,
  BackupQuery,
  BackupRestoreResult,
  MaskedAddressInput,
  MaskedAddressPatch,
  ShipmentInput,
  ShipmentPatch,
  ReceiptDocument,
  ReceiptExportInput,
  ReceiptFilter,
  ReceiptPatch,
  NewsCollectionInput,
  NewsFilter,
  JournalFilter,
  JournalInput,
  SpaceLink,
  SpaceLinkInfo,
  SpaceLinkType,
  SpaceNoteFilter,
  SpaceNoteInput,
  SpaceTaskInput,
  NewsSourceInput,
  NewsSourcePatch,
  MovedMessage,
  SnoozedMessage,
  UnsnoozeOutcome,
  Message,
  OutgoingMessage,
  ParticipationStatus,
  Person,
  ProfilePicture,
  ProfilePictureOptions,
  ProfilePicturePatch,
  ScheduledSend,
  SendOptions,
  SendPolicy,
  SendReceipt,
  SenderPicture,
  SenderPictureLookup,
  ShareLevel,
  SharedAccount,
  Signature,
  ThreadDetail,
  ImageSizeProbe,
  ImageText,
  ImageTextResult,
  ThreadPage,
  ThreadQuery,
  ThreadSummary,
  UnsubscribeOutcome,
  UwuDocsPatch,
  UwuDocsStatus,
  PrmChannelInput,
  PrmMessageFilter,
  PrmPhotoSourceInput,
  PrmSuggestion,
  PrmSuggestionAccept,
  PrmSuggestionDecision,
} from "./types";

const DEMO_FREEMAIL = new Set(["gmail.com", "gmx.de", "web.de", "outlook.com", "icloud.com", "posteo.de", "proton.me"]);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Like the engine: conversations the trash lists hold only their trashed messages. */
const TRASHED_THREAD = "trash:";

/** The sample data exists in German and English; every other language gets the English one. */
function lang(): "de" | "en" {
  return resolveLanguage(useSettings.getState().language) === "de" ? "de" : "en";
}

function uniqueAddresses(addresses: Address[]): Address[] {
  const seen = new Set<string>();
  return addresses.filter((a) => {
    const key = a.email.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * A stand-in for the server's Sieve check: enough to try the text mode with. Braces and quotes
 * must pair up, and the commands UwUMail's server doesn't run are refused like it would.
 */
function demoSieveProblem(script: string): string | null {
  const code = script
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');
  if (code.includes('"')) return "line ?: unterminated string";
  let depth = 0;
  for (const char of code) {
    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;
    if (depth < 0) break;
  }
  if (depth !== 0) return "unbalanced braces";
  const unsupported = /\b(reject|ereject|vacation|notify|include)\b/.exec(code);
  return unsupported ? `the command "${unsupported[1]}" is not supported here` : null;
}

function demoInternalOnly(): boolean {
  if (import.meta.env.VITE_DEMO_INTERNAL_ONLY === "1") return true;
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).has("internal-only");
}

/** In-memory engine with sample data. Used by `pnpm dev` in a normal browser. */
export class DemoBackend implements Backend {
  readonly kind = "demo";

  private accounts: Account[] = structuredClone(DEMO_ACCOUNTS);
  /** Somebody on the demo "server" who shares two folders with the demo. */
  private shared = buildSharedMailbox(lang());
  private folders: Folder[] = [
    ...DEMO_ACCOUNTS.flatMap((a) => buildFolders(a.id, lang())).map((folder) => ({ ...folder, rights: ALL_RIGHTS })),
    ...this.shared.folders,
  ];
  // Newsletters and offers carry a List-Unsubscribe like the real ones; the "server" does the one
  // click for both, and the bakery's side doesn't answer, so its mail address is the way back.
  private messages: Message[] = [
    ...buildMessages(lang()).map((message) =>
      /newsletter|aktion|offer|deal/i.test(message.subject)
        ? {
            ...message,
            unsubscribe: message.from.email.endsWith("@kaffeekuchen.example")
              ? {
                  oneClick: true,
                  url: "https://kaffeekuchen.example/abmelden",
                  mailto: "mailto:abmelden@kaffeekuchen.example",
                }
              : { oneClick: true, url: "https://pixelparts.example/unsubscribe" },
          }
        : message,
    ),
    ...this.shared.messages,
  ];
  private listeners = new Set<(event: BackendEvent) => void>();
  private nextId = 1000;
  private attachmentUrls = new Map<string, string>();
  private mailtoTaken = false;
  /** Draft key → the demo message that holds the draft, and what the composer sent. */
  private drafts = new Map<string, { messageId: string; draft: OutgoingMessage }>();
  private blocked: BlockedSender[] = [];
  private signatures = new DemoSignatures([
    {
      // Like the server's identity signatures: the address's own one, under the address's id.
      id: DEMO_ACCOUNTS[0]!.id,
      html:
        lang() === "de"
          ? "<p>Liebe Grüße<br><b>Mini</b> · UwUMail-Team</p>"
          : "<p>Kind regards<br><b>Mini</b> · UwUMail team</p>",
    },
  ]);
  private identities: Identity[] = [
    {
      id: "id-studio",
      accountId: DEMO_ACCOUNTS[0]!.id,
      email: "hallo@uwumail.example",
      name: "Mini vom Studio",
      primary: false,
      fromServer: true,
    },
  ];
  /** Mail "the server" still holds back, by submission id, like UwUMail's delayed sending. */
  private held = new Map<string, { messageId: string; draft: OutgoingMessage; sendAt: string; timer: number }>();

  constructor() {
    setTimeout(() => {
      const message = welcomeMessage(lang(), `msg-${this.nextId++}`);
      this.messages.push(message);
      this.emit({ type: "mail:received", accountId: message.accountId, messageIds: [message.id] });
      this.emit({ type: "mail:changed", accountId: message.accountId });
    }, 20_000);
  }

  async listAccounts() {
    await wait(80);
    return structuredClone(this.accounts);
  }

  async listIdentities(): Promise<Identity[]> {
    await wait(60);
    const own = this.accounts.map((a) => ({
      id: a.id,
      accountId: a.id,
      email: a.email,
      name: a.displayName,
      primary: true,
      fromServer: false,
    }));
    return structuredClone(own.flatMap((o) => [o, ...this.identities.filter((i) => i.accountId === o.accountId)]));
  }

  /** The demo plays a server that keeps one signature per sending address. */
  async signatureStore() {
    return "identity" as const;
  }

  /** The demo plays a server with the settings extension, kept in memory like everything else. */
  // The demo has PRM data, so its switch is on, like the server's migration does (PRM 2 §11.1).
  private userSettings: { state: number; values: Record<string, unknown> } = {
    state: 0,
    values: { "prm.enabled": true },
  };

  async userSettingsAvailable() {
    return true;
  }

  async loadUserSettings() {
    await wait(60);
    return { state: String(this.userSettings.state), values: structuredClone(this.userSettings.values) };
  }

  async saveUserSettings(patch: Record<string, unknown>, ifInState?: string): Promise<SaveOutcome> {
    await wait(80);
    if (ifInState !== undefined && ifInState !== String(this.userSettings.state)) {
      return { ok: false, type: "stateMismatch" };
    }
    const values = { ...this.userSettings.values };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete values[key];
      else values[key] = structuredClone(value);
    }
    this.userSettings = { state: this.userSettings.state + 1, values };
    const state = String(this.userSettings.state);
    this.emit({ type: "settings:changed", accountId: this.accounts[0]!.id, state });
    return { ok: true, state };
  }

  async listSignatures() {
    await wait(60);
    return this.signatures.signatures(await this.listIdentities());
  }

  async domainSignatures() {
    await wait(60);
    return this.signatures.overview(await this.listIdentities());
  }

  async saveDomainSignatures(change: DomainSignatureChange) {
    await wait(100);
    return this.signatures.change(await this.listIdentities(), change);
  }

  /** Kept in memory only, like everything in the demo: the one signature of its address. */
  async saveSignature(signature: Signature) {
    await wait(120);
    const identity = (await this.listIdentities()).find(
      (entry) => entry.email.toLowerCase() === signature.email.toLowerCase(),
    );
    if (!identity) throw new BackendError("not_found", "That sender address is gone.");
    const saved = { ...signature, id: identity.id, name: identity.name, forNew: true, forReplies: true };
    this.signatures.setOwn(identity.id, signature.html);
    return structuredClone(saved);
  }

  async deleteSignature(signatureId: string) {
    await wait(80);
    this.signatures.removeOwn(signatureId);
  }

  async syncNow(accountId?: string) {
    const targets = this.accounts.filter((a) => !accountId || a.id === accountId);
    for (const account of targets) {
      account.status = { state: "syncing" };
      this.emit({ type: "account:status", accountId: account.id, status: account.status });
    }
    await wait(900);
    for (const account of targets) {
      account.status = { state: "idle" };
      this.emit({ type: "account:status", accountId: account.id, status: account.status });
      this.emit({ type: "mail:changed", accountId: account.id });
    }
  }

  async listFolders(accountId?: string) {
    await wait(60);
    return this.folders
      .filter((f) => !accountId || f.accountId === accountId)
      .map((folder) => {
        const inFolder = this.messages.filter((m) => m.folderId === folder.id);
        return { ...folder, total: inFolder.length, unread: inFolder.filter((m) => !m.flags.seen).length };
      });
  }

  async createFolder(input: { accountId?: string; name: string; parentId: string | null }) {
    await wait(120);
    const parent = input.parentId ? this.folders.find((f) => f.id === input.parentId) : undefined;
    if (input.parentId && !parent) throw new BackendError("not_found", "This folder no longer exists.");
    if (parent?.rights && !parent.rights.mayCreateChild) {
      throw new BackendError("forbidden", "The owner of this folder didn't allow that.");
    }
    const accountId = parent?.accountId ?? input.accountId ?? this.accounts[0]!.id;
    this.assertFreeName(accountId, input.parentId, input.name);
    const id = `${accountId}:f${this.nextId++}`;
    this.folders.push({
      id,
      accountId,
      name: input.name,
      path: parent ? `${parent.path}/${input.name}` : input.name,
      role: null,
      parentId: input.parentId,
      selectable: true,
      unread: 0,
      total: 0,
      rights: parent?.rights ?? ALL_RIGHTS,
      ...(parent?.shared ? { shared: true } : {}),
    });
    this.emit({ type: "mail:changed", accountId });
    return id;
  }

  async renameFolder(folderId: string, name: string) {
    await wait(100);
    const folder = this.folders.find((f) => f.id === folderId);
    if (!folder) throw new BackendError("not_found", "This folder no longer exists.");
    if (folder.role) throw new BackendError("invalid_input", "System folders keep their names.");
    this.assertFreeName(folder.accountId, folder.parentId, name, folderId);
    const oldPath = folder.path;
    folder.name = name;
    folder.path = oldPath.includes("/") ? `${oldPath.slice(0, oldPath.lastIndexOf("/"))}/${name}` : name;
    for (const other of this.folders) {
      if (other.path.startsWith(`${oldPath}/`)) other.path = folder.path + other.path.slice(oldPath.length);
    }
    this.emit({ type: "mail:changed", accountId: folder.accountId });
  }

  async deleteFolder(folderId: string) {
    await wait(150);
    const folder = this.folders.find((f) => f.id === folderId);
    if (!folder) throw new BackendError("not_found", "This folder no longer exists.");
    if (folder.role) throw new BackendError("invalid_input", "System folders stay.");
    if (this.folders.some((f) => f.parentId === folderId)) {
      throw new BackendError("invalid_input", "This folder still holds folders.");
    }
    for (const message of this.messages) {
      if (message.folderId === folderId) message.folderId = `${folder.accountId}:trash`;
    }
    this.folders = this.folders.filter((f) => f.id !== folderId);
    this.emit({ type: "mail:changed", accountId: folder.accountId });
  }

  async emptyFolder(folderId: string) {
    await wait(200);
    const folder = this.folders.find((f) => f.id === folderId);
    if (folder?.role !== "trash" && folder?.role !== "junk") {
      throw new BackendError("invalid_input", "Only trash and junk empty.");
    }
    const before = this.messages.length;
    this.messages = this.messages.filter((m) => m.folderId !== folderId);
    this.emit({ type: "mail:changed", accountId: folder.accountId });
    return before - this.messages.length;
  }

  /** Like a server: two folders side by side can't share a name. */
  private assertFreeName(accountId: string, parentId: string | null, name: string, except?: string) {
    const taken = this.folders.some(
      (f) =>
        f.accountId === accountId &&
        f.parentId === parentId &&
        f.id !== except &&
        f.name.toLowerCase() === name.toLowerCase(),
    );
    if (taken) throw new BackendError("invalid_input", "A folder with that name is already there.");
  }

  async listThreads(query: ThreadQuery): Promise<ThreadPage> {
    await wait(120);
    const matching = this.messages.filter((m) => this.inView(m, query) && this.matchesFilter(m, query));
    const { view } = query;
    const trash = view.kind === "folder" && this.folders.find((f) => f.id === view.folderId)?.role === "trash";
    const groups = new Map<string, Message[]>();
    for (const message of matching) {
      const key = query.conversations ? `${trash ? TRASHED_THREAD : ""}${message.threadId}` : `m:${message.id}`;
      const list = groups.get(key) ?? [];
      list.push(message);
      groups.set(key, list);
    }
    const threads = [...groups.entries()]
      .map(([id, list]) =>
        this.summarize(id, query.conversations ? this.threadMessages(list[0]!.threadId, trash) : list),
      )
      .sort((a, b) => b.lastDate.localeCompare(a.lastDate));
    const offset = query.cursor ? Number(query.cursor) : 0;
    const page = threads.slice(offset, offset + query.limit);
    const next = offset + query.limit;
    return { threads: page, nextCursor: next < threads.length ? String(next) : undefined };
  }

  async getThread(threadId: string, conversations: boolean): Promise<ThreadDetail> {
    await wait(90);
    const list = threadId.startsWith("m:")
      ? this.messages.filter((m) => m.id === threadId.slice(2))
      : threadId.startsWith(TRASHED_THREAD)
        ? this.threadMessages(threadId.slice(TRASHED_THREAD.length), true)
        : this.threadMessages(threadId, false);
    if (list.length === 0) throw new BackendError("not_found", "Thread not found");
    const messages = conversations || threadId.startsWith("m:") ? list : list.slice(-1);
    return { thread: this.summarize(threadId, list), messages: structuredClone(messages) };
  }

  async selectionMessages(threadIds: string[], conversations: boolean): Promise<Message[]> {
    // A conversation that is gone meanwhile is left out, like the server does.
    const details = await Promise.all(
      threadIds.map((id) =>
        this.getThread(id, conversations).catch((error: unknown) => {
          if (error instanceof BackendError && error.code === "not_found") return null;
          throw error;
        }),
      ),
    );
    return details.flatMap((detail) => detail?.messages ?? []);
  }

  /** Like a server with shared folders: what the folder's owner didn't allow is refused. */
  private allowed(messages: Message[], right: keyof FolderRights) {
    for (const message of messages) {
      const rights = this.folders.find((f) => f.id === message.folderId)?.rights;
      if (rights && !rights[right]) throw new BackendError("forbidden", "The owner of this folder didn't allow that.");
    }
  }

  private isShared(message: Message) {
    return message.accountId === this.shared.account.id;
  }

  async sharedAccounts(): Promise<SharedAccount[]> {
    await wait(40);
    return [structuredClone(this.shared.account)];
  }

  async sharingAvailable() {
    return true;
  }

  async people(): Promise<Person[]> {
    await wait(80);
    return structuredClone(DEMO_PEOPLE);
  }

  async shareFolder(folderId: string, personId: string, level: ShareLevel | null) {
    await wait(150);
    const folder = this.folders.find((f) => f.id === folderId);
    if (!folder) throw new BackendError("not_found", "This folder no longer exists.");
    if (folder.rights && !folder.rights.mayAdmin) throw new BackendError("forbidden", "You may not share this folder.");
    const sharedWith = { ...folder.sharedWith };
    if (level) sharedWith[personId] = level;
    else delete sharedWith[personId];
    folder.sharedWith = sharedWith;
    this.emit({ type: "mail:changed", accountId: folder.accountId });
  }

  async setFlags(messageIds: string[], change: FlagChange) {
    const touched = this.messages.filter((m) => messageIds.includes(m.id));
    if (change.seen !== undefined) this.allowed(touched, "maySetSeen");
    if (change.flagged !== undefined || change.keywords) this.allowed(touched, "maySetKeywords");
    for (const message of this.messages) {
      if (!messageIds.includes(message.id)) continue;
      if (change.seen !== undefined) message.flags.seen = change.seen;
      if (change.flagged !== undefined) message.flags.flagged = change.flagged;
      if (change.keywords) {
        const keywords = new Set(message.keywords ?? []);
        for (const [keyword, on] of Object.entries(change.keywords)) {
          if (on) keywords.add(keyword.toLowerCase());
          else keywords.delete(keyword.toLowerCase());
        }
        message.keywords = [...keywords].sort();
      }
    }
    if (change.keywords) this.assist.keywordsChanged(messageIds, change.keywords);
    this.emitChanged(messageIds);
  }

  async markAllRead(scope: MarkReadScope): Promise<string[]> {
    await wait(80);
    const marked = this.messages.filter((message) => {
      if (message.flags.seen) return false;
      const rights = this.folders.find((f) => f.id === message.folderId)?.rights;
      // Folders shared read-only stay as they are.
      if (rights && !rights.maySetSeen) return false;
      if (scope.kind === "account") {
        const role = this.roleOf(message);
        return message.accountId === scope.accountId && role !== "trash" && role !== "junk";
      }
      return this.inView(message, {
        view: scope.view,
        filter: "all",
        conversations: false,
        limit: 0,
        accountIds: scope.accountIds,
        includeFolderIds: scope.includeFolderIds,
      });
    });
    const ids = marked.map((message) => message.id);
    if (ids.length > 0) await this.setFlags(ids, { seen: true });
    return ids;
  }

  /** Like the server: a "Snoozed" folder in the own mailbox, mail found again by its Message-ID. */
  async snoozeMessages(messageIds: string[]): Promise<SnoozedMessage[]> {
    await wait(120);
    if (this.messages.some((m) => messageIds.includes(m.id) && this.isShared(m))) {
      throw new BackendError("forbidden", "Mail in a shared folder stays in its owner's folders.");
    }
    const snoozed: SnoozedMessage[] = [];
    for (const message of this.messages) {
      if (!messageIds.includes(message.id)) continue;
      const folder = this.snoozedFolder(message.accountId, true)!;
      snoozed.push({
        id: message.id,
        accountId: message.accountId,
        headerId: demoHeaderId(message),
        folderId: message.folderId === folder.id ? null : message.folderId,
      });
      message.folderId = folder.id;
    }
    this.emitChanged(messageIds);
    return snoozed;
  }

  async unsnooze(accountId: string, headerId: string, folderId: string | null): Promise<UnsnoozeOutcome> {
    await wait(60);
    const folder = this.snoozedFolder(accountId, false);
    const found = this.messages.filter((m) => m.folderId === folder?.id && demoHeaderId(m) === headerId);
    if (found.length === 0) return "gone";
    const target =
      this.folders.find((f) => f.id === folderId && f.accountId === accountId && f.selectable && f.id !== folder?.id) ??
      this.folders.find((f) => f.accountId === accountId && f.role === "inbox");
    if (!target) return "waiting";
    for (const message of found) {
      message.flags.seen = false;
      message.folderId = target.id;
    }
    this.emitChanged(found.map((m) => m.id));
    return "moved";
  }

  async folderHeaderIds(folderId: string): Promise<[string, string][]> {
    await wait(40);
    return this.messages
      .filter((m) => m.folderId === folderId)
      .flatMap((m): [string, string][] => [
        [m.threadId, demoHeaderId(m)],
        [`m:${m.id}`, demoHeaderId(m)],
      ]);
  }

  private snoozedFolder(accountId: string, create: boolean): Folder | undefined {
    const found = this.folders.find((f) => f.accountId === accountId && !f.parentId && isSnoozedFolder(f));
    if (found || !create) return found;
    const folder: Folder = {
      id: `${accountId}:snoozed`,
      accountId,
      name: SNOOZED_FOLDER,
      path: SNOOZED_FOLDER,
      role: null,
      parentId: null,
      selectable: true,
      unread: 0,
      total: 0,
      rights: ALL_RIGHTS,
    };
    this.folders.push(folder);
    this.emit({ type: "mail:changed", accountId });
    return folder;
  }

  async archive(messageIds: string[]) {
    return this.moveToRole(messageIds, "archive");
  }

  async trash(messageIds: string[]) {
    return this.moveToRole(messageIds, "trash");
  }

  async deleteForever(messageIds: string[]) {
    await wait(120);
    const shared = this.messages.filter((m) => messageIds.includes(m.id) && this.isShared(m));
    this.allowed(shared, "mayRemoveItems");
    const doomed = new Set(
      this.messages
        .filter((m) => messageIds.includes(m.id) && (this.roleOf(m) === "trash" || this.isShared(m)))
        .map((m) => m.id),
    );
    this.emitChanged([...doomed]);
    this.messages = this.messages.filter((m) => !doomed.has(m.id));
    return doomed.size;
  }

  async moveMessages(messageIds: string[], folderId: string) {
    await wait(120);
    const folder = this.folders.find((f) => f.id === folderId);
    if (!folder) throw new BackendError("not_found", "This folder no longer exists.");
    const moved: MovedMessage[] = [];
    const moving = this.messages.filter((m) => messageIds.includes(m.id) && m.folderId !== folderId);
    this.allowed(moving, "mayRemoveItems");
    if (folder.rights && !folder.rights.mayAddItems) {
      throw new BackendError("forbidden", "The owner of this folder didn't allow that.");
    }
    for (const message of this.messages) {
      if (!messageIds.includes(message.id) || message.folderId === folderId) continue;
      if (message.accountId !== folder.accountId) {
        throw new BackendError("invalid_input", "Mail can only move to folders of its own mailbox.");
      }
      moved.push({ id: message.id, fromFolderId: message.folderId });
      message.folderId = folderId;
    }
    this.emitChanged(messageIds);
    return moved;
  }

  async markSpam(messageIds: string[], spam: boolean) {
    return this.moveToRole(messageIds, spam ? "junk" : "inbox");
  }

  async unsubscribe(messageId: string, options: { oneClick?: boolean } = {}): Promise<UnsubscribeOutcome> {
    await wait(700);
    const message = this.messages.find((m) => m.id === messageId);
    if (!message?.unsubscribe) throw new BackendError("invalid_input", "This mail has no way to unsubscribe.");
    const outcome = await runUnsubscribe(
      message.unsubscribe,
      {
        oneClick: async () =>
          message.from.email.endsWith("@kaffeekuchen.example")
            ? { kind: "failed", reason: "kaffeekuchen.example answered 503." }
            : { kind: "done" },
        sendMail: async () => {
          await wait(300);
        },
      },
      options.oneClick !== false,
    );
    if (outcome.kind === "done") {
      for (const other of this.messages) {
        if (other.from.email === message.from.email) delete other.unsubscribe;
      }
    }
    return outcome;
  }

  async inboxMessagesFrom(email: string) {
    await wait(60);
    return this.messages
      .filter((m) => m.from.email.toLowerCase() === email.toLowerCase() && this.roleOf(m) === "inbox")
      .map((m) => m.id);
  }

  async blockedSenders() {
    await wait(40);
    return [...this.blocked];
  }

  async blockSender(entry: string, accountId?: string) {
    await wait(80);
    const normalized = entry.trim().toLowerCase();
    if (!/^(@[^@\s]+\.[^@\s]+|[^@\s]+@[^@\s]+\.[^@\s]+)$/.test(normalized)) {
      throw new BackendError("invalid_input", `"${entry}" isn't an address or @domain.`);
    }
    // The demo's JMAP mailbox plays a UwUMail server that keeps the list itself.
    const onServer = this.accounts.find((account) => account.id === accountId)?.protocol === "jmap";
    const existing = this.blocked.find(
      (sender) => sender.entry === normalized && sender.accountId === (onServer ? accountId : null),
    );
    if (existing) return existing;
    const sender: BlockedSender = {
      entry: normalized,
      accountId: onServer ? accountId! : null,
      serverId: onServer ? `l${this.nextId++}` : null,
    };
    this.blocked.push(sender);
    return sender;
  }

  async unblockSender(sender: BlockedSender) {
    await wait(60);
    this.blocked = this.blocked.filter(
      (other) => !(other.entry === sender.entry && other.accountId === sender.accountId),
    );
  }

  /** Like the server: the mail sits in Sent at once and goes after the undo window, or at `sendAt`. */
  async send(outgoing: OutgoingMessage, options: SendOptions = {}): Promise<SendReceipt> {
    await wait(500);
    if (outgoing.to.length + outgoing.cc.length + outgoing.bcc.length === 0) {
      throw new BackendError("invalid_input", "No recipients");
    }
    const outside = undeliverableRecipients(
      [...outgoing.to, ...outgoing.cc, ...outgoing.bcc],
      await this.sendPolicy(outgoing.accountId),
    );
    if (outside.length > 0) {
      throw new BackendError(
        "internal_only",
        `This account may only send to addresses on this server: ${outside.map((a) => a.email).join(", ")}`,
      );
    }
    const messageId = this.deliver(outgoing);
    const delay = options.sendAt
      ? Date.parse(options.sendAt) - Date.now()
      : useSettings.getState().undoSendSeconds * 1000;
    if (delay <= 0) return { submissionId: null, sendAt: new Date().toISOString(), pending: false };
    const id = `sub-${this.nextId++}`;
    const sendAt = new Date(Date.now() + delay).toISOString();
    const timer = window.setTimeout(() => {
      this.held.delete(id);
      this.emit({ type: "scheduled:changed" });
    }, delay);
    this.held.set(id, { messageId, draft: outgoing, sendAt, timer });
    this.emit({ type: "scheduled:changed" });
    return { submissionId: id, sendAt, pending: true };
  }

  async cancelSend(submissionId: string): Promise<DraftContent> {
    await wait(150);
    const entry = this.held.get(submissionId);
    if (!entry) throw new BackendError("too_late", "This mail is already on its way.");
    window.clearTimeout(entry.timer);
    this.held.delete(submissionId);
    const message = this.messages.find((m) => m.id === entry.messageId);
    if (message) {
      message.folderId = `${message.accountId}:drafts`;
      message.flags.draft = true;
      const draftKey = entry.draft.draftKey ?? `demo-${this.nextId++}@uwumail.example`;
      this.drafts.set(draftKey, { messageId: message.id, draft: { ...entry.draft, draftKey } });
    }
    this.emit({ type: "mail:changed", accountId: entry.draft.accountId });
    this.emit({ type: "scheduled:changed" });
    return this.openDraft(entry.messageId);
  }

  async scheduledSends(): Promise<ScheduledSend[]> {
    await wait(60);
    return [...this.held.entries()]
      .map(([id, entry]) => ({
        id,
        emailId: entry.messageId,
        sendAt: entry.sendAt,
        subject: entry.draft.subject,
        to: entry.draft.to,
      }))
      .sort((a, b) => a.sendAt.localeCompare(b.sendAt));
  }

  async maxSendDelay() {
    return 30 * 24 * 60 * 60;
  }

  async maxUploadSize() {
    return 50 * 1024 * 1024;
  }

  /** The demo has no server rules: the built-in list and the choice decide. */
  async trackerPolicy(): Promise<TrackerPolicy | null> {
    return null;
  }

  /**
   * The private mailbox plays an account limited to its own server with `?internal-only` in the
   * address (or `VITE_DEMO_INTERNAL_ONLY=1`); leni@ and kai@uwumail.example are on that server.
   */
  async sendPolicy(accountId?: string): Promise<SendPolicy> {
    const own = (accountId ?? DEMO_ACCOUNTS[0]?.id) === "acc-private";
    return own && demoInternalOnly()
      ? { internalOnly: true, internalDomains: ["uwumail.example", "mask.example"] }
      : OPEN_SEND_POLICY;
  }

  async saveDraft(draft: OutgoingMessage): Promise<DraftSaveResult> {
    await wait(350);
    const account = this.accounts.find((a) => a.id === draft.accountId);
    if (!account) throw new BackendError("not_found", "Account not found");
    const draftKey = draft.draftKey ?? `demo-${this.nextId++}@${account.email.split("@")[1] ?? "uwumail.example"}`;
    this.removeDraftMessage(draftKey);
    const original = draft.inReplyTo ? this.messages.find((m) => m.id === draft.inReplyTo) : undefined;
    const id = `msg-${this.nextId++}`;
    this.messages.push({
      id,
      threadId: original?.threadId ?? `thr-${id}`,
      accountId: account.id,
      folderId: `${account.id}:drafts`,
      from: this.senderOf(account, draft.fromEmail),
      to: draft.to,
      cc: draft.cc,
      bcc: draft.bcc,
      replyTo: [],
      subject: draft.subject,
      date: new Date().toISOString(),
      flags: { seen: true, flagged: false, answered: false, draft: true },
      snippet: draft.text.slice(0, 140),
      bodyHtml: draft.html,
      bodyText: draft.text,
      hasRemoteContent: false,
      attachments: draft.attachments.map((a, i) => ({
        id: `att-${id}-${i}`,
        filename: a.filename,
        mimeType: a.mimeType,
        size: a.size,
        inline: false,
      })),
    });
    this.drafts.set(draftKey, { messageId: id, draft: { ...draft, draftKey } });
    this.emit({ type: "mail:changed", accountId: account.id });
    return { draftKey, savedAt: new Date().toISOString(), emailId: id };
  }

  async deleteDraft(accountId: string, draftKey: string) {
    await wait(150);
    this.removeDraftMessage(draftKey);
    this.emit({ type: "mail:changed", accountId });
  }

  async openDraft(messageId: string): Promise<DraftContent> {
    await wait(200);
    const entry = [...this.drafts.values()].find((d) => d.messageId === messageId);
    const message = this.messages.find((m) => m.id === messageId);
    if (!message) throw new BackendError("not_found", "This draft no longer exists.");
    const draft = entry?.draft;
    return {
      accountId: message.accountId,
      fromEmail: draft?.fromEmail ?? null,
      draftKey: draft?.draftKey ?? null,
      to: message.to,
      cc: message.cc,
      bcc: draft?.bcc ?? [],
      subject: message.subject,
      html: message.bodyHtml ?? message.bodyText ?? "",
      inReplyTo: draft?.inReplyTo ?? null,
      attachments: draft?.attachments ?? [],
    };
  }

  private senderOf(account: Account, fromEmail?: string): Address {
    const identity = this.identities.find(
      (i) => i.accountId === account.id && i.email.toLowerCase() === fromEmail?.toLowerCase(),
    );
    return identity
      ? { name: identity.name || account.displayName, email: identity.email }
      : { name: account.displayName, email: account.email };
  }

  private removeDraftMessage(draftKey: string) {
    const entry = this.drafts.get(draftKey);
    if (!entry) return;
    this.messages = this.messages.filter((m) => m.id !== entry.messageId);
    this.drafts.delete(draftKey);
  }

  /** Files the mail into Sent and returns its id. */
  private deliver(outgoing: OutgoingMessage): string {
    const account = this.accounts.find((a) => a.id === outgoing.accountId);
    if (!account) throw new BackendError("not_found", "Account not found");
    if (outgoing.draftKey) this.removeDraftMessage(outgoing.draftKey);
    const original = outgoing.inReplyTo ? this.messages.find((m) => m.id === outgoing.inReplyTo) : undefined;
    const id = `msg-${this.nextId++}`;
    if (original) original.flags.answered = true;
    this.messages.push({
      id,
      threadId: original?.threadId ?? `thr-${id}`,
      accountId: account.id,
      folderId: `${account.id}:sent`,
      from: this.senderOf(account, outgoing.fromEmail),
      to: outgoing.to,
      cc: outgoing.cc,
      bcc: outgoing.bcc,
      replyTo: [],
      subject: outgoing.subject,
      date: new Date().toISOString(),
      flags: { seen: true, flagged: false, answered: false, draft: false },
      snippet: outgoing.text.slice(0, 140),
      bodyHtml: outgoing.html,
      bodyText: outgoing.text,
      hasRemoteContent: false,
      attachments: outgoing.attachments.map((a, i) => ({
        id: `att-${id}-${i}`,
        filename: a.filename,
        mimeType: a.mimeType,
        size: a.size,
        inline: false,
      })),
    });
    this.emit({ type: "mail:changed", accountId: account.id });
    return id;
  }

  async getAttachment(attachmentId: string): Promise<AttachmentContent> {
    await wait(250);
    const attachment = this.messages.flatMap((m) => m.attachments).find((a) => a.id === attachmentId);
    if (!attachment) throw new BackendError("not_found", "This attachment no longer exists.");
    let url = this.attachmentUrls.get(attachmentId);
    if (!url) {
      url = URL.createObjectURL(demoAttachmentBlob(attachment.filename, attachment.mimeType));
      this.attachmentUrls.set(attachmentId, url);
    }
    return {
      url,
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      size: attachment.size,
      dangerous: isDangerous(attachment.filename),
    };
  }

  async saveMessage(messageId: string) {
    const message = this.messages.find((m) => m.id === messageId);
    if (!message) throw new BackendError("not_found", "This message no longer exists.");
    const eml = [
      `From: ${message.from.name ?? ""} <${message.from.email}>`,
      `To: ${message.to.map((a) => a.email).join(", ")}`,
      `Subject: ${message.subject}`,
      `Date: ${new Date(message.date).toUTCString()}`,
      "Content-Type: text/html; charset=utf-8",
      "",
      message.bodyHtml ?? message.bodyText ?? "",
    ].join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([eml], { type: "message/rfc822" }));
    link.download = `${message.subject || "Mail"}.eml`;
    link.click();
    return true;
  }

  async saveAttachment(attachmentId: string) {
    const file = await this.getAttachment(attachmentId);
    const link = document.createElement("a");
    link.href = file.url;
    link.download = file.filename;
    link.click();
    return true;
  }

  /** Like the server's lookup: a contact's photo, a person's own picture here, then logos. */
  async getSenderPicture(email: string, lookup: SenderPictureLookup = {}): Promise<SenderPicture | null> {
    await wait(150);
    const address = email.trim().toLowerCase();
    for (const contact of this.addressBook.contacts()) {
      if (!contact.photo || !contact.emails.some((entry) => entry.address.toLowerCase() === address)) continue;
      const url = this.contactPhotoUrl(contact.photo);
      if (url) return { url, kind: "photo" };
    }
    const profile = this.profilePictureOf(address);
    if (profile) return { url: profile, kind: "photo" };
    return demoSenderPicture(address, lookup.local);
  }

  /** The picture people on the demo "server" show for themselves, the demo's own included. */
  private profilePictureOf(address: string): string | null {
    const own = this.accounts.some((account) => account.email.toLowerCase() === address);
    if (own) return this.profile.visibility !== "off" ? this.profile.url : null;
    return DEMO_PROFILE_PICTURES[address] ?? null;
  }

  /** The demo's own profile picture, kept in memory; it starts without one. */
  private profile: ProfilePicture = { url: null, visibility: "server", sendFace: false, updated: null };

  async profilePictureOptions(): Promise<ProfilePictureOptions | null> {
    return { maxSize: 10 * 1024 * 1024, mayBePublic: true };
  }

  async profilePicture(): Promise<ProfilePicture> {
    await wait(100);
    return { ...this.profile };
  }

  async setProfilePicture(picture: Blob | null): Promise<ProfilePicture> {
    await wait(300);
    const url = picture ? await blobToDataUrl(picture) : null;
    this.profile = { ...this.profile, url, updated: new Date().toISOString() };
    this.emit({ type: "profile:changed" });
    return { ...this.profile };
  }

  async updateProfilePicture(patch: ProfilePicturePatch): Promise<void> {
    await wait(120);
    this.profile = { ...this.profile, ...patch };
    this.emit({ type: "profile:changed" });
  }

  /** The demo's stand-in for the server's picture proxy knows the sample links and nothing else. */
  contactPhotoUrl(photo: string): string | null {
    const link = photo.trim();
    if (/^https:/i.test(link)) return DEMO_LINKED_PHOTOS[link] ?? null;
    return contactPhotoSource(link, null);
  }

  async companyLogo(email: string): Promise<Blob | null> {
    await wait(150);
    const picture = demoSenderPicture(email);
    return picture ? (await fetch(picture.url)).blob() : null;
  }

  async fetchMailImage(): Promise<Blob | null> {
    // The demo's images are embedded; remote ones can only be read where their server allows it.
    return null;
  }

  imageProxy() {
    // The demo's stand-in for the server "fetches" the sample mail's pictures; every other address
    // stays as it is and blocked, like one the server can't take.
    return (url: string) => DEMO_REMOTE_PICTURES[url.trim()]?.url ?? url;
  }

  /** Sizes the way the server tells them: each after its own moment, a dead host after a short wait. */
  imageSizes(): ImageSizeProbe {
    return async (urls, onSize, signal) => {
      await Promise.all(
        urls.map(async (url) => {
          const known = DEMO_REMOTE_PICTURES[url];
          await wait(known?.delay ?? 600);
          if (signal.aborted) return;
          onSize(
            known?.url
              ? { url, width: known.width, height: known.height, failed: false }
              : { url, width: null, height: null, failed: true },
          );
        }),
      );
    };
  }

  /** Made-up text for the sample pictures, as the server's OCR would read it. */
  async imageText(emailId: string, remote: boolean): Promise<ImageTextResult> {
    await wait(400);
    const message = this.messages.find((m) => m.id === emailId);
    if (!message) throw new BackendError("not_found", "That mail is gone.");
    const german = lang() === "de";
    const images: ImageText[] = message.attachments
      .filter((attachment) => attachment.mimeType.startsWith("image/"))
      .map((attachment) => ({
        source: attachment.contentId ? `cid:${attachment.contentId}` : `blob:${attachment.id}`,
        text: german
          ? "CHILL VIBES\nPremiere: Freitag, 9. Oktober 2026, 20:00 Uhr\nKino am Hafen"
          : "CHILL VIBES\nPremiere: Friday, 9 October 2026, 8 pm\nHarbour Cinema",
        width: 1280,
        height: 720,
      }));
    if (remote && message.bodyHtml?.includes("cdn.pixelparts.example/keycaps.jpg")) {
      images.push({
        source: "https://cdn.pixelparts.example/keycaps.jpg",
        text: german
          ? "Bubblegum-Set · Lieferung Donnerstag, 1. Oktober"
          : "Bubblegum set · Delivery Thursday, 1 October",
        width: 960,
        height: 540,
      });
    }
    // The appointment mails' poster (demo-dates), an embedded picture.
    const poster = DEMO_IMAGE_TEXT.get(emailId);
    if (poster) images.push({ source: "cid:poster@kaffeekuchen.example", text: poster, width: 420, height: 560 });
    return { emailId, unavailable: false, images, skipped: 0 };
  }

  async companyDomain(email: string) {
    // Good enough for made-up addresses; the real engine uses the public suffix list.
    const labels = (email.split("@")[1] ?? "").toLowerCase().split(".").filter(Boolean);
    const domain = labels.slice(-2).join(".");
    return labels.length < 2 || DEMO_FREEMAIL.has(domain) ? null : domain;
  }

  private calendar = new DemoCalendar(
    lang(),
    DEMO_ACCOUNTS[0]!.id,
    () => this.emit({ type: "calendar:changed" }),
    undefined,
    () => this.addressBook.contacts(),
  );

  async birthdayImportAvailable() {
    return true;
  }

  async scanBirthdays(): Promise<BirthdayScan> {
    await wait(250);
    return { candidates: this.calendar.scanBirthdays(), truncated: false };
  }

  async importBirthdays(entries: BirthdayImportEntry[]): Promise<BirthdayImportResult> {
    await wait(300);
    const found = new Map(this.calendar.scanBirthdays().map((candidate) => [candidate.eventId, candidate]));
    const result: BirthdayImportResult = { imported: [], failed: [] };
    for (const entry of entries) {
      const candidate = found.get(entry.eventId);
      if (!candidate) {
        result.failed.push({ eventId: entry.eventId, reason: "notFound" });
        continue;
      }
      try {
        let contactId: string;
        let created = false;
        if ("contactId" in entry) {
          this.addressBook.setBirthday(entry.contactId, candidate.birthday, entry.overwrite === true);
          contactId = entry.contactId;
        } else {
          contactId = this.addressBook.createNamed(entry.newContactName, candidate.birthday);
          created = true;
        }
        // Like the server: an event of a calendar that is only read stays where it is.
        if (candidate.mayDeleteEvent) this.calendar.removeEvent(entry.eventId);
        result.imported.push({ eventId: entry.eventId, contactId, created, eventDeleted: candidate.mayDeleteEvent });
      } catch (error) {
        result.failed.push({ eventId: entry.eventId, reason: error instanceof Error ? error.message : String(error) });
      }
    }
    return result;
  }

  async calendarsAvailable() {
    return true;
  }

  async calendars() {
    await wait(80);
    return this.calendar.calendars();
  }

  async createCalendar(input: { name: string; color: string | null }) {
    await wait(120);
    return this.calendar.createCalendar(input);
  }

  async updateCalendar(id: string, patch: { name?: string; color?: string | null; isVisible?: boolean }) {
    await wait(60);
    this.calendar.updateCalendar(id, patch);
  }

  async deleteCalendar(id: string) {
    await wait(120);
    this.calendar.deleteCalendar(id);
  }

  async setDefaultCalendar(id: string) {
    await wait(60);
    this.calendar.setDefaultCalendar(id);
  }

  /** The demo keeps every time in the viewer's zone, so there is nothing to convert. */
  async respondToInvitation(eventId: string, _participantKey: string, status: ParticipationStatus) {
    await wait(200);
    this.calendar.respond(eventId, status);
  }

  /** The demo's .ics parts say what they are in their names: an answer, a cancellation or an invitation. */
  async mailInvitation(messageId: string): Promise<MailScheduling | null> {
    await wait(120);
    const message = this.messages.find((m) => m.id === messageId);
    const part = message?.attachments.find((a) => a.mimeType.startsWith("text/calendar"));
    if (!message || !part) return null;
    if (/reply/i.test(part.filename)) return this.calendar.reply(message.from.email);
    return this.calendar.invitation(/cancel/i.test(part.filename) ? "cancel" : "request", message.from.email);
  }

  async shareCalendar(calendarId: string, personId: string, level: ShareLevel | null) {
    await wait(150);
    this.calendar.share(calendarId, personId, level);
  }

  async calendarEvents(from: string, to: string) {
    await wait(120);
    return this.calendar.occurrences(from, to);
  }

  async createEvent(input: EventInput) {
    await wait(150);
    return this.calendar.createEvent(input);
  }

  async updateEvent(eventId: string, input: EventInput, occurrenceStart?: string) {
    await wait(150);
    this.calendar.updateEvent(eventId, input, occurrenceStart);
  }

  async deleteEvent(occurrenceId: string, scope: EventDeleteScope) {
    await wait(120);
    this.calendar.deleteEvent(occurrenceId, scope);
  }

  private addressBook = new DemoContacts(lang(), DEMO_ACCOUNTS[0]!.id, () => this.emit({ type: "contacts:changed" }));

  async contactsAvailable() {
    return true;
  }

  async addressBooks() {
    await wait(60);
    return this.addressBook.addressBooks();
  }

  async createAddressBook(name: string) {
    await wait(120);
    return this.addressBook.createAddressBook(name);
  }

  async renameAddressBook(id: string, name: string) {
    await wait(60);
    this.addressBook.renameAddressBook(id, name);
  }

  async deleteAddressBook(id: string) {
    await wait(120);
    this.addressBook.deleteAddressBook(id);
  }

  async setDefaultAddressBook(id: string) {
    await wait(60);
    this.addressBook.setDefaultAddressBook(id);
  }

  async contacts() {
    await wait(100);
    return this.addressBook.contacts();
  }

  async createContact(input: ContactInput) {
    await wait(150);
    return this.addressBook.createContact(input);
  }

  async updateContact(id: string, input: ContactInput) {
    await wait(150);
    this.addressBook.updateContact(id, input);
  }

  async deleteContact(id: string) {
    await wait(120);
    this.entries.contactGone(id);
    this.addressBook.deleteContact(id);
  }

  private entries = new DemoEntries(lang(), this.addressBook, () => this.emit({ type: "contacts:changed" }));

  async prmSupport() {
    return { available: true, calendars: true, channels: true };
  }

  private prm2 = new DemoPrm2(lang(), this.addressBook, this.entries, () => this.emit({ type: "contacts:changed" }));

  async openContactEntries() {
    await wait(60);
    return this.entries.open();
  }
  async prmChannels() {
    await wait(60);
    return this.prm2.list();
  }
  async createPrmChannel(input: PrmChannelInput) {
    await wait(120);
    return this.prm2.create(input);
  }
  async updatePrmChannel(id: string, patch: Partial<PrmChannelInput>) {
    await wait(80);
    this.prm2.update(id, patch);
  }
  async rotatePrmToken(id: string) {
    await wait(80);
    return this.prm2.rotate(id);
  }
  async deletePrmChannel(id: string) {
    await wait(100);
    this.prm2.remove(id);
  }
  async prmHandles(filter: { unassigned?: boolean; contactId?: string; channelId?: string }) {
    await wait(60);
    return this.prm2.handlesWhere(filter);
  }
  async updatePrmHandle(id: string, patch: { contactId?: string | null; ignored?: boolean }) {
    await wait(80);
    this.prm2.updateHandle(id, patch);
  }
  async prmMessages(filter: PrmMessageFilter, limit?: number) {
    await wait(60);
    return this.prm2.messagesWhere(filter, limit);
  }
  async prmSignals(contactId: string, after?: string) {
    await wait(60);
    return this.prm2.signals(contactId, after);
  }
  async prmCheckIn(contactIds: string[], channelId?: string) {
    await wait(80);
    this.prm2.checkIn(contactIds, channelId);
  }
  async prmSuggestions() {
    await wait(60);
    return this.prm2.openSuggestions();
  }
  async decidePrmSuggestion(id: string, state: PrmSuggestionDecision, accept?: PrmSuggestionAccept) {
    await wait(60);
    if (state === "accepted") this.applySuggestion(this.prm2.suggestion(id), accept ?? {});
    this.prm2.decide(id, state);
  }

  /** What the server does on accept (PrmSuggestion/set, docs/jmap-prm-channels.md). */
  private applySuggestion(suggestion: PrmSuggestion, accept: PrmSuggestionAccept) {
    const { payload, contactId } = suggestion;
    const paid = payload.amount as Money;
    const debt = (id: string) => {
      const found = this.entries.open().find((e) => e.id === id && e.kind === "debt");
      if (!found || found.kind !== "debt") throw new BackendError("invalid_input", "That debt is gone.");
      return found;
    };
    if (suggestion.kind === "payment" && "action" in accept) {
      if (accept.action === "settle") {
        const d = debt(accept.debtId);
        this.entries.update(d, { ...d, settled: true });
      } else if (accept.action === "subtract") {
        const d = debt(accept.debtId);
        const rest = subtractAmount(d.amount.amount, paid.amount);
        if (rest.startsWith("-") || rest === "0") this.entries.update(d, { ...d, settled: true });
        else {
          this.entries.update(d, { ...d, amount: { ...d.amount, amount: rest } });
          this.entries.create({ ...d, amount: paid, settled: true, date: demoDay() });
        }
      } else if (accept.action === "create") {
        const card = accept.contactId ?? contactId;
        if (!card) throw new BackendError("invalid_input", "Pick a contact.");
        const note = typeof payload.note === "string" ? payload.note : "";
        this.entries.create({
          kind: "debt",
          contactIds: [card],
          title: accept.title ?? (note || "–"),
          text: null,
          date: demoDay(),
          direction: payload.direction === "out" ? "owesMe" : "iOwe",
          amount: paid,
          settled: false,
        });
      }
    } else if (suggestion.kind === "rhythm" && contactId && typeof payload.days === "number") {
      this.addressBook.updatePrivate(contactId, { stayInTouchDays: payload.days });
    } else if (suggestion.kind === "howWas") {
      const ids = Array.isArray(payload.contactIds) ? (payload.contactIds as string[]) : [];
      const text = "text" in accept && accept.text ? accept.text : null;
      this.entries.create({
        kind: "activity",
        contactIds: ids,
        title: String(payload.title ?? ""),
        text,
        date: String(payload.date ?? demoDay()),
      } as ContactEntryInput);
    } else if (typeof payload.entry === "object" && payload.entry !== null) {
      this.entries.create(payload.entry as ContactEntryInput);
    }
  }
  async prmCapture(text: string, contactIds: string[]) {
    await wait(300);
    return this.prm2.capture(text, contactIds);
  }
  async prmCheatSheet(contactId: string) {
    await wait(40);
    return this.prm2.cheatSheet(contactId);
  }
  async prmPhotoSources() {
    await wait(60);
    return this.prm2.photoSources();
  }
  async createPrmPhotoSource(input: PrmPhotoSourceInput) {
    await wait(120);
    this.prm2.addPhotoSource(input);
  }
  async deletePrmPhotoSource(id: string) {
    await wait(80);
    this.prm2.removePhotoSource(id);
  }
  async testPrmPhotoSource(id: string) {
    await wait(300);
    return this.prm2.testPhotoSource(id);
  }

  async updateContactPrivate(id: string, patch: Parameters<Backend["updateContactPrivate"]>[1]) {
    await wait(80);
    this.addressBook.updatePrivate(id, patch);
  }

  async contactEntries(contactId: string) {
    await wait(80);
    return this.entries.of(contactId);
  }

  async createContactEntry(input: ContactEntryInput) {
    await wait(120);
    return this.entries.create(input);
  }

  async updateContactEntry(before: ContactEntry, input: ContactEntryInput) {
    await wait(120);
    this.entries.update(before, input);
  }

  async deleteContactEntry(id: string) {
    await wait(100);
    this.entries.delete(id);
  }

  /** Mail to or from the contact's addresses, newest first, without junk and trash. */
  async contactMails(contactId: string, position: number) {
    await wait(100);
    const contact = this.addressBook.contacts().find((c) => c.id === contactId);
    const addresses = new Set(contact?.emails.map((e) => e.address.toLowerCase()) ?? []);
    const mails = this.messages
      .filter((m) => !/:(junk|trash)$/.test(m.folderId))
      .filter((m) => [m.from, ...m.to, ...m.cc].some((a) => addresses.has(a.email.toLowerCase())))
      .sort((a, b) => b.date.localeCompare(a.date));
    const page = mails.slice(position, position + 50);
    return {
      mails: page.map((m) => ({
        id: m.id,
        threadId: m.threadId,
        subject: m.subject,
        from: m.from,
        preview: m.snippet,
        date: m.date,
      })),
      next: position + 50 < mails.length ? position + 50 : null,
    };
  }

  contactVcardUrl() {
    // shortcut: the demo has no vCard blobs, so the menu hides the export.
    return null;
  }

  /** Only the demo's JMAP mailbox plays a server with mail rules; its script starts with examples. */
  private sieveScripts = new Map<string, { script: string; active: boolean }>([
    [DEMO_ACCOUNTS[0]!.id, { script: rulesToSieve(demoRules(lang(), DEMO_ACCOUNTS[0]!.id)), active: true }],
  ]);

  private rulesAccount(accountId?: string) {
    const account = accountId ? this.accounts.find((a) => a.id === accountId) : this.accounts[0];
    if (account?.protocol !== "jmap") throw new BackendError("not_supported", "This mailbox has no mail rules.");
    return account.id;
  }

  async mailRulesAvailable(accountId?: string) {
    return this.accounts.some((a) => a.protocol === "jmap" && (!accountId || a.id === accountId));
  }

  async mailRules(accountId?: string) {
    await wait(150);
    return structuredClone(this.sieveScripts.get(this.rulesAccount(accountId)) ?? { script: null, active: false });
  }

  async validateMailRules(script: string) {
    await wait(120);
    return demoSieveProblem(script);
  }

  async saveMailRules(script: string, accountId?: string) {
    await wait(200);
    const problem = demoSieveProblem(script);
    if (problem) throw new BackendError("invalid_input", problem);
    this.sieveScripts.set(this.rulesAccount(accountId), { script, active: true });
  }

  private masked = new DemoMasked(lang(), () => this.emit({ type: "masked:changed" }));

  async maskedOptions() {
    return this.masked.options();
  }

  private newParcels() {
    return new DemoShipments(
      lang(),
      this.messages.find((m) => m.from.email === "orders@pixelparts.example" && m.subject.includes("📦"))?.id ?? null,
      () => this.emit({ type: "shipments:changed" }),
    );
  }

  private parcels = this.newParcels();

  private receiptStore = new DemoReceipts(
    lang(),
    this.messages.find((m) => m.from.email === "orders@pixelparts.example" && m.subject.includes("📦"))?.id ?? null,
    () => {
      this.emit({ type: "receipts:changed" });
      // The parcels list their receipts.
      this.emit({ type: "shipments:changed" });
    },
  );

  /** Like the server: the account's switch in its settings, on unless it says "off". */
  private parcelsOn() {
    return this.userSettings.values.shipments !== "off";
  }

  async shipmentsSupport() {
    const enabled = this.parcelsOn();
    return { offered: true, enabled, lookupCarriers: enabled ? DEMO_LOOKUP_CARRIERS : [], detect: true };
  }

  async setShipmentsEnabled(on: boolean) {
    // Off deletes what was found; back on, the mails are read again.
    // Receipts stay: business receipts must not vanish by a setting.
    if (on && !this.parcelsOn()) this.parcels = this.newParcels();
    await this.saveUserSettings({ shipments: on ? "on" : "off" });
    this.emit({ type: "accounts:changed" });
  }

  async shipments(hidden = false) {
    await wait(120);
    if (!this.parcelsOn()) return [];
    return this.parcels.list(hidden).map((s) => ({ ...s, receipts: this.receiptStore.forShipment(s.id) }));
  }

  async createShipment(input: ShipmentInput) {
    await wait(200);
    return this.parcels.create(input);
  }

  async updateShipment(id: string, patch: ShipmentPatch) {
    await wait(100);
    this.parcels.update(id, patch);
  }

  async receiptsSupport() {
    return {
      enabled: this.parcelsOn(),
      graceDays: DEMO_GRACE_DAYS,
      retentionYears: 10,
      exportFormats: ["csv" as const, "zip" as const],
    };
  }

  async receipts(filter: ReceiptFilter) {
    await wait(120);
    return { receipts: this.parcelsOn() ? this.receiptStore.list(filter) : [], complete: true };
  }

  async updateReceipt(id: string, patch: ReceiptPatch) {
    await wait(100);
    this.receiptStore.update(id, patch);
  }

  async deleteReceipt(id: string) {
    await wait(150);
    return this.receiptStore.destroy(id);
  }

  receiptDocumentUrl(document: ReceiptDocument) {
    return this.receiptStore.documentUrl(document);
  }

  async exportReceipts(input: ReceiptExportInput) {
    await wait(500);
    return this.receiptStore.export(input);
  }

  mailThreadId(emailId: string) {
    return `m:${emailId}`;
  }

  private spaceStore = new DemoSpace(lang(), () => this.emit({ type: "space:changed" }));

  async spaceSupport() {
    return {
      maxTextChars: 100_000,
      maxTitleChars: 1000,
      maxTags: 50,
      maxTagChars: 64,
      maxPhotos: 20,
      maxPhotoBytes: 15 * 1024 * 1024,
      maxLinks: 50,
      linkTypes: ["contact", "email", "event", "document"] satisfies SpaceLinkType[],
    };
  }

  async spaceCapture(text: string) {
    await wait(80);
    const id = this.spaceStore.capture(text);
    // Like the server: the AI sorts it unless `space.ai` is off.
    if (this.userSettings.values["space.ai"] !== false) this.spaceStore.process([id]);
    return id;
  }

  async processSpaceNotes(ids: string[]) {
    await wait(60);
    return this.spaceStore.process(ids);
  }

  async undoSpaceNote(id: string) {
    await wait(60);
    this.spaceStore.undo(id);
  }

  async spaceNotes(filter: SpaceNoteFilter) {
    await wait(60);
    return this.spaceStore.listNotes(filter);
  }

  async saveSpaceNote(id: string | null, input: SpaceNoteInput) {
    return this.spaceStore.saveNote(id, input);
  }

  async removeSpaceNote(id: string) {
    this.spaceStore.removeNote(id);
  }

  async journal(filter: JournalFilter) {
    await wait(60);
    return this.spaceStore.listJournal(filter);
  }

  async startYearReview(years: number[]) {
    await wait(120);
    return this.spaceStore.startReview(years);
  }

  async saveJournal(id: string | null, input: JournalInput) {
    return this.spaceStore.saveJournal(id, input);
  }

  async removeJournal(id: string) {
    this.spaceStore.removeJournal(id);
  }

  async spaceTasks(filter: { done?: boolean }) {
    await wait(60);
    return this.spaceStore.listTasks(filter);
  }

  async saveSpaceTask(id: string | null, input: SpaceTaskInput) {
    return this.spaceStore.saveTask(id, input);
  }

  async removeSpaceTask(id: string) {
    this.spaceStore.removeTask(id);
  }

  async moveSpaceTasksToTomorrow(ids: string[] | null) {
    await wait(60);
    return this.spaceStore.moveToTomorrow(ids);
  }

  async spacePrompt(date: string, language: string) {
    const choice = this.userSettings.values["space.journal.prompts"];
    return choice === "off" ? null : this.spaceStore.prompt(date, language);
  }

  async uploadSpacePhoto(file: Blob) {
    await wait(200);
    return this.spaceStore.addPhoto(file);
  }

  spacePhotoUrl(blobId: string) {
    return this.spaceStore.photoUrl(blobId);
  }

  async spaceLinkInfo(links: SpaceLink[]): Promise<SpaceLinkInfo[]> {
    const contacts = this.addressBook.contacts();
    return links.map((link) => {
      if (link.type === "contact")
        return { ...link, title: contacts.find((c) => c.id === link.id)?.displayName ?? null };
      if (link.type === "email") {
        const message = this.messages.find((m) => m.id === link.id);
        return { ...link, title: message?.subject ?? null };
      }
      if (link.type === "event") {
        const event = this.calendar.event(link.id);
        return { ...link, title: event?.title ?? null, start: event?.start };
      }
      return { ...link, title: link.id };
    });
  }

  async spaceLinksFor(link: SpaceLink) {
    await wait(60);
    return this.spaceStore.linksFor(link);
  }

  private newsStore = new DemoNews(lang(), () => this.emit({ type: "news:changed" }));

  async newsSupport() {
    return {
      maxSources: 500,
      maxCollections: 200,
      retentionDays: [7, 14, 30, 60, 90, 180, 365],
      defaultRetentionDays: 90,
    };
  }

  async newsSources() {
    await wait(80);
    return this.newsStore.listSources();
  }

  async newsCollections() {
    return this.newsStore.listCollections();
  }

  async newsItems(filter: NewsFilter, position: number) {
    await wait(120);
    return this.newsStore.query(filter, position);
  }

  async newsCount(filter: NewsFilter) {
    return this.newsStore.query(filter, 0).total;
  }

  async newsContent(id: string) {
    await wait(60);
    return this.newsStore.content(id);
  }

  async setNewsItems(ids: string[], patch: { isRead?: boolean; isStarred?: boolean }) {
    this.newsStore.set(ids, patch);
  }

  async markAllNewsRead(scope: { sourceId?: string; collectionId?: string }) {
    return this.newsStore.markAllRead(scope);
  }

  async addNewsSource(input: NewsSourceInput) {
    await wait(400);
    return this.newsStore.add(input);
  }

  async updateNewsSource(id: string, patch: NewsSourcePatch) {
    this.newsStore.update(id, patch);
  }

  async removeNewsSource(id: string) {
    this.newsStore.remove(id);
  }

  async saveNewsCollection(id: string | null, input: NewsCollectionInput) {
    return this.newsStore.saveCollection(id, input);
  }

  async removeNewsCollection(id: string) {
    this.newsStore.removeCollection(id);
  }

  async suggestNewsSources(emailId: string) {
    const message = this.messages.find((m) => m.id === emailId);
    if (!message) throw new BackendError("not_found", "The mail is gone.");
    return this.newsStore.suggest(message.from.email);
  }

  async importNewsOpml(file: Blob) {
    const urls = [...(await file.text()).matchAll(/xmlUrl="([^"]+)"/g)].map((m) => m[1]!);
    let created = 0;
    for (const url of urls) {
      try {
        if ("id" in this.newsStore.add({ kind: "feed", url })) created += 1;
      } catch {
        // Already there: skipped, like the server does.
      }
    }
    return { created, skipped: urls.length - created };
  }

  async exportNewsOpml() {
    return this.newsStore.opml();
  }

  async deleteShipment(id: string, ignoreSenders = false) {
    await wait(100);
    this.parcels.remove(id, ignoreSenders);
  }

  async ignoredSenders() {
    await wait(80);
    return this.parcels.ignoredSenders();
  }

  async removeIgnoredSenders(ids: string[]) {
    await wait(80);
    this.parcels.removeIgnored(ids);
  }

  async refreshShipment(id: string) {
    await wait(400);
    return this.parcels.refresh(id);
  }

  async detectShipment(emailId: string, learnSender: boolean) {
    await wait(500);
    const message = this.messages.find((m) => m.id === emailId);
    if (!message) throw new BackendError("not_found", emailId);
    const text = [message.subject, message.bodyText ?? "", (message.bodyHtml ?? "").replace(/<[^>]*>/g, " ")].join(
      "\n",
    );
    return this.parcels.detect(
      {
        id: emailId,
        text,
        sender: message.from.email.toLowerCase(),
        merchant: message.from.name || message.from.email,
      },
      learnSender,
    );
  }

  async undoDetectShipment(emailId: string, forgetSender: boolean) {
    await wait(150);
    this.parcels.undo(emailId, forgetSender);
  }

  async learnedSenders() {
    await wait(80);
    return this.parcels.learnedSenders();
  }

  async removeLearnedSenders(ids: string[]) {
    await wait(80);
    this.parcels.removeLearned(ids);
  }

  private backupStore = sampleBackupMails(lang());
  /** The demo reads one more backup per search, until all seven are read. */
  private backupsRead = 4;

  async backupsAvailable() {
    return true;
  }

  async searchBackups(query: BackupQuery) {
    await wait(300);
    this.backupsRead = Math.min(this.backupsRead + 1, 7);
    return searchDemoBackups(this.backupStore, query, { done: this.backupsRead, total: 7 });
  }

  async backupMails(ids: string[]) {
    await wait(250);
    return this.backupStore.filter((mail) => ids.includes(mail.id)).map((mail) => structuredClone(mail));
  }

  async restoreFromBackups(ids: string[]): Promise<BackupRestoreResult> {
    await wait(400);
    const result: BackupRestoreResult = { restored: {}, alreadyThere: [], notRestored: {} };
    const account = this.accounts[0]!;
    for (const id of ids) {
      const mail = this.backupStore.find((entry) => entry.id === id);
      if (!mail) {
        result.notRestored[id] = "notFound";
        continue;
      }
      if (mail.inMailbox) {
        result.alreadyThere.push(id);
        continue;
      }
      const name = `Restored ${mail.snapshots.at(-1)?.slice(0, 10) ?? ""}`;
      let folder = this.folders.find((f) => f.accountId === account.id && f.parentId === null && f.name === name);
      if (!folder) {
        folder = {
          id: `${account.id}:f${this.nextId++}`,
          accountId: account.id,
          name,
          path: name,
          role: null,
          parentId: null,
          selectable: true,
          unread: 0,
          total: 0,
          rights: ALL_RIGHTS,
        };
        this.folders.push(folder);
      }
      const messageId = `msg-${this.nextId++}`;
      this.messages.push({
        id: messageId,
        threadId: `thr-${messageId}`,
        accountId: account.id,
        folderId: folder.id,
        from: mail.from[0] ?? { email: "" },
        to: mail.to,
        cc: [],
        bcc: [],
        replyTo: [],
        subject: mail.subject,
        date: mail.receivedAt,
        flags: { seen: false, flagged: false, answered: false, draft: false },
        snippet: mail.text.slice(0, 140),
        bodyHtml: textToHtml(mail.text),
        bodyText: mail.text,
        hasRemoteContent: false,
        attachments: [],
      });
      mail.inMailbox = true;
      result.restored[id] = folder.id;
    }
    if (Object.keys(result.restored).length > 0) this.emit({ type: "mail:changed", accountId: account.id });
    return result;
  }

  private uwudocsLink: UwuDocsStatus = {
    connected: false,
    url: null,
    autoReceipts: false,
    lastError: null,
    lastSentAt: null,
  };

  async uwudocs() {
    await wait(60);
    return { ...this.uwudocsLink };
  }

  async setUwuDocs(patch: UwuDocsPatch) {
    await wait(120);
    if (patch.disconnect) {
      this.uwudocsLink = { connected: false, url: null, autoReceipts: false, lastError: null, lastSentAt: null };
      return { ...this.uwudocsLink };
    }
    if (patch.code !== undefined) {
      const code = patch.code.trim();
      if (!code.startsWith("uwudocs1:"))
        throw new BackendError("invalid_input", "Das ist kein Verbindungscode von UwUDocs.");
      // The demo only takes the address from the code; the real server also checks the keys.
      let url = "https://docs.example.com";
      try {
        const json = JSON.parse(atob(code.slice(9).replaceAll("-", "+").replaceAll("_", "/"))) as { url?: unknown };
        if (typeof json.url === "string") url = json.url;
      } catch {
        // A made-up code still connects in the demo.
      }
      this.uwudocsLink = { ...this.uwudocsLink, connected: true, url };
    }
    if (!this.uwudocsLink.connected) throw new BackendError("invalid_input", "Nicht mit UwUDocs verbunden.");
    if (patch.url) this.uwudocsLink.url = patch.url;
    if (patch.autoReceipts !== undefined) this.uwudocsLink.autoReceipts = patch.autoReceipts;
    return { ...this.uwudocsLink };
  }

  async sendToUwuDocs() {
    await wait(300);
    if (!this.uwudocsLink.connected) throw new BackendError("invalid_input", "Nicht mit UwUDocs verbunden.");
    this.uwudocsLink.lastSentAt = new Date().toISOString();
  }

  private approvalStore = new DemoApprovals(lang(), () => this.emit({ type: "approvals:changed" }));

  async mcpOptions() {
    return { enabled: true, approvalTtlSecs: 86_400 };
  }

  async approvals(ids?: string[]) {
    await wait(80);
    return this.approvalStore.all(ids);
  }

  async pendingApprovals() {
    await wait(60);
    return this.approvalStore.pending();
  }

  async decideApproval(id: string, decision: "approved" | "declined") {
    await wait(200);
    return this.approvalStore.decide(id, decision);
  }

  /** The demo has no server that reads codes; `pnpm dev` with `?demoCodes` shows sample ones. */
  async verificationCodes() {
    return null;
  }

  async maskedAddresses() {
    await wait(150);
    return this.masked.addresses();
  }

  async createMaskedAddress(input: MaskedAddressInput) {
    await wait(200);
    return this.masked.create(input);
  }

  async updateMaskedAddress(id: string, patch: MaskedAddressPatch) {
    await wait(120);
    this.masked.update(id, patch);
  }

  /** The AI assistant, played with made-up answers. */
  private assist = new DemoAssist(
    lang(),
    () => this.messages,
    (mail) => {
      this.emit({ type: "assist:changed" });
      if (mail) for (const account of this.accounts) this.emit({ type: "mail:changed", accountId: account.id });
    },
  );

  async assistOptions() {
    return this.assist.options();
  }

  async assistFeatures() {
    return this.assist.options().features;
  }

  async assistProviders() {
    await wait(80);
    return this.assist.listProviders();
  }

  async createAssistProvider(input: AssistProviderInput) {
    await wait(150);
    return this.assist.createProvider(input);
  }

  async updateAssistProvider(id: string, patch: AssistProviderInput) {
    await wait(120);
    this.assist.updateProvider(id, patch);
  }

  async deleteAssistProvider(id: string) {
    await wait(100);
    this.assist.deleteProvider(id);
  }

  async assistModels(providerId: string) {
    await wait(400);
    return this.assist.models(providerId);
  }

  async chatgptLogin(providerId: string) {
    await wait(300);
    return this.assist.chatgptLogin(providerId);
  }

  async chatgptPoll(providerId: string) {
    await wait(120);
    return this.assist.chatgptPoll(providerId);
  }

  async assistSettings() {
    await wait(60);
    return this.assist.getSettings();
  }

  async updateAssistSettings(patch: AssistSettingsPatch) {
    await wait(100);
    this.assist.updateSettings(patch);
  }

  async assistCompose(request: AssistComposeRequest, handlers?: AssistStreamHandlers) {
    return this.assist.compose(request, handlers);
  }

  async assistSummarize(request: AssistSummarizeRequest, handlers?: AssistStreamHandlers) {
    return this.assist.summarize(request, handlers);
  }

  async assistSpamCheck(emailId: string) {
    return this.assist.spamCheck(emailId);
  }

  async extractEvents(emailId: string, _includeImages: boolean) {
    return this.assist.extractEvents(emailId);
  }

  async assistEstimate(request: AssistEstimateRequest, currency?: string) {
    await wait(60);
    return this.assist.estimate(request, currency);
  }

  async assistUsage(days = 30, currency?: string) {
    await wait(80);
    return this.assist.usageReport(Math.min(90, Math.max(1, days)), currency);
  }

  async assistLabels() {
    await wait(60);
    // Counted like the server counts a label: the own mail with it, trash and junk left out.
    const counted = this.messages.filter(
      (message) => !this.isShared(message) && !["trash", "junk"].includes(this.roleOf(message) ?? ""),
    );
    return this.assist.listLabels().map((label) => {
      const withIt = counted.filter((message) => message.keywords?.includes(label.keyword));
      return {
        ...label,
        totalEmails: withIt.length,
        unreadEmails: withIt.filter((message) => !message.flags.seen).length,
      };
    });
  }

  async suggestLabels(emailId: string) {
    return this.assist.suggest(emailId);
  }

  async labelSettings() {
    await wait(40);
    return this.assist.getLabelSettings();
  }

  async updateLabelSettings(patch: Partial<LabelSettings>) {
    await wait(60);
    this.assist.updateLabelSettings(patch);
  }

  async createAssistLabel(input: AssistLabelInput) {
    await wait(120);
    return this.assist.createLabel(input);
  }

  async updateAssistLabel(id: string, patch: AssistLabelPatch) {
    await wait(100);
    this.assist.updateLabel(id, patch);
  }

  async deleteAssistLabel(id: string) {
    await wait(100);
    this.assist.deleteLabel(id);
  }

  async restoreBaseLabel(base: LabelBase, auto?: boolean) {
    await wait(100);
    return this.assist.restoreBaseLabel(base, auto);
  }

  async checkLabelOverlap(name: string, description: string, id?: string) {
    await wait(40);
    return this.assist.checkOverlap(name, description, id);
  }

  async assistLabelLog(emailIds: string[] | null, limit = 100) {
    await wait(60);
    return this.assist.labelLog(emailIds, limit);
  }

  async undoAssistLabels(logIds: string[]) {
    await wait(100);
    this.assist.undo(logIds);
  }

  async recentInboxIds(limit: number) {
    await wait(40);
    const own = this.accounts[0]?.id;
    return this.messages
      .filter((message) => message.folderId === `${own}:inbox`)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, limit)
      .map((message) => message.id);
  }

  async applyAssistLabels(emailIds: string[]) {
    return this.assist.apply(emailIds);
  }

  async searchContacts(query: string): Promise<Contact[]> {
    const q = query.trim().toLowerCase();
    const counts = new Map<string, Contact>();
    for (const message of this.messages) {
      for (const address of [message.from, ...message.to, ...message.cc]) {
        if (this.accounts.some((a) => a.email === address.email)) continue;
        const key = address.email.toLowerCase();
        const existing = counts.get(key);
        if (existing) existing.timesContacted += 1;
        else counts.set(key, { name: address.name, email: address.email, timesContacted: 1, lastUsed: message.date });
      }
    }
    const fromHistory = [...counts.values()]
      .filter((c) => !q || c.email.toLowerCase().includes(q) || c.name?.toLowerCase().includes(q))
      .sort((a, b) => b.timesContacted - a.timesContacted);
    // The address books first, as the server's search puts them.
    const fromBooks = this.addressBook.search(q);
    const known = new Set(fromBooks.map((c) => c.email.toLowerCase()));
    return [...fromBooks, ...fromHistory.filter((c) => !known.has(c.email.toLowerCase()))].slice(0, 8);
  }

  async takeMailto(): Promise<MailtoDraft | null> {
    // Try it in the browser: open the demo with ?mailto=mailto:someone@example.com
    const link = new URLSearchParams(window.location.search).get("mailto");
    if (!link?.toLowerCase().startsWith("mailto:") || this.mailtoTaken) return null;
    this.mailtoTaken = true;
    const [recipients = "", query = ""] = link.slice(7).split("?");
    const params = new URLSearchParams(query);
    const addresses = (value: string | null) =>
      (value ?? "")
        .split(",")
        .map((email) => email.trim())
        .filter((email) => email.includes("@"))
        .map((email) => ({ email }));
    return {
      to: [...addresses(decodeURIComponent(recipients)), ...addresses(params.get("to"))],
      cc: addresses(params.get("cc")),
      bcc: addresses(params.get("bcc")),
      subject: params.get("subject") ?? "",
      body: params.get("body") ?? "",
    };
  }

  subscribe(listener: (event: BackendEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: BackendEvent) {
    for (const listener of this.listeners) listener(event);
  }

  private emitChanged(messageIds: string[]) {
    const accounts = new Set(this.messages.filter((m) => messageIds.includes(m.id)).map((m) => m.accountId));
    for (const accountId of accounts) this.emit({ type: "mail:changed", accountId });
  }

  private moveToRole(messageIds: string[], role: "archive" | "trash" | "junk" | "inbox") {
    if (this.messages.some((m) => messageIds.includes(m.id) && this.isShared(m))) {
      throw new BackendError("forbidden", "Mail in a shared folder stays in its owner's folders.");
    }
    const moved: MovedMessage[] = [];
    for (const message of this.messages) {
      const target = `${message.accountId}:${role}`;
      if (!messageIds.includes(message.id) || message.folderId === target) continue;
      moved.push({ id: message.id, fromFolderId: message.folderId });
      message.folderId = target;
    }
    this.emitChanged(messageIds);
    return moved;
  }

  private roleOf(message: Message) {
    return this.folders.find((f) => f.id === message.folderId)?.role ?? null;
  }

  private inView(message: Message, query: ThreadQuery) {
    const { view } = query;
    if (query.accountIds && !query.accountIds.includes(message.accountId)) return false;
    if (view.kind === "folder") return message.folderId === view.folderId;
    // The views across the mailbox are the account's own mail.
    if (this.isShared(message)) return false;
    const role = this.roleOf(message);
    if (view.kind === "label") {
      return message.keywords?.includes(view.keyword) === true && role !== "trash" && role !== "junk";
    }
    const included = query.includeFolderIds?.includes(message.folderId) ?? false;
    switch (view.role) {
      case "inbox":
        return role === "inbox" || included;
      case "unread":
        return (role === "inbox" || included) && !message.flags.seen;
      case "flagged":
        return message.flags.flagged && role !== "trash";
      case "drafts":
        return role === "drafts";
      case "sent":
        return role === "sent";
    }
  }

  private matchesFilter(message: Message, query: ThreadQuery) {
    if (query.filter === "unread" && message.flags.seen) return false;
    if (query.filter === "flagged" && !message.flags.flagged) return false;
    if (query.filter === "attachments" && message.attachments.length === 0) return false;
    if (query.labels?.some((keyword) => !message.keywords?.includes(keyword))) return false;
    if (!query.search?.trim()) return true;
    const names = (list: { name?: string | null; email: string }[]) =>
      list.map((a) => `${a.name ?? ""} ${a.email}`).join("\n");
    return matchesSearch(
      {
        subject: message.subject,
        from: names([message.from]),
        to: names([...message.to, ...message.cc]),
        body: message.bodyText ?? "",
        date: message.date,
        seen: message.flags.seen,
        flagged: message.flags.flagged,
        attachments: message.attachments.length,
      },
      parseSearch(query.search),
    );
  }

  private threadMessages(threadId: string, trashed: boolean) {
    return this.messages
      .filter((m) => m.threadId === threadId && (this.roleOf(m) === "trash") === trashed)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  private summarize(id: string, list: Message[]): ThreadSummary {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const last = sorted[sorted.length - 1]!;
    const firstSubject = sorted[0]!.subject;
    const keywords = [...new Set(sorted.flatMap((m) => m.keywords ?? []))].sort();
    return {
      id,
      accountIds: [...new Set(sorted.map((m) => m.accountId))],
      subject: firstSubject,
      participants: uniqueAddresses(sorted.map((m) => m.from)),
      snippet: last.snippet,
      lastDate: last.date,
      messageCount: sorted.length,
      unreadCount: sorted.filter((m) => !m.flags.seen).length,
      flagged: sorted.some((m) => m.flags.flagged),
      hasAttachments: sorted.some((m) => m.attachments.length > 0),
      hasDraft: sorted.some((m) => m.flags.draft),
      ...(keywords.length > 0 ? { keywords } : {}),
    };
  }
}

/** A picture as a data: URI the demo can keep and show. */
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new BackendError("invalid_input", "That picture couldn't be read."));
    reader.readAsDataURL(blob);
  });
}

/** The demo's mail has no headers; a Message-ID made from its id stands in. */
function demoHeaderId(message: Message): string {
  return `${message.id.replace(/[^A-Za-z0-9.-]/g, "-")}@demo.uwumail.example`;
}
