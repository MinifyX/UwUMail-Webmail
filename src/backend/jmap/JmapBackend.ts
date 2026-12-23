/**
 * The mail engine of the webmail: JMAP from the browser.
 *
 * In the app a Rust engine answers these calls from a local cache. Here the
 * server is asked directly every time, which is fine because it is the same
 * machine that served the page. Two things the app does for itself are the
 * server's job here, because a page in a browser may not do them: cleaning
 * message HTML, and building the MIME of a message that is being sent.
 */

import { MAIL_PROVIDERS } from "./brand";
import { deviceTimeZone } from "@/lib/calendarDates";
import { newestFirst } from "@/lib/maskedAddresses";
import { offerDownload } from "@/lib/download";
import { textToHtml } from "@/lib/format";
import { cleanSignatureHtml } from "@/lib/signatures";
import type { DomainSignatureChange, DomainSignatureOverview, SignatureText } from "@/lib/domainSignatures";
import { SIGNATURES, overviewFrom } from "./domainSignatures";
import { cleanFilename } from "@/lib/filename";
import type { ImageProxy } from "@/lib/remoteImages";
import type { TrackerPolicy } from "@/features/mail/trackers";
import type { SaveOutcome } from "@/lib/settingsSyncQueue";
import { createLimiter } from "@/lib/concurrency";
import { undeliverableRecipients } from "@/lib/internalOnly";
import { oneClickResultOf, runUnsubscribe, type OneClickResult } from "@/lib/unsubscribe";
import { AssistError, BackendError, type Backend, type SignatureStore } from "../backend";
import type {
  Account,
  BackupMailContent,
  BackupQuery,
  BackupRestoreResult,
  BackupSearchResult,
  AddressBookInfo,
  AssistComposeRequest,
  AssistComposeResult,
  AssistEstimate,
  AssistEstimateRequest,
  AssistEventsResult,
  AssistFeatures,
  AssistLabel,
  AssistLabelInput,
  AssistLabelPatch,
  AssistLabelLogEntry,
  LabelBase,
  LabelOverlap,
  LabelSettings,
  LabelSuggestions,
  AssistModels,
  AssistOptions,
  AssistProvider,
  AssistProviderInput,
  AssistSettings,
  AssistSettingsPatch,
  AssistSpamCheck,
  AssistStreamHandlers,
  AssistSummarizeRequest,
  AssistSummary,
  AssistUsage,
  AttachmentContent,
  ChatgptLogin,
  ChatgptPoll,
  BackendEvent,
  BirthdayImportEntry,
  BirthdayImportResult,
  BirthdayScan,
  BlockedSender,
  CalendarInfo,
  CalendarOccurrence,
  Contact,
  ContactInput,
  ContactRecord,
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
  MaskedAddress,
  MaskedAddressInput,
  MaskedAddressPatch,
  MaskedOptions,
  IgnoredSender,
  Shipment,
  ShipmentInput,
  ShipmentDetected,
  ShipmentNotRefreshed,
  ShipmentPatch,
  ShipmentsSupport,
  Receipt,
  ReceiptDocument,
  ReceiptList,
  ReceiptExportFile,
  ReceiptExportInput,
  ReceiptFilter,
  ReceiptPatch,
  ReceiptsSupport,
  NewsAddOutcome,
  NewsCollection,
  NewsCollectionInput,
  NewsContent,
  NewsFilter,
  NewsImportResult,
  NewsMatcherSuggestion,
  NewsSource,
  NewsSourceInput,
  NewsSourcePatch,
  NewsSupport,
  JournalEntry,
  JournalFilter,
  JournalInput,
  SpaceLink,
  SpaceLinkedItem,
  SpaceLinkInfo,
  SpaceNote,
  SpaceNoteFilter,
  SpaceNoteInput,
  SpaceSupport,
  SpaceTask,
  SpaceTaskInput,
  Message,
  MovedMessage,
  SnoozedMessage,
  UnsnoozeOutcome,
  OutgoingAttachment,
  OutgoingMessage,
  ParticipationStatus,
  Person,
  ProfilePicture,
  ProfilePictureOptions,
  ProfilePicturePatch,
  ScheduledSend,
  SendPolicy,
  SendOptions,
  SendReceipt,
  SenderPicture,
  SenderPictureLookup,
  ShareLevel,
  SharedAccount,
  Signature,
  ThreadDetail,
  ThreadPage,
  ThreadQuery,
  ThreadSummary,
  UnsubscribeOutcome,
  VerificationCode,
  ImageSizeProbe,
  ImageTextResult,
  ContactEntry,
  ContactEntryInput,
  ContactMailPage,
  ContactPrivate,
  PrmChannelInput,
  PrmMessageFilter,
  PrmPhotoSourceInput,
  PrmSuggestionAccept,
  PrmSuggestionDecision,
  PrmSupport,
  McpApproval,
  McpDecision,
  McpOptions,
  UwuDocsPatch,
  UwuDocsStatus,
  UwuDocsTarget,
} from "../types";
import {
  EDIT_PROPERTIES,
  EVENT_PROPERTIES,
  RULE_PROPERTIES,
  calendarRightsFor,
  icsInvitation,
  invitationOf,
  eventPatch,
  cancellationApplied,
  participantWith,
  schedulingMailVerified,
  schedulingMethod,
  statusOf,
  newEventObject,
  toCalendarInfo,
  toOccurrence,
  type JmapCalendar,
  type JmapCalendarEvent,
} from "./calendar";
import { importEntries, importResultFrom, scanFrom } from "./birthdays";
import {
  CARD_PROPERTIES,
  PRM_CARD_PROPERTIES,
  cardFromInput,
  contactPhotoSource,
  contactSuggestions,
  patchFromInput,
  toAddressBookInfo,
  toContactRecord,
  type JmapAddressBook,
  type JmapCard,
} from "./contacts";
import {
  MAIL_PROPERTIES,
  MAILS_PER_PAGE,
  entryCreate,
  entryPatch,
  mailFilter,
  toContactEntry,
  toContactMail,
  vcardFileName,
  type PrmAccount,
} from "./prm";
import * as prm2 from "./prmChannels";
import {
  BIRTHDAYS,
  CALENDARS,
  CONTACTS,
  CORE,
  IMAGETEXT,
  MAIL,
  REMOTE,
  SENDERS,
  SIEVE,
  SUBMISSION,
  UNSUBSCRIBE,
  WEBMAIL,
  accountCapability,
  call,
  csrfToken,
  downloadBlob,
  onOwnOrigin,
  jmapSession,
  loadJmapSession,
  reloadJmapSession,
  whenSessionChanges,
  one,
  imageSizesPath,
  JmapMethodError,
  remoteImagePath,
  responseOf,
  pictureKind,
  pictureSource,
  senderPicturePath,
  supports,
  uploadBlob,
  watchPush,
  PRM,
  type Invocation,
  type MethodResponse,
  downloadPath,
} from "./client";
import {
  SETTINGS,
  loadUserSettings,
  newSignatureId,
  patchUserSettings,
  saveUserSettings,
  type UserSettingsSnapshot,
  signatureKey,
  signaturePatch,
  signaturesFrom,
} from "./userSettings";
import {
  IDENTITY_SIGNATURE_MAX_BYTES,
  hasIdentitySignatures,
  identitySignature,
  identitySignaturePatch,
  signatureMigration,
  type JmapIdentityWithSignature,
} from "./identitySignatures";
import {
  ASSIST_USING,
  SETTINGS_ID as ASSIST_SETTINGS_ID,
  answerOf,
  assistError,
  assistOptionsFrom,
  assistSetError,
  assistSettingsUpdate,
  baseLabelCreate,
  labelCreate,
  labelUpdate,
  OVERLAP_LIMITS,
  toLabelOverlaps,
  providerCreate,
  providerUpdate,
  streamAssist,
  streamUrlFrom,
  toAssistLabel,
  toAssistModels,
  toAssistProvider,
  toAssistSettings,
  toChatgptLogin,
  toChatgptPoll,
  toEvents,
  toLabelLogEntry,
  toLabelSettings,
  toLabelSuggestions,
  toSpamCheck,
  toEstimate,
  toUsage,
} from "./assist";
import {
  MASKED,
  maskedCreate,
  maskedOptionsFrom,
  maskedSetError,
  maskedUpdate,
  toMaskedAddress,
  type JmapMaskedEmail,
  type JmapSetError,
} from "./masked";
import {
  SHIPMENTS,
  SHIPMENTS_SETTING,
  shipmentCalls,
  shipmentsSupport,
  ignoredSendersOf,
  detectedOf,
  shipmentCreate,
  shipmentDestroy,
  shipmentSetError,
  shipmentUpdate,
  refreshOutcome,
  toShipment,
} from "./shipments";
import {
  exportedBlob,
  RECEIPTS,
  receiptCalls,
  receiptDestroyCalls,
  receiptExportArgs,
  receiptSetError,
  pagedReceipts,
  receiptsSupport,
  receiptUpdate,
  toReceipt,
  trashedUntil,
} from "./receipts";
import { NewsApi, newsSupport } from "./news";
import { SpaceApi, spaceReminder, spaceReview, spaceSupport, spaceYearReview } from "./space";
import { UWUDOCS, toUwuDocsStatus, uwudocsSupported } from "./uwudocs";
import {
  BACKUPS,
  backupFilter,
  backupsSupported,
  toBackupContent,
  toBackupSearch,
  toRestoreResult,
  type JmapBackupEmail,
  type JmapBackupQueryResponse,
  type JmapBackupRestoreResponse,
} from "./backups";
import { VERIFICATION, activeCodes, codeCalls, verificationSupported, type JmapCodeEmail } from "./verification";
import { MCP, asStatus, mcpOptionsFrom, toApprovals } from "./mcp";
import {
  PROFILE,
  PROFILE_ID,
  profileOptionsFrom,
  profileSetError,
  visibilityOf,
  type JmapProfilePicture,
} from "./profile";
import { probeImageSizes, toImageTextResult } from "./images";
import { searchFilter } from "./search";
import { SNOOZED_FOLDER, isSnoozedFolder } from "@/lib/snooze";
import { SUGGEST, suggestionLimit, suggestionsToContacts, type JmapAddressSuggestion } from "./suggest";
import {
  PRINCIPALS,
  groupByAccount,
  peopleFrom,
  scopeEmail,
  scopeId,
  sharedAccountsFrom,
  sharedWithFrom,
  toFolderRights,
  unscopeId,
  type JmapPrincipal,
} from "./sharing";
import {
  maxDelayOf,
  sendPolicyOf,
  scheduledFrom,
  submissionReceipt,
  submissionSendAt,
  type JmapCreatedSubmission,
  type JmapSubmission,
} from "./submission";
import {
  toAddresses,
  toFolder,
  toMessage,
  toThreadSummary,
  toUnsubscribe,
  type JmapEmail,
  type JmapMailbox,
  type JmapThread,
} from "./convert";

/** What the list needs of every message; bodies are fetched when a mail is opened. */
const LIST_PROPERTIES = [
  "id",
  "threadId",
  "mailboxIds",
  "keywords",
  "from",
  "to",
  "subject",
  "receivedAt",
  "preview",
  "hasAttachment",
  // For shop mail sent through a service: the shop's own address (see brand.ts).
  "replyTo",
];

/** The list's properties: on a UwUMail server also whether the server wrote a mail itself (its icon). */
function listProperties(): string[] {
  return supports(WEBMAIL) ? [...LIST_PROPERTIES, "uwuSystemNotice"] : LIST_PROPERTIES;
}

function listUsing(): string[] {
  return supports(WEBMAIL) ? [CORE, MAIL, WEBMAIL] : [CORE, MAIL];
}

const MESSAGE_PROPERTIES = [
  ...LIST_PROPERTIES,
  "blobId",
  "cc",
  "bcc",
  "messageId",
  "inReplyTo",
  "references",
  "size",
  "attachments",
  "htmlBody",
  "textBody",
  "bodyValues",
  "header:List-Unsubscribe:asURLs",
  "header:List-Unsubscribe-Post:asText",
];

/** Added by the server's webmail extension: the cleaned body and whether the server wrote the mail itself. */
const SAFE_PROPERTIES = ["uwuSafeHtml", "uwuHasRemoteContent", "uwuSystemNotice"];

/** Ids per `Email/query` page when every match is wanted. */
const QUERY_PAGE = 500;
/** Mails per `Email/set` (servers cap it, commonly at 500 or more). */
const SET_BATCH = 250;

interface QueryResponse {
  ids: string[];
  position: number;
  total?: number;
}

interface GetResponse<T> {
  list: T[];
  notFound: string[];
  state: string;
}

interface SetResponse {
  created?: Record<string, { id: string; blobId?: string; threadId?: string }>;
  updated?: Record<string, unknown>;
  destroyed?: string[];
  notCreated?: Record<string, { type: string; description?: string }>;
  notUpdated?: Record<string, { type: string; description?: string }>;
  notDestroyed?: Record<string, { type: string; description?: string }>;
}

/** MaskedEmail/set: what was made comes back in full, refusals may name their properties. */
interface MaskedSetResponse {
  created?: Record<string, Partial<JmapMaskedEmail>>;
  notCreated?: Record<string, JmapSetError>;
  notUpdated?: Record<string, JmapSetError>;
}

type JmapIdentity = JmapIdentityWithSignature;

interface JmapSenderEntry {
  id: string;
  value: string;
  action: "allow" | "block";
  scope?: string;
}

interface JmapSieveScript {
  id: string;
  name: string | null;
  blobId: string;
  isActive: boolean;
}

/** Birthdays one Birthdays/import moves at most (the server's maxImport). */
const BIRTHDAYS_PER_IMPORT = 200;

const CALENDAR_PROPERTIES = [
  "id",
  "name",
  "color",
  "sortOrder",
  "isVisible",
  "isDefault",
  "myRights",
  "shareWith",
  "uwuSharedBy",
  "uwuBirthdays",
  "timeZone",
];

/** The one script the rules editor owns, see lib/sieveRules. */
const RULES_SCRIPT = "UwUMail";
const SIEVE_TYPE = "application/sieve";

export function firstError(response: SetResponse): BackendError | null {
  const problem =
    Object.values(response.notCreated ?? {})[0] ??
    Object.values(response.notUpdated ?? {})[0] ??
    Object.values(response.notDestroyed ?? {})[0];
  if (!problem) return null;
  const text = problem.description ?? problem.type;
  if (problem.type === "overQuota") return new BackendError("invalid_input", "The mailbox is full.");
  if (problem.type === "forbiddenFrom") return new BackendError("invalid_input", "You may not send from that address.");
  if (problem.type === "forbiddenToSend" && /may only send to addresses/i.test(text)) {
    return new BackendError("internal_only", "This account may only send to addresses on this server.");
  }
  return new BackendError("internal", text);
}

function throwOnError(response: SetResponse): void {
  const error = firstError(response);
  if (error) throw error;
}

/** ContactCard/set refusals the contact editor shows as they are: they name what to fix. */
function throwOnContactError(response: SetResponse): void {
  const problem = Object.values(response.notCreated ?? {})[0] ?? Object.values(response.notUpdated ?? {})[0];
  if (!problem) return;
  if (problem.type === "tooLarge") throw new BackendError("invalid_input", "This contact is too large to store.");
  if (problem.type === "invalidProperties") {
    throw new BackendError("invalid_input", problem.description ?? "The server didn't take this contact.");
  }
  throwOnError(response);
}

/** Cards per ContactCard/get, the server's maxObjectsInGet. */
const CARDS_PER_GET = 500;
/** Cards a composer search looks at, and the suggestions it shows. */
const SUGGESTION_CARDS = 20;
const SUGGESTIONS = 8;

/** Mailbox/set refusals the folder dialogs explain themselves. */
function throwOnMailboxError(response: SetResponse): void {
  const problem =
    Object.values(response.notCreated ?? {})[0] ??
    Object.values(response.notUpdated ?? {})[0] ??
    Object.values(response.notDestroyed ?? {})[0];
  if (!problem) return;
  if (problem.type === "mailboxHasChild") throw new BackendError("invalid_input", "This folder still holds folders.");
  if (problem.type === "mailboxHasEmail") throw new BackendError("invalid_input", "This folder still holds mail.");
  if (problem.type === "invalidProperties" || problem.type === "alreadyExists") {
    throw new BackendError("invalid_input", problem.description ?? "That folder name doesn't work here.");
  }
  throw new BackendError("internal", problem.description ?? problem.type);
}

/** A conversation id the list uses when conversations are switched off. */
const SINGLE = "msg:";

/** The id the list and the reader know a message by, with conversations on or off. */
export function listThreadId(emailId: string, threadId: string, conversations: boolean): string {
  return conversations ? threadId : `${SINGLE}${emailId}`;
}

/**
 * A Message-ID without its angle brackets.
 *
 * JMAP hands out `messageId` bare (RFC 8621) while the header itself is written `<…>`, and a
 * draft key may arrive either way. Comparing the bare form means a draft saved by an older
 * version, or by another mail program, is still recognised as the same draft.
 */
export function bareMessageId(id: string | undefined): string {
  return (id ?? "").trim().replace(/^</, "").replace(/>$/, "");
}

/**
 * The local id of the mail a draft answers: the one in its conversation whose Message-ID its
 * In-Reply-To names. Null when the draft answers nothing or that mail is gone.
 */
export function answeredMail(
  draft: Pick<JmapEmail, "id" | "inReplyTo">,
  conversation: Pick<JmapEmail, "id" | "messageId">[],
): string | null {
  const wanted = bareMessageId(draft.inReplyTo?.[0]);
  if (!wanted) return null;
  const found = conversation.find(
    (email) => email.id !== draft.id && (email.messageId ?? []).some((id) => bareMessageId(id) === wanted),
  );
  return found?.id ?? null;
}

export class JmapBackend implements Backend {
  readonly kind = "jmap" as const;

  private folders: Folder[] = [];
  private folderMap = new Map<string, Folder>();
  private identities: Identity[] | null = null;
  private rawIdentities: JmapIdentity[] | null = null;
  private listeners = new Set<(event: BackendEvent) => void>();
  private stopPush: (() => void) | null = null;
  private ready: Promise<void> | null = null;
  private mailtoTaken = false;

  private async start(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        await loadJmapSession();
        whenSessionChanges(() => void this.sessionChanged());
        await this.loadFolders();
        this.listenForPush();
      })().catch((error: unknown) => {
        // Forget the failure so the next call tries again instead of failing forever.
        this.ready = null;
        throw error;
      });
    }
    return this.ready;
  }

  /** Somebody started or stopped sharing folders (or the account changed): read who shares what anew. */
  private async sessionChanged(): Promise<void> {
    try {
      await reloadJmapSession();
      await this.loadFolders();
    } catch {
      return;
    }
    this.principalList = null;
    this.emit({ type: "accounts:changed" });
    this.emit({ type: "mail:changed", accountId: this.accountId });
  }

  private get accountId(): string {
    return jmapSession().accountId;
  }

  private emit(event: BackendEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private listenForPush(): void {
    this.stopPush?.();
    this.stopPush = watchPush(
      (all) => {
        // Folders somebody shares: only their mail and folders, under their account.
        for (const [accountId, types] of Object.entries(all)) {
          if (accountId === this.accountId || !this.sharedIds().includes(accountId)) continue;
          if (types.Mailbox) void this.loadFolders();
          if (types.Email || types.Mailbox) this.emit({ type: "mail:changed", accountId });
        }
        const changed = all[this.accountId];
        if (!changed) return;
        if (changed.Mailbox) void this.loadFolders();
        if (changed.Email || changed.Mailbox) this.emit({ type: "mail:changed", accountId: this.accountId });
        if (changed.EmailSubmission) this.emit({ type: "scheduled:changed" });
        if (changed.Calendar || changed.CalendarEvent) this.emit({ type: "calendar:changed" });
        if (changed.AddressBook || changed.ContactCard || changed.ContactEntry) this.emit({ type: "contacts:changed" });
        if (changed.ProfilePicture) this.emit({ type: "profile:changed" });
        if (changed.MaskedEmail) this.emit({ type: "masked:changed" });
        if (changed.Shipment) this.emit({ type: "shipments:changed" });
        if (changed.Receipt) this.emit({ type: "receipts:changed" });
        if (changed.NewsSource || changed.NewsCollection || changed.NewsItem) this.emit({ type: "news:changed" });
        if (changed.SpaceNote || changed.Journal || changed.SpaceTask) this.emit({ type: "space:changed" });
        if (changed.AssistProvider || changed.AssistSettings || changed.AssistLabel)
          this.emit({ type: "assist:changed" });
        if (changed.McpApproval) this.emit({ type: "approvals:changed" });
        if (changed.Identity) {
          this.forgetIdentities();
          this.emit({ type: "settings:changed", accountId: this.accountId });
        }
        if (changed.UserSettings) {
          this.emit({ type: "settings:changed", accountId: this.accountId, state: changed.UserSettings });
        }
      },
      (object) => {
        const reminder = spaceReminder(object, this.accountId);
        if (reminder) this.emit({ type: "space:reminder", ...reminder });
        const review = spaceReview(object, this.accountId);
        if (review) this.emit({ type: "space:review", ...review });
        const yearReview = spaceYearReview(object, this.accountId);
        if (yearReview) this.emit({ type: "space:yearReview", ...yearReview });
      },
    );
  }

  /** The ids of the accounts that share folders with this one. */
  private sharedIds(): string[] {
    const { accounts } = jmapSession();
    return Object.keys(accounts).filter((id) => id !== this.accountId && !accounts[id]!.isPersonal);
  }

  /**
   * The own folders and those every sharing person shares, in one request. A shared account's
   * folders carry its account in their ids (see ./sharing) and never a role: somebody else's
   * Inbox is not this account's Inbox.
   */
  private async loadFolders(): Promise<Folder[]> {
    const own = this.accountId;
    let accounts = [own, ...this.sharedIds()];
    const ask = () => call(accounts.map((accountId, index) => ["Mailbox/get", { accountId, ids: null }, `m${index}`]));
    let body: Awaited<ReturnType<typeof call>>;
    try {
      body = await ask();
    } catch (error) {
      // A share that just went away must not take the own folders with it.
      if (accounts.length === 1) throw error;
      accounts = [own];
      body = await ask();
    }
    const folders: Folder[] = [];
    accounts.forEach((accountId, index) => {
      let boxes: JmapMailbox[];
      try {
        boxes = responseOf<GetResponse<JmapMailbox>>(body, `m${index}`).list;
      } catch {
        return;
      }
      for (const box of boxes) {
        const folder = toFolder(box, accountId, boxes);
        folder.rights = toFolderRights(box.myRights);
        const sharedWith = sharedWithFrom(box.shareWith);
        if (sharedWith) folder.sharedWith = sharedWith;
        if (accountId !== own) {
          folder.id = scopeId(accountId, folder.id, own);
          folder.parentId = folder.parentId ? scopeId(accountId, folder.parentId, own) : null;
          folder.role = null;
          folder.shared = true;
        }
        folders.push(folder);
      }
    });
    this.folders = folders;
    this.folderMap = new Map(folders.map((folder) => [folder.id, folder]));
    return folders;
  }

  /** The folder an id names, or a clear refusal when it is gone. */
  private folderOf(folderId: string): Folder {
    const folder = this.folderMap.get(folderId);
    if (!folder) throw new BackendError("not_found", "That folder is gone.");
    return folder;
  }

  /** Refuses what the owner of a shared folder didn't allow, before the server has to. */
  private allowed(folderIds: string[], right: keyof FolderRights): void {
    for (const id of folderIds) {
      const rights = this.folderMap.get(id)?.rights;
      if (rights && !rights[right]) throw new BackendError("forbidden", "The owner of this folder didn't allow that.");
    }
  }

  private folderWithRole(role: Folder["role"]): Folder | undefined {
    return this.folders.find((folder) => folder.role === role && folder.accountId === this.accountId);
  }

  private messageProperties(): string[] {
    return supports(WEBMAIL) ? [...MESSAGE_PROPERTIES, ...SAFE_PROPERTIES] : MESSAGE_PROPERTIES;
  }

  /**
   * The codes still valid, newest first; null when the server has no verification extension, and
   * the bar stays hidden. Asked again on every Email state change and when the first one expires.
   */
  async verificationCodes(): Promise<VerificationCode[] | null> {
    await this.start();
    if (!verificationSupported(jmapSession())) return null;
    const body = await call(codeCalls(this.accountId), [CORE, MAIL, VERIFICATION]);
    const { ids } = responseOf<{ ids: string[] }>(body, "q");
    const { list } = responseOf<GetResponse<JmapCodeEmail>>(body, "e");
    return activeCodes(ids, list);
  }

  async mcpOptions(): Promise<McpOptions | null> {
    await this.start();
    return mcpOptionsFrom(jmapSession());
  }

  /** One call with the MCP capability; refused as `not_supported` on a server without it. */
  private async mcpCall(calls: Invocation[]): Promise<MethodResponse> {
    await this.start();
    if (!mcpOptionsFrom(jmapSession())) throw new BackendError("not_supported", "This server has no AI assistants.");
    return call(calls, [CORE, MCP]);
  }

  async approvals(ids?: string[]): Promise<McpApproval[]> {
    const body = await this.mcpCall([["McpApproval/get", { accountId: this.accountId, ids: ids ?? null }, "g"]]);
    return toApprovals(responseOf<{ list?: unknown }>(body, "g").list);
  }

  async pendingApprovals(): Promise<McpApproval[]> {
    const accountId = this.accountId;
    const body = await this.mcpCall([
      ["McpApproval/query", { accountId, filter: { status: "pending" } }, "q"],
      ["McpApproval/get", { accountId, "#ids": { resultOf: "q", name: "McpApproval/query", path: "/ids" } }, "g"],
    ]);
    const { ids } = responseOf<{ ids?: string[] }>(body, "q");
    const found = toApprovals(responseOf<{ list?: unknown }>(body, "g").list);
    // In the query's order (newest first), and only what is still pending.
    const order = new Map((ids ?? []).map((id, index) => [id, index]));
    return found
      .filter((approval) => approval.status === "pending")
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }

  async decideApproval(id: string, decision: "approved" | "declined"): Promise<McpDecision> {
    const body = await this.mcpCall([
      ["McpApproval/set", { accountId: this.accountId, update: { [id]: { status: decision } } }, "s"],
    ]);
    const set = responseOf<{
      updated?: Record<string, { status?: unknown } | null> | null;
      notUpdated?: Record<string, { type?: string; description?: string }> | null;
    }>(body, "s");
    this.emit({ type: "approvals:changed" });
    const problem = set.notUpdated?.[id];
    if (problem) {
      const type = problem.type ?? "invalidPatch";
      throw new JmapMethodError(
        type === "notFound" ? "not_found" : "invalid_input",
        problem.description ?? type,
        type,
        problem.description ?? null,
      );
    }
    if (!set.updated || !(id in set.updated))
      throw new BackendError("internal", "The server didn't take the decision.");
    // The answer names the status only when it isn't the one asked for (`changed`).
    const status = set.updated[id]?.status;
    return { status: status === undefined ? decision : asStatus(status) };
  }

  async uwudocs(): Promise<UwuDocsStatus | null> {
    await this.start();
    if (!uwudocsSupported(jmapSession())) return null;
    return toUwuDocsStatus(await one<unknown>("UwUDocs/get", {}, [CORE, UWUDOCS]));
  }

  async setUwuDocs(patch: UwuDocsPatch): Promise<UwuDocsStatus> {
    await this.start();
    if (!uwudocsSupported(jmapSession())) throw new BackendError("not_supported", "This server can't file in UwUDocs.");
    const accountId = this.accountId;
    const body = await call(
      [
        ["UwUDocs/set", { accountId, ...patch }, "s"],
        ["UwUDocs/get", { accountId }, "g"],
      ],
      [CORE, UWUDOCS],
    );
    return toUwuDocsStatus(responseOf<unknown>(body, "g"));
  }

  async sendToUwuDocs(target: UwuDocsTarget): Promise<void> {
    await this.start();
    if (!uwudocsSupported(jmapSession())) throw new BackendError("not_supported", "This server can't file in UwUDocs.");
    const { emailId, blobId } =
      "attachmentId" in target
        ? this.splitAttachmentId(target.attachmentId)
        : { emailId: target.messageId, blobId: null };
    const mail = unscopeId(emailId, this.accountId);
    // The link belongs to the own account; mail of a shared mailbox isn't the server's to hand on from here.
    if (mail.accountId !== this.accountId)
      throw new BackendError("not_supported", "Only your own mail can go to UwUDocs.");
    await one<unknown>("UwUDocs/send", { emailId: mail.id, ...(blobId ? { blobId } : {}) }, [CORE, UWUDOCS]);
  }

  async listAccounts(): Promise<Account[]> {
    await this.start();
    const { account } = (await import("../server")).currentSession();
    return [
      {
        id: this.accountId,
        name: account.name || account.login,
        email: account.login,
        displayName: account.name || account.login,
        color: "pink",
        auth: "password",
        status: { state: "idle" },
        protocol: "jmap",
        protocols: ["jmap"],
      },
    ];
  }

  async listIdentities(): Promise<Identity[]> {
    return (await this.loadIdentities()).identities;
  }

  /** The sending addresses, with their signatures as the server hands them out. */
  private async loadIdentities(): Promise<{ identities: Identity[]; raw: JmapIdentity[] }> {
    await this.start();
    if (this.identities && this.rawIdentities) return { identities: this.identities, raw: this.rawIdentities };
    const response = await one<GetResponse<JmapIdentity>>("Identity/get", { ids: null }, [CORE, SUBMISSION]);
    const { account } = (await import("../server")).currentSession();
    const own = account.login.toLowerCase();
    this.rawIdentities = response.list;
    this.identities = response.list
      .map((identity) => ({
        id: identity.id,
        accountId: this.accountId,
        email: identity.email,
        name: identity.name,
        primary: identity.email.toLowerCase() === own,
        fromServer: true,
      }))
      .sort((a, b) => Number(b.primary) - Number(a.primary) || a.email.localeCompare(b.email));
    return { identities: this.identities, raw: this.rawIdentities };
  }

  /**
   * Signatures are the sending addresses' own (`Identity` signatures) on servers that keep them;
   * older ones only had the settings extension, where the app keeps several per address.
   */
  async signatureStore(): Promise<SignatureStore> {
    const { raw } = await this.loadIdentities();
    if (hasIdentitySignatures(raw)) return "identity";
    return supports(SETTINGS) ? "settings" : null;
  }

  async userSettingsAvailable(): Promise<boolean> {
    await this.start();
    return supports(SETTINGS);
  }

  async loadUserSettings(): Promise<UserSettingsSnapshot> {
    await this.start();
    return loadUserSettings();
  }

  async saveUserSettings(patch: Record<string, unknown>, ifInState?: string): Promise<SaveOutcome> {
    await this.start();
    return saveUserSettings(patch, ifInState);
  }

  async listSignatures(): Promise<Signature[]> {
    const store = await this.signatureStore();
    if (store === "settings") return signaturesFrom((await loadUserSettings()).values);
    if (store !== "identity") return [];
    await this.migrateSignatures();
    const { raw, identities } = await this.loadIdentities();
    const order = new Map(identities.map((identity, index) => [identity.id, index]));
    return raw
      .map(identitySignature)
      .filter((signature): signature is Signature => signature !== null)
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }

  private migration: Promise<void> | null = null;

  /**
   * Once per account and browser: signatures the webmail kept in the settings extension go to
   * the addresses that have none of their own yet. The settings keys stay for the app.
   */
  private migrateSignatures(): Promise<void> {
    this.migration ??= (async () => {
      const flag = `uwu-signatures-migrated:${this.accountId}`;
      try {
        if (localStorage.getItem(flag) || !supports(SETTINGS)) return;
        const { raw } = await this.loadIdentities();
        const plan = signatureMigration(raw, signaturesFrom((await loadUserSettings()).values));
        if (Object.keys(plan).length > 0) {
          const update = Object.fromEntries(
            Object.entries(plan).map(([id, html]) => [id, identitySignaturePatch(cleanSignatureHtml(html))]),
          );
          throwOnError(await one<SetResponse>("Identity/set", { update }, [CORE, SUBMISSION]));
          this.forgetIdentities();
        }
        localStorage.setItem(flag, new Date().toISOString());
      } catch {
        // Tried again with the next page load; the signatures are still where they were.
      }
    })();
    return this.migration;
  }

  private forgetIdentities(): void {
    this.identities = null;
    this.rawIdentities = null;
  }

  /** On the address the signature is for; `id` doesn't matter, an address has exactly one. */
  async saveSignature(signature: Signature): Promise<Signature> {
    const store = await this.signatureStore();
    if (store === "identity") {
      const { identities } = await this.loadIdentities();
      const identity = identities.find((entry) => entry.email.toLowerCase() === signature.email.toLowerCase());
      if (!identity) throw new BackendError("not_found", "That sender address is gone.");
      const patch = identitySignaturePatch(cleanSignatureHtml(signature.html));
      if (new TextEncoder().encode(patch.htmlSignature).length > IDENTITY_SIGNATURE_MAX_BYTES) {
        throw new BackendError("invalid_input", "The signature is too big. Try a smaller picture.");
      }
      throwOnError(await one<SetResponse>("Identity/set", { update: { [identity.id]: patch } }, [CORE, SUBMISSION]));
      this.forgetIdentities();
      return { ...signature, id: identity.id, forNew: true, forReplies: true };
    }
    if (store !== "settings") throw new BackendError("not_supported", "This server can't keep signatures.");
    const saved = { ...signature, id: signature.id || newSignatureId() };
    // Read right before writing, so the defaults of the address's other signatures are current.
    const existing = signaturesFrom((await loadUserSettings()).values);
    await patchUserSettings(signaturePatch(saved, existing));
    return saved;
  }

  async domainSignatures(): Promise<DomainSignatureOverview | null> {
    await this.start();
    if (!supports(SIGNATURES)) return null;
    return overviewFrom(await one<Record<string, unknown>>("SignatureSettings/get", {}, [CORE, SIGNATURES]));
  }

  async saveDomainSignatures(change: DomainSignatureChange): Promise<DomainSignatureOverview> {
    await this.start();
    if (!supports(SIGNATURES)) throw new BackendError("not_supported", "This server has no signatures per domain.");
    const clean = (signature: SignatureText | null) =>
      signature && { text: signature.text, html: signature.html.trim() ? cleanSignatureHtml(signature.html) : "" };
    const mapped = (entries: Record<string, SignatureText | null> | undefined) =>
      Object.fromEntries(Object.entries(entries ?? {}).map(([key, signature]) => [key, clean(signature)]));
    const args: Record<string, unknown> = { domains: mapped(change.domains), identities: mapped(change.identities) };
    // Two tabs or devices must not overwrite each other unseen (webmail review WF-3).
    if (change.ifInState !== undefined) args.ifInState = change.ifInState;
    try {
      await one("SignatureSettings/set", args, [CORE, SIGNATURES]);
    } catch (error) {
      if (error instanceof JmapMethodError && error.type === "stateMismatch") {
        throw new BackendError("state_mismatch", "The signatures were changed elsewhere.");
      }
      throw error;
    }
    // The addresses' effective signatures changed with it.
    this.forgetIdentities();
    return (await this.domainSignatures())!;
  }

  async deleteSignature(signatureId: string): Promise<void> {
    const store = await this.signatureStore();
    if (store === "identity") {
      throwOnError(
        await one<SetResponse>("Identity/set", { update: { [signatureId]: identitySignaturePatch("") } }, [
          CORE,
          SUBMISSION,
        ]),
      );
      this.forgetIdentities();
      return;
    }
    if (store === "settings") await patchUserSettings({ [signatureKey(signatureId)]: null });
  }

  /** The people who share folders with this account, each an account of their own. */
  async sharedAccounts(): Promise<SharedAccount[]> {
    await this.start();
    const principals = this.sharedIds().length > 0 ? await this.principals() : [];
    return sharedAccountsFrom(jmapSession().accounts, this.accountId, principals);
  }

  async sharingAvailable(): Promise<boolean> {
    await this.start();
    return supports(PRINCIPALS);
  }

  private principalList: Promise<JmapPrincipal[]> | null = null;

  /** Everyone on the server, as the server lists them for sharing; asked once per session. */
  private principals(): Promise<JmapPrincipal[]> {
    if (!supports(PRINCIPALS)) return Promise.resolve([]);
    this.principalList ??= one<GetResponse<JmapPrincipal>>(
      "Principal/get",
      { ids: null, properties: ["id", "type", "name", "email", "accounts"] },
      [CORE, PRINCIPALS],
    )
      .then((response) => response.list)
      .catch((error: unknown) => {
        this.principalList = null;
        throw error;
      });
    return this.principalList;
  }

  async people(): Promise<Person[]> {
    await this.start();
    const own = accountCapability<{ currentUserPrincipalId?: string }>(PRINCIPALS)?.currentUserPrincipalId ?? null;
    const { account } = (await import("../server")).currentSession();
    return peopleFrom(await this.principals(), own, account.login);
  }

  /** Shares a folder with somebody at a level, or stops sharing it with them (`null`). */
  async shareFolder(folderId: string, personId: string, level: ShareLevel | null): Promise<void> {
    await this.start();
    this.allowed([folderId], "mayAdmin");
    const { accountId, id } = unscopeId(folderId, this.accountId);
    const response = await one<SetResponse>(
      "Mailbox/set",
      { accountId, update: { [id]: { [`shareWith/${personId}`]: level } } },
      [CORE, MAIL, PRINCIPALS],
    );
    throwOnMailboxError(response);
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId });
  }

  async syncNow(): Promise<void> {
    await this.start();
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId: this.accountId });
  }

  async listFolders(): Promise<Folder[]> {
    await this.start();
    return this.folders.length > 0 ? this.folders : this.loadFolders();
  }

  /** Inside a shared folder it goes into its owner's mailbox, where they allowed that. */
  async createFolder(input: { name: string; parentId: string | null }): Promise<string> {
    await this.start();
    const own = this.accountId;
    const parent = input.parentId ? unscopeId(input.parentId, own) : { accountId: own, id: null };
    if (input.parentId) this.allowed([input.parentId], "mayCreateChild");
    const response = await one<SetResponse>("Mailbox/set", {
      accountId: parent.accountId,
      create: { new: { name: input.name, parentId: parent.id } },
    });
    throwOnMailboxError(response);
    const id = response.created?.new?.id;
    if (!id) throw new BackendError("internal", "The server didn't create the folder.");
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId: parent.accountId });
    return scopeId(parent.accountId, id, own);
  }

  async renameFolder(folderId: string, name: string): Promise<void> {
    await this.start();
    this.allowed([folderId], "mayRename");
    const { accountId, id } = unscopeId(folderId, this.accountId);
    throwOnMailboxError(await one<SetResponse>("Mailbox/set", { accountId, update: { [id]: { name } } }));
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId });
  }

  async deleteFolder(folderId: string): Promise<void> {
    await this.start();
    await this.loadFolders();
    const folder = this.folderOf(folderId);
    if (folder.role) throw new BackendError("invalid_input", "System folders stay.");
    if (this.folders.some((other) => other.parentId === folderId)) {
      throw new BackendError("invalid_input", "This folder still holds folders.");
    }
    if (folder.accountId !== this.accountId) {
      // Somebody else's folder: its mail can't go to this account's trash, so it has to be empty.
      this.allowed([folderId], "mayDelete");
      const { id } = unscopeId(folderId, this.accountId);
      throwOnMailboxError(
        await one<SetResponse>("Mailbox/set", {
          accountId: folder.accountId,
          destroy: [id],
          onDestroyRemoveEmails: false,
        }),
      );
      await this.loadFolders();
      this.emit({ type: "mail:changed", accountId: folder.accountId });
      return;
    }
    const trash = this.folderOrFail("trash");
    // Page by page: whatever moved has left the folder, so the next page starts at 0 again.
    for (let round = 0; round < 200; round += 1) {
      const found = await one<QueryResponse>("Email/query", {
        filter: { inMailbox: folderId },
        limit: 500,
        calculateTotal: false,
      });
      if (found.ids.length === 0) break;
      const patch = { [`mailboxIds/${folderId}`]: null, [`mailboxIds/${trash.id}`]: true };
      throwOnError(
        await one<SetResponse>("Email/set", { update: Object.fromEntries(found.ids.map((id) => [id, patch])) }),
      );
    }
    throwOnMailboxError(await one<SetResponse>("Mailbox/set", { destroy: [folderId], onDestroyRemoveEmails: false }));
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId: this.accountId });
  }

  /** The portal's own call, which deletes on the server in one go instead of message by message. */
  async emptyFolder(folderId: string): Promise<number> {
    await this.start();
    const role = this.folderMap.get(folderId)?.role;
    if (role !== "trash" && role !== "junk") throw new BackendError("invalid_input", "Only trash and junk empty.");
    const { api } = await import("../server");
    const result = await api<{ removed: number }>(`/api/account/mailboxes/${role}/empty`, { method: "POST" });
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId: this.accountId });
    return result.removed;
  }

  private filterFor(query: ThreadQuery): Record<string, unknown> {
    const conditions: Record<string, unknown>[] = [];
    const view = query.view;
    if (view.kind === "folder") {
      conditions.push({ inMailbox: unscopeId(view.folderId, this.accountId).id });
    } else if (view.kind === "label") {
      // Across the folders: a label is a keyword, wherever its mail lies.
      conditions.push({ hasKeyword: view.keyword });
    } else {
      const role = view.role === "unread" || view.role === "flagged" ? "inbox" : view.role;
      const folder = this.folderWithRole(role);
      // The unified inbox takes in the extra folders of the own mailbox (see lib/arrangement).
      const extra =
        view.role === "inbox" || view.role === "unread"
          ? (query.includeFolderIds ?? [])
              .map((id) => unscopeId(id, this.accountId))
              .filter((ref) => ref.accountId === this.accountId && ref.id !== folder?.id)
              .map((ref) => ref.id)
          : [];
      if (folder && extra.length > 0) {
        conditions.push({ operator: "OR", conditions: [folder.id, ...extra].map((id) => ({ inMailbox: id })) });
      } else if (folder) conditions.push({ inMailbox: folder.id });
      if (view.role === "unread") conditions.push({ notKeyword: "$seen" });
      if (view.role === "flagged") conditions.push({ hasKeyword: "$flagged" });
    }
    if (query.filter === "unread") conditions.push({ notKeyword: "$seen" });
    if (query.filter === "flagged") conditions.push({ hasKeyword: "$flagged" });
    if (query.filter === "attachments") conditions.push({ hasAttachment: true });
    for (const keyword of query.labels ?? []) conditions.push({ hasKeyword: keyword });
    conditions.push(...searchFilter(query.search));
    // Trash and junk stay out of every view but their own.
    const view_is_folder = view.kind === "folder";
    if (!view_is_folder) {
      for (const role of ["trash", "junk"] as const) {
        const folder = this.folderWithRole(role);
        if (folder) conditions.push({ operator: "NOT", conditions: [{ inMailbox: folder.id }] });
      }
    }
    if (conditions.length === 0) return {};
    if (conditions.length === 1) return conditions[0]!;
    return { operator: "AND", conditions };
  }

  async listThreads(query: ThreadQuery): Promise<ThreadPage> {
    await this.start();
    const position = query.cursor ? Number.parseInt(query.cursor, 10) || 0 : 0;
    const filter = this.filterFor(query);
    const collapse = query.conversations;
    const own = this.accountId;
    // A shared folder is asked for in its owner's account; everything else is the own mail.
    const accountId = query.view.kind === "folder" ? unscopeId(query.view.folderId, own).accountId : own;
    // Only mail of the mailboxes asked for: the own one may be left out of the unified views.
    if (query.accountIds && !query.accountIds.includes(accountId)) return { threads: [] };

    const calls: [string, Record<string, unknown>, string][] = [
      [
        "Email/query",
        {
          accountId,
          filter,
          sort: [{ property: "receivedAt", isAscending: false }],
          collapseThreads: collapse,
          position,
          limit: query.limit,
          calculateTotal: false,
        },
        "q",
      ],
      [
        "Email/get",
        {
          accountId,
          "#ids": { resultOf: "q", name: "Email/query", path: "/ids" },
          properties: listProperties(),
        },
        "e",
      ],
    ];
    if (collapse) {
      calls.push([
        "Thread/get",
        {
          accountId,
          "#ids": { resultOf: "e", name: "Email/get", path: "/list/*/threadId" },
        },
        "t",
      ]);
    }

    const body = await call(calls, listUsing());
    const found = responseOf<QueryResponse>(body, "q");
    const scope = (email: JmapEmail) => scopeEmail(email, accountId, own);
    const heads = responseOf<GetResponse<JmapEmail>>(body, "e").list.map(scope);

    let threads: ThreadSummary[];
    if (collapse) {
      const rawThreads = responseOf<GetResponse<JmapThread>>(body, "t").list;
      const threadList = rawThreads.map((thread) => ({
        id: scopeId(accountId, thread.id, own),
        emailIds: thread.emailIds.map((id) => scopeId(accountId, id, own)),
      }));
      // Fetched apart from the batch: one long thread alone can hold more mails than one get takes.
      const memberIds = rawThreads.flatMap((thread) => thread.emailIds);
      const members = (await this.getEmails(accountId, memberIds, { properties: listProperties() }, listUsing())).map(
        scope,
      );
      const byId = new Map(members.map((email) => [email.id, email]));
      const byThread = new Map(threadList.map((thread) => [thread.id, thread]));
      threads = heads.map((head) => {
        const thread = byThread.get(head.threadId);
        const emails = (thread?.emailIds ?? [head.id]).map((id) => byId.get(id)).filter((e): e is JmapEmail => !!e);
        return toThreadSummary(head.threadId, emails.length > 0 ? emails : [head], accountId);
      });
    } else {
      threads = heads.map((email) => toThreadSummary(`${SINGLE}${email.id}`, [email], accountId));
    }

    const next = position + found.ids.length;
    return {
      threads,
      ...(found.ids.length === query.limit ? { nextCursor: String(next) } : {}),
    };
  }

  async getThread(threadId: string, conversations: boolean): Promise<ThreadDetail> {
    await this.start();
    const own = this.accountId;
    const single = threadId.startsWith(SINGLE);
    const target = unscopeId(single ? threadId.slice(SINGLE.length) : threadId, own);
    const accountId = target.accountId;
    // The code hint in the reader: only the own account's mail has codes.
    const codes = accountId === own && verificationSupported(jmapSession());
    // Which assistant wrote a draft: only the own account's drafts, and only where the server knows.
    const aiDrafts = accountId === own && mcpOptionsFrom(jmapSession()) !== null;
    const properties = [
      ...this.messageProperties(),
      ...(codes ? ["verification"] : []),
      ...(aiDrafts ? ["uwuAiDraft"] : []),
    ];

    const using = [
      CORE,
      MAIL,
      ...(supports(WEBMAIL) ? [WEBMAIL] : []),
      ...(codes ? [VERIFICATION] : []),
      ...(aiDrafts ? [MCP] : []),
    ];
    const ids = single
      ? [target.id]
      : ((await one<GetResponse<JmapThread>>("Thread/get", { accountId, ids: [target.id] })).list[0]?.emailIds ?? []);
    let emails = (await this.getEmails(accountId, ids, { properties, fetchAllBodyValues: true }, using)).map((email) =>
      scopeEmail(email, accountId, own),
    );
    if (emails.length === 0) throw new BackendError("not_found", "That mail is gone.");
    if (!conversations && !single) {
      const newest = [...emails].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0]!;
      emails = [newest];
    }
    const oneClick = this.oneClickFor(accountId);
    const messages = emails
      .map((email) => toMessage(email, accountId, this.folderMap, oneClick))
      .sort((a, b) => a.date.localeCompare(b.date));
    return {
      thread: toThreadSummary(threadId, emails, accountId),
      messages,
    };
  }

  async selectionMessages(threadIds: string[], conversations: boolean): Promise<Message[]> {
    await this.start();
    const own = this.accountId;
    const byAccount = new Map<string, { threads: string[]; emails: string[] }>();
    for (const threadId of threadIds) {
      const single = threadId.startsWith(SINGLE);
      const target = unscopeId(single ? threadId.slice(SINGLE.length) : threadId, own);
      const entry = byAccount.get(target.accountId) ?? { threads: [], emails: [] };
      (single ? entry.emails : entry.threads).push(target.id);
      byAccount.set(target.accountId, entry);
    }
    const messages: Message[] = [];
    for (const [accountId, { threads, emails: ids }] of byAccount) {
      const newest = new Set<string>();
      for (let start = 0; start < threads.length; start += QUERY_PAGE) {
        const found = await one<GetResponse<JmapThread>>("Thread/get", {
          accountId,
          ids: threads.slice(start, start + QUERY_PAGE),
        });
        for (const thread of found.list) {
          ids.push(...thread.emailIds);
          if (!conversations) newest.add(thread.id);
        }
      }
      let emails = await this.getEmails(accountId, ids, { properties: this.messageProperties() });
      if (newest.size > 0) {
        // Like getThread: without conversations a thread stands for its newest mail only.
        const kept = new Set<string>();
        emails = [...emails]
          .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
          .filter((email) => !newest.has(email.threadId) || (!kept.has(email.threadId) && !!kept.add(email.threadId)));
      }
      const oneClick = this.oneClickFor(accountId);
      messages.push(
        ...emails.map((email) => toMessage(scopeEmail(email, accountId, own), accountId, this.folderMap, oneClick)),
      );
    }
    return messages;
  }

  async setFlags(messageIds: string[], change: FlagChange): Promise<void> {
    await this.start();
    const patch: Record<string, unknown> = {};
    if (change.seen !== undefined) patch["keywords/$seen"] = change.seen ? true : null;
    if (change.flagged !== undefined) patch["keywords/$flagged"] = change.flagged ? true : null;
    for (const [keyword, on] of Object.entries(change.keywords ?? {})) {
      // Only own keywords: the `$` system ones have their own switches.
      if (/^[a-z0-9._-]{1,64}$/i.test(keyword)) patch[`keywords/${keyword.toLowerCase()}`] = on ? true : null;
    }
    if (Object.keys(patch).length === 0) return;
    const groups = groupByAccount(messageIds, this.accountId);
    for (const [accountId, ids] of groups) {
      await this.updateAll(accountId, ids, patch);
      this.emit({ type: "mail:changed", accountId });
    }
  }

  /** Every id an `Email/query` finds, page by page (a mailbox's unread mail can be many). */
  private async queryAll(accountId: string, filter: Record<string, unknown>): Promise<string[]> {
    const ids: string[] = [];
    // One page past the limit, to tell "exactly at it" from "more".
    for (let page = 0; page <= 200; page += 1) {
      const found = await one<QueryResponse>("Email/query", {
        accountId,
        filter,
        position: ids.length,
        limit: QUERY_PAGE,
        calculateTotal: false,
      });
      if (page === 200 && found.ids.length > 0) break;
      ids.push(...found.ids);
      if (found.ids.length < QUERY_PAGE) return ids;
    }
    // Stopping quietly would report success with mail left over.
    throw new BackendError("invalid_input", "That is more mail than one action can handle.");
  }

  /** Sets the same patch on many mails of one account, a batch per call. */
  private async updateAll(accountId: string, ids: string[], patch: Record<string, unknown>): Promise<void> {
    for (let start = 0; start < ids.length; start += SET_BATCH) {
      const update = Object.fromEntries(ids.slice(start, start + SET_BATCH).map((id) => [id, patch]));
      const response = await one<SetResponse>("Email/set", { accountId, update });
      if (Object.values(response.notUpdated ?? {}).some((problem) => problem.type === "forbidden")) {
        throw new BackendError("forbidden", "The owner of this folder didn't allow that.");
      }
      throwOnError(response);
    }
  }

  async markAllRead(scope: MarkReadScope): Promise<string[]> {
    await this.start();
    await this.loadFolders();
    const own = this.accountId;
    let accountId: string;
    let filter: Record<string, unknown>;
    if (scope.kind === "account") {
      accountId = scope.accountId;
      const folders = this.folders.filter(
        (folder) =>
          folder.accountId === accountId &&
          folder.selectable &&
          folder.role !== "trash" &&
          folder.role !== "junk" &&
          // Folders shared read-only stay as they are.
          folder.rights?.maySetSeen !== false,
      );
      if (folders.length === 0) return [];
      filter = {
        operator: "AND",
        conditions: [
          { notKeyword: "$seen" },
          {
            operator: "OR",
            conditions: folders.map((folder) => ({ inMailbox: unscopeId(folder.id, own).id })),
          },
        ],
      };
    } else {
      const { view } = scope;
      accountId = view.kind === "folder" ? unscopeId(view.folderId, own).accountId : own;
      if (scope.accountIds && !scope.accountIds.includes(accountId)) return [];
      if (view.kind === "folder") this.allowed([view.folderId], "maySetSeen");
      const base = this.filterFor({
        view,
        filter: "all",
        conversations: false,
        limit: 0,
        includeFolderIds: scope.includeFolderIds,
      });
      filter = { operator: "AND", conditions: [base, { notKeyword: "$seen" }] };
    }
    const ids = await this.queryAll(accountId, filter);
    if (ids.length === 0) return [];
    await this.updateAll(accountId, ids, { "keywords/$seen": true });
    this.emit({ type: "mail:changed", accountId });
    return ids.map((id) => scopeId(accountId, id, own));
  }

  /** The own mailbox's Snoozed folder (see lib/snooze), made when asked to and missing. */
  private async snoozedFolder(create: boolean): Promise<Folder | undefined> {
    const find = () =>
      this.folders.find((folder) => folder.accountId === this.accountId && !folder.parentId && isSnoozedFolder(folder));
    const found = find();
    if (found || !create) return found;
    const response = await one<SetResponse>("Mailbox/set", {
      accountId: this.accountId,
      create: { snoozed: { name: SNOOZED_FOLDER, parentId: null } },
    });
    throwOnMailboxError(response);
    await this.loadFolders();
    const made = find();
    if (!made) throw new BackendError("internal", "The server didn't create the Snoozed folder.");
    this.emit({ type: "mail:changed", accountId: this.accountId });
    return made;
  }

  async snoozeMessages(messageIds: string[]): Promise<SnoozedMessage[]> {
    await this.start();
    // Somebody else's mail has no Snoozed folder of ours to wait in.
    this.ownOnly(messageIds);
    await this.loadFolders();
    const own = this.accountId;
    const current = await this.getEmails(
      own,
      messageIds.map((id) => unscopeId(id, own).id),
      { properties: ["id", "mailboxIds", "messageId"] },
    );
    const withHeader = current.filter((email) => bareMessageId(email.messageId?.[0]));
    if (withHeader.length === 0) throw new BackendError("invalid_input", "This mail has no Message-ID to find it by.");
    const folder = (await this.snoozedFolder(true))!;
    const snoozed: SnoozedMessage[] = [];
    const moving: string[] = [];
    for (const email of withHeader) {
      const from = Object.keys(email.mailboxIds).filter((id) => email.mailboxIds[id] && id !== folder.id);
      snoozed.push({
        id: scopeId(own, email.id, own),
        accountId: own,
        headerId: bareMessageId(email.messageId![0]),
        folderId: from[0] ? scopeId(own, from[0], own) : null,
      });
      if (from.length > 0) moving.push(email.id);
    }
    await this.updateAll(own, moving, { mailboxIds: { [folder.id]: true } });
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId: own });
    return snoozed;
  }

  /**
   * Id and Message-ID of every mail in a folder, page by page: a mail missing from the list
   * counts as gone, so the list has to be complete.
   */
  private async headersIn(folderId: string): Promise<{ accountId: string; emails: JmapEmail[] }> {
    const own = this.accountId;
    const { accountId, id } = unscopeId(folderId, own);
    const ids = await this.queryAll(accountId, { inMailbox: id });
    const emails = await this.getEmails(accountId, ids, { properties: ["id", "threadId", "mailboxIds", "messageId"] });
    return { accountId, emails };
  }

  /** `Email/get` for any number of ids: the server takes at most QUERY_PAGE per call. */
  private async getEmails(
    accountId: string,
    ids: string[],
    args: Record<string, unknown>,
    using?: string[],
  ): Promise<JmapEmail[]> {
    const emails: JmapEmail[] = [];
    for (let start = 0; start < ids.length; start += QUERY_PAGE) {
      const found = await one<GetResponse<JmapEmail>>(
        "Email/get",
        { ...args, accountId, ids: ids.slice(start, start + QUERY_PAGE) },
        using,
      );
      emails.push(...found.list);
    }
    return emails;
  }

  async unsnooze(accountId: string, headerId: string, folderId: string | null): Promise<UnsnoozeOutcome> {
    await this.start();
    const own = this.accountId;
    if (accountId !== own) return "waiting";
    await this.loadFolders();
    const snoozed = await this.snoozedFolder(false);
    if (!snoozed) return "gone";
    const { emails } = await this.headersIn(snoozed.id);
    const found = emails.filter((email) => email.messageId?.some((id) => bareMessageId(id) === headerId));
    if (found.length === 0) return "gone";
    const wanted = folderId ? this.folderMap.get(folderId) : undefined;
    const target =
      wanted && wanted.accountId === own && wanted.selectable && !isSnoozedFolder(wanted)
        ? wanted
        : this.folderWithRole("inbox");
    if (!target) return "waiting";
    const update = Object.fromEntries(
      found.map((email) => [email.id, { mailboxIds: { [target.id]: true }, "keywords/$seen": null }]),
    );
    throwOnError(await one<SetResponse>("Email/set", { accountId: own, update }));
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId: own });
    return "moved";
  }

  async folderHeaderIds(folderId: string): Promise<[string, string][]> {
    await this.start();
    const own = this.accountId;
    const { accountId, emails } = await this.headersIn(folderId);
    return emails.flatMap((email): [string, string][] => {
      const header = bareMessageId(email.messageId?.[0]);
      if (!header) return [];
      return [
        [scopeId(accountId, email.threadId, own), header],
        [`${SINGLE}${scopeId(accountId, email.id, own)}`, header],
      ];
    });
  }

  /**
   * Moves mail into one folder and reports where each message came from. Mail stays in its own
   * account: somebody else's folder only takes mail from their own mailbox.
   */
  private async moveTo(
    messageIds: string[],
    targetId: string,
    keywords?: Record<string, unknown>,
  ): Promise<MovedMessage[]> {
    await this.start();
    const own = this.accountId;
    const target = unscopeId(targetId, own);
    const groups = groupByAccount(messageIds, own);
    if ([...groups.keys()].some((accountId) => accountId !== target.accountId)) {
      throw new BackendError("invalid_input", "Mail can only move to folders of its own mailbox.");
    }
    const accountId = target.accountId;
    const current = await this.getEmails(accountId, groups.get(accountId) ?? [], {
      properties: ["id", "mailboxIds", "keywords"],
    });
    const moving: string[] = [];
    const moved: MovedMessage[] = [];
    for (const email of current) {
      const from = Object.keys(email.mailboxIds).filter((id) => email.mailboxIds[id]);
      if (from.includes(target.id) && from.length === 1) continue;
      if (accountId !== own) {
        this.allowed([targetId], "mayAddItems");
        this.allowed(
          from.map((id) => scopeId(accountId, id, own)),
          "mayRemoveItems",
        );
      }
      moving.push(email.id);
      const fromFolderId = from.find((id) => id !== target.id) ?? from[0] ?? "";
      moved.push({ id: scopeId(accountId, email.id, own), fromFolderId: scopeId(accountId, fromFolderId, own) });
    }
    if (moved.length === 0) return [];
    await this.updateAll(accountId, moving, { mailboxIds: { [target.id]: true }, ...(keywords ?? {}) });
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId });
    return moved;
  }

  /** Archive, trash and junk are the account's own: mail somebody shares can't go there. */
  private ownOnly(messageIds: string[]): void {
    if ([...groupByAccount(messageIds, this.accountId).keys()].some((id) => id !== this.accountId)) {
      throw new BackendError("forbidden", "Mail in a shared folder stays in its owner's folders.");
    }
  }

  private folderOrFail(role: Exclude<Folder["role"], null>): Folder {
    const folder = this.folderWithRole(role);
    if (!folder) throw new BackendError("not_found", `This mailbox has no ${role} folder.`);
    return folder;
  }

  async archive(messageIds: string[]): Promise<MovedMessage[]> {
    await this.start();
    this.ownOnly(messageIds);
    return this.moveTo(messageIds, this.folderOrFail("archive").id);
  }

  async trash(messageIds: string[]): Promise<MovedMessage[]> {
    await this.start();
    this.ownOnly(messageIds);
    return this.moveTo(messageIds, this.folderOrFail("trash").id);
  }

  async moveMessages(messageIds: string[], folderId: string): Promise<MovedMessage[]> {
    return this.moveTo(messageIds, folderId);
  }

  async markSpam(messageIds: string[], spam: boolean): Promise<MovedMessage[]> {
    await this.start();
    this.ownOnly(messageIds);
    const target = spam ? this.folderOrFail("junk") : this.folderOrFail("inbox");
    // The keywords teach the server's filter; the move alone would not.
    const keywords = spam
      ? { "keywords/$junk": true, "keywords/$notjunk": null }
      : { "keywords/$junk": null, "keywords/$notjunk": true };
    return this.moveTo(messageIds, target.id, keywords);
  }

  /**
   * Deletes mail for good: the own account's only from its trash, so deleting twice can never take
   * mail elsewhere; a shared folder has no trash of this account, so its mail goes straight away
   * where the owner allows removing it.
   */
  async deleteForever(messageIds: string[]): Promise<number> {
    await this.start();
    const own = this.accountId;
    let count = 0;
    for (const [accountId, ids] of groupByAccount(messageIds, own)) {
      let destroy = ids;
      if (accountId === own) {
        const trash = this.folderOrFail("trash");
        const current = await this.getEmails(accountId, ids, { properties: ["id", "mailboxIds"] });
        destroy = current.filter((email) => email.mailboxIds[trash.id] === true).map((email) => email.id);
      } else {
        const current = await this.getEmails(accountId, ids, { properties: ["id", "mailboxIds"] });
        const folders = current.flatMap((email) =>
          Object.keys(email.mailboxIds).map((id) => scopeId(accountId, id, own)),
        );
        this.allowed(folders, "mayRemoveItems");
      }
      if (destroy.length === 0) continue;
      for (let start = 0; start < destroy.length; start += SET_BATCH) {
        const response = await one<SetResponse>("Email/set", {
          accountId,
          destroy: destroy.slice(start, start + SET_BATCH),
        });
        if (Object.values(response.notDestroyed ?? {}).some((problem) => problem.type === "forbidden")) {
          throw new BackendError("forbidden", "The owner of this folder didn't allow that.");
        }
        count += response.destroyed?.length ?? 0;
      }
      this.emit({ type: "mail:changed", accountId });
    }
    await this.loadFolders();
    return count;
  }

  async blockedSenders(): Promise<BlockedSender[]> {
    await this.start();
    if (!supports(SENDERS)) return [];
    const response = await one<GetResponse<JmapSenderEntry>>("SenderList/get", { ids: null }, [CORE, SENDERS]);
    return response.list
      .filter((entry) => entry.action === "block")
      .map((entry) => ({ entry: entry.value, accountId: this.accountId, serverId: entry.id }));
  }

  async blockSender(entry: string): Promise<BlockedSender> {
    await this.start();
    if (!supports(SENDERS)) throw new BackendError("not_supported", "This server can't block senders.");
    const response = await one<SetResponse>("SenderList/set", { create: { new: { value: entry, action: "block" } } }, [
      CORE,
      SENDERS,
    ]);
    throwOnError(response);
    const created = response.created?.new;
    return { entry, accountId: this.accountId, serverId: created?.id ?? null };
  }

  async unblockSender(sender: BlockedSender): Promise<void> {
    await this.start();
    if (!sender.serverId) return;
    throwOnError(await one<SetResponse>("SenderList/set", { destroy: [sender.serverId] }, [CORE, SENDERS]));
  }

  /** Whether the server does the one-click unsubscribe (RFC 8058) for mail of this account. */
  private oneClickFor(accountId: string): boolean {
    const account = jmapSession().accounts[accountId];
    return supports(UNSUBSCRIBE) && !!account && UNSUBSCRIBE in account.accountCapabilities;
  }

  /**
   * Unsubscribing from a newsletter.
   *
   * Where the server offers it, it does the one-click POST (RFC 8058) itself: a page in a browser
   * can't, and the server sends it through the same guards as remote pictures, without cookies,
   * only for a link a valid DKIM signature vouches for. Mail it can't do that for goes the old way:
   * a mail where the header names an address, otherwise the sender's page opens.
   */
  async unsubscribe(messageId: string, options: { oneClick?: boolean } = {}): Promise<UnsubscribeOutcome> {
    await this.start();
    const target = unscopeId(messageId, this.accountId);
    const response = await one<GetResponse<JmapEmail>>("Email/get", {
      accountId: target.accountId,
      ids: [target.id],
      properties: ["id", "to", "subject", "header:List-Unsubscribe:asURLs", "header:List-Unsubscribe-Post:asText"],
    });
    const email = response.list[0];
    if (!email) throw new BackendError("not_found", "That mail is gone.");
    const found = toUnsubscribe(email, this.oneClickFor(target.accountId));
    if (!found) throw new BackendError("not_supported", "This mail says nothing about unsubscribing.");

    return runUnsubscribe(
      found,
      {
        oneClick: () => this.oneClickUnsubscribe(target.accountId, target.id),
        sendMail: async (mail) => {
          const identities = await this.listIdentities();
          // From the address the newsletter went to, where that is one of ours.
          const wentTo = (email.to ?? []).map((entry) => entry.email.toLowerCase());
          const from =
            identities.find((identity) => wentTo.includes(identity.email.toLowerCase())) ??
            identities.find((identity) => identity.primary);
          await this.send({
            accountId: this.accountId,
            to: [{ email: mail.address }],
            cc: [],
            bcc: [],
            subject: mail.subject,
            text: "unsubscribe",
            html: "",
            attachments: [],
            ...(from ? { fromEmail: from.email } : {}),
          });
        },
      },
      options.oneClick !== false,
    );
  }

  /** `Email/unsubscribe`: the server POSTs `List-Unsubscribe=One-Click` to the sender's link. */
  private async oneClickUnsubscribe(accountId: string, emailId: string): Promise<OneClickResult> {
    try {
      await call([["Email/unsubscribe", { accountId, emailId }, "u"]], [CORE, MAIL, UNSUBSCRIBE]);
      return { kind: "done" };
    } catch (error) {
      return oneClickResultOf(error);
    }
  }

  async inboxMessagesFrom(email: string): Promise<string[]> {
    await this.start();
    const inbox = this.folderWithRole("inbox");
    if (!inbox) return [];
    const response = await one<QueryResponse>("Email/query", {
      filter: { operator: "AND", conditions: [{ inMailbox: inbox.id }, { from: email }] },
      sort: [{ property: "receivedAt", isAscending: false }],
      limit: 200,
      calculateTotal: false,
    });
    return response.ids;
  }

  /** The JMAP object for a message we are about to save or send. */
  private async buildEmail(
    message: OutgoingMessage,
    mailboxId: string,
    draft: boolean,
  ): Promise<Record<string, unknown>> {
    const identities = await this.listIdentities();
    const from = message.fromEmail
      ? identities.find((identity) => identity.email.toLowerCase() === message.fromEmail?.toLowerCase())
      : identities.find((identity) => identity.primary);
    if (!from) throw new BackendError("invalid_input", "That sender address isn't set up for this mailbox.");

    const attachments: Record<string, unknown>[] = [];
    for (const attachment of message.attachments) {
      // A blob the account already has (saved before, or forwarded) is not uploaded again; one from
      // another account (a shared mailbox's mail) can't be used in this one's mail, so it is copied.
      let blobId: string;
      if (attachment.source.kind === "blob" && (attachment.source.accountId ?? this.accountId) === this.accountId) {
        blobId = attachment.source.blobId;
      } else if (attachment.source.kind === "blob") {
        const blob = await downloadBlob(attachment.source.blobId, attachment.filename, attachment.source.accountId);
        blobId = (await uploadBlob(blob, attachment.mimeType)).blobId;
      } else {
        const bytes = Uint8Array.from(atob(attachment.source.data), (char) => char.charCodeAt(0));
        blobId = (await uploadBlob(new Blob([bytes], { type: attachment.mimeType }), attachment.mimeType)).blobId;
      }
      attachments.push({
        blobId,
        name: attachment.filename,
        type: attachment.mimeType,
        disposition: "attachment",
      });
    }

    const object: Record<string, unknown> = {
      mailboxIds: { [mailboxId]: true },
      keywords: draft ? { $draft: true, $seen: true } : { $seen: true },
      from: [{ name: from.name || null, email: from.email }],
      to: message.to.map((address) => ({ name: address.name ?? null, email: address.email })),
      cc: message.cc.map((address) => ({ name: address.name ?? null, email: address.email })),
      bcc: message.bcc.map((address) => ({ name: address.name ?? null, email: address.email })),
      subject: message.subject,
      bodyValues: {
        text: { value: message.text },
        html: { value: message.html },
      },
      textBody: [{ partId: "text", type: "text/plain" }],
      htmlBody: [{ partId: "html", type: "text/html" }],
      ...(attachments.length > 0 ? { attachments } : {}),
    };
    // The draft key is the message id, so every version of one draft replaces the last.
    if (message.draftKey) object.messageId = [message.draftKey];
    if (message.inReplyTo) {
      // The answered mail may lie in a folder somebody shares; the answer is this account's own.
      const answered = unscopeId(message.inReplyTo, this.accountId);
      const original = await one<GetResponse<JmapEmail>>("Email/get", {
        accountId: answered.accountId,
        ids: [answered.id],
        properties: ["messageId", "references"],
      });
      const parent = original.list[0];
      const parentId = parent?.messageId?.[0];
      if (parentId) {
        object.inReplyTo = [parentId];
        object.references = [...(parent?.references ?? []), parentId];
      }
    }
    return object;
  }

  private identityIdFor(email: string | undefined, identities: Identity[]): string {
    const found = email
      ? identities.find((identity) => identity.email.toLowerCase() === email.toLowerCase())
      : identities.find((identity) => identity.primary);
    if (!found) throw new BackendError("invalid_input", "That sender address isn't set up for this mailbox.");
    return found.id;
  }

  /**
   * Stores the mail and submits it in one request. The server holds the submission back for the
   * person's undo window (or until `options.sendAt`) and moves the mail to Sent right away; the
   * receipt says until when it can still be taken back with `cancelSend`.
   */
  async send(message: OutgoingMessage, options: SendOptions = {}): Promise<SendReceipt> {
    await this.start();
    const drafts = this.folderOrFail("drafts");
    const sent = this.folderOrFail("sent");
    const identities = await this.listIdentities();
    const email = await this.buildEmail(message, drafts.id, true);
    const envelope = {
      mailFrom: { email: message.fromEmail ?? identities.find((i) => i.primary)?.email ?? "" },
      rcptTo: [...message.to, ...message.cc, ...message.bcc].map((address) => ({ email: address.email })),
    };
    if (envelope.rcptTo.length === 0) throw new BackendError("invalid_input", "There is nobody to send this to.");
    // The server would refuse them one by one and send to the rest; nobody is left out quietly.
    const outside = undeliverableRecipients([...message.to, ...message.cc, ...message.bcc], await this.sendPolicy());
    if (outside.length > 0) {
      throw new BackendError(
        "internal_only",
        `This account may only send to addresses on this server: ${outside.map((a) => a.email).join(", ")}`,
      );
    }
    const later = options.sendAt ? { sendAt: submissionSendAt(options.sendAt) } : {};
    if (later.sendAt && (await this.maxSendDelay()) === 0) {
      throw new BackendError("not_supported", "This server can't send mail later.");
    }

    const body = await call(
      [
        ["Email/set", { accountId: this.accountId, create: { draft: email } }, "e"],
        [
          "EmailSubmission/set",
          {
            accountId: this.accountId,
            create: {
              send: {
                emailId: "#draft",
                identityId: this.identityIdFor(message.fromEmail, identities),
                envelope,
                ...later,
              },
            },
            onSuccessUpdateEmail: {
              "#send": {
                [`mailboxIds/${drafts.id}`]: null,
                [`mailboxIds/${sent.id}`]: true,
                "keywords/$draft": null,
              },
            },
          },
          "s",
        ],
      ],
      [CORE, MAIL, SUBMISSION],
    );
    throwOnError(responseOf<SetResponse>(body, "e"));
    const submitted = responseOf<SetResponse>(body, "s");
    throwOnError(submitted);
    const created = submitted.created?.send as JmapCreatedSubmission | undefined;
    if (!created) throw new BackendError("internal", "The server didn't take the mail.");
    // An earlier version of this draft, from another device or a previous save.
    if (message.draftKey) await this.destroyDrafts(message.draftKey, drafts.id);
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId: this.accountId });
    const receipt = submissionReceipt(created);
    if (receipt.pending) this.emit({ type: "scheduled:changed" });
    return receipt;
  }

  /**
   * Stops a held-back mail. The server already moved it to Sent when it took it, so it goes back
   * into Drafts here, as a draft again, and comes back for the composer.
   */
  async cancelSend(submissionId: string): Promise<DraftContent> {
    await this.start();
    const drafts = this.folderOrFail("drafts");
    const body = await call(
      [
        ["EmailSubmission/get", { accountId: this.accountId, ids: [submissionId], properties: ["id", "emailId"] }, "g"],
        [
          "EmailSubmission/set",
          { accountId: this.accountId, update: { [submissionId]: { undoStatus: "canceled" } } },
          "c",
        ],
      ],
      [CORE, MAIL, SUBMISSION],
    );
    const cancelled = responseOf<SetResponse>(body, "c");
    const problem = cancelled.notUpdated?.[submissionId];
    if (problem?.type === "cannotUnsend") throw new BackendError("too_late", "This mail is already on its way.");
    if (problem?.type === "notFound") throw new BackendError("too_late", "This mail is already on its way.");
    throwOnError(cancelled);
    const emailId = responseOf<GetResponse<JmapSubmission>>(body, "g").list[0]?.emailId;
    if (!emailId) throw new BackendError("not_found", "The mail is gone.");
    throwOnError(
      await one<SetResponse>("Email/set", {
        update: { [emailId]: { mailboxIds: { [drafts.id]: true }, "keywords/$draft": true, "keywords/$seen": true } },
      }),
    );
    await this.loadFolders();
    this.emit({ type: "mail:changed", accountId: this.accountId });
    this.emit({ type: "scheduled:changed" });
    return this.openDraft(emailId);
  }

  async scheduledSends(): Promise<ScheduledSend[]> {
    await this.start();
    if ((await this.maxSendDelay()) === 0) return [];
    const accountId = this.accountId;
    const body = await call(
      [
        ["EmailSubmission/query", { accountId, filter: { undoStatus: "pending" } }, "q"],
        [
          "EmailSubmission/get",
          {
            accountId,
            "#ids": { resultOf: "q", name: "EmailSubmission/query", path: "/ids" },
            properties: ["id", "emailId", "sendAt", "undoStatus", "envelope"],
          },
          "g",
        ],
        [
          "Email/get",
          {
            accountId,
            "#ids": { resultOf: "g", name: "EmailSubmission/get", path: "/list/*/emailId" },
            properties: ["id", "subject", "to"],
          },
          "e",
        ],
      ],
      [CORE, MAIL, SUBMISSION],
    );
    return scheduledFrom(
      responseOf<GetResponse<JmapSubmission>>(body, "g").list,
      responseOf<GetResponse<JmapEmail>>(body, "e").list,
    );
  }

  async maxSendDelay(): Promise<number> {
    await this.start();
    return maxDelayOf(accountCapability(SUBMISSION));
  }

  async maxUploadSize(): Promise<number> {
    await this.start();
    const limit = (jmapSession().capabilities[CORE] as { maxSizeUpload?: unknown } | undefined)?.maxSizeUpload;
    return typeof limit === "number" && limit > 0 ? limit : 0;
  }

  /** Read from the session, which the server changes when an administrator flips the limit. */
  async sendPolicy(): Promise<SendPolicy> {
    await this.start();
    return sendPolicyOf(accountCapability(SUBMISSION));
  }

  /** The admin's tracker rules from the session; null where the server says nothing. */
  async trackerPolicy(): Promise<TrackerPolicy | null> {
    await this.start();
    const found = (jmapSession().capabilities[REMOTE] as { trackers?: unknown } | undefined)?.trackers;
    if (!found || typeof found !== "object") return null;
    const { block, enforced, extra } = found as Record<string, unknown>;
    if (typeof block !== "boolean" || typeof enforced !== "boolean") return null;
    if (!Array.isArray(extra) || !extra.every((item) => typeof item === "string")) return null;
    return { block, enforced, extra: extra as string[] };
  }

  /** Every draft carrying this key, newest first. */
  private async draftsWithKey(draftKey: string, draftsId: string): Promise<JmapEmail[]> {
    const body = await call([
      [
        "Email/query",
        {
          accountId: this.accountId,
          filter: { operator: "AND", conditions: [{ inMailbox: draftsId }, { hasKeyword: "$draft" }] },
          sort: [{ property: "receivedAt", isAscending: false }],
          limit: 50,
          calculateTotal: false,
        },
        "q",
      ],
      [
        "Email/get",
        {
          accountId: this.accountId,
          "#ids": { resultOf: "q", name: "Email/query", path: "/ids" },
          properties: ["id", "messageId", "receivedAt"],
        },
        "e",
      ],
    ]);
    // Servers don't filter by this header reliably, so the comparison happens here.
    const wanted = bareMessageId(draftKey);
    return responseOf<GetResponse<JmapEmail>>(body, "e").list.filter(
      (email) => bareMessageId(email.messageId?.[0]) === wanted,
    );
  }

  private async destroyDrafts(draftKey: string, draftsId: string, keep?: string): Promise<void> {
    const found = await this.draftsWithKey(draftKey, draftsId);
    const destroy = found.map((email) => email.id).filter((id) => id !== keep);
    if (destroy.length > 0) await one<SetResponse>("Email/set", { destroy });
  }

  /** Writes the newest version of a draft and removes every older one with the same key. */
  async saveDraft(draft: OutgoingMessage): Promise<DraftSaveResult> {
    await this.start();
    const drafts = this.folderOrFail("drafts");
    const key = draft.draftKey ?? `uwu-${crypto.randomUUID()}@webmail.local`;
    const email = await this.buildEmail({ ...draft, draftKey: key }, drafts.id, true);
    const response = await one<SetResponse>("Email/set", { create: { draft: email } });
    throwOnError(response);
    const created = response.created?.draft;
    if (!created) throw new BackendError("internal", "The server didn't keep the draft.");
    const attachments = await this.storedAttachments(created.id, draft.attachments);
    // A part's blob lives only as long as its mail: the older drafts go once nothing points at them.
    // shortcut: while the new parts can't be read, older drafts stay (one per save), cleaned up on the next good save.
    if (attachments || !draft.attachments.some((attachment) => attachment.source.kind === "blob")) {
      await this.destroyDrafts(key, drafts.id, created.id);
    }
    this.emit({ type: "mail:changed", accountId: this.accountId });
    return { draftKey: key, savedAt: new Date().toISOString(), emailId: created.id, attachments };
  }

  /** The saved draft's own parts in place of the uploads, which expire; undefined if they can't be matched. */
  private async storedAttachments(
    emailId: string,
    attachments: OutgoingAttachment[],
  ): Promise<OutgoingAttachment[] | undefined> {
    if (attachments.length === 0) return undefined;
    const stored = await one<GetResponse<JmapEmail>>("Email/get", {
      ids: [emailId],
      properties: ["attachments"],
    }).catch(() => null);
    const parts = (stored?.list[0]?.attachments ?? []).filter((part) => !!part.blobId);
    if (parts.length !== attachments.length) return undefined;
    return attachments.map((attachment, index) => ({
      ...attachment,
      source: { kind: "blob" as const, blobId: parts[index]!.blobId! },
    }));
  }

  async deleteDraft(_accountId: string, draftKey: string): Promise<void> {
    await this.start();
    const drafts = this.folderWithRole("drafts");
    if (!drafts) return;
    await this.destroyDrafts(draftKey, drafts.id);
    this.emit({ type: "mail:changed", accountId: this.accountId });
  }

  async openDraft(messageId: string): Promise<DraftContent> {
    await this.start();
    const response = await one<GetResponse<JmapEmail>>(
      "Email/get",
      { ids: [messageId], properties: this.messageProperties(), fetchAllBodyValues: true },
      supports(WEBMAIL) ? [CORE, MAIL, WEBMAIL] : [CORE, MAIL],
    );
    const email = response.list[0];
    if (!email) throw new BackendError("not_found", "That draft is gone.");
    const message = toMessage(email, this.accountId, this.folderMap);
    // The draft's own parts, used as they are: the next save stores them without a download.
    const attachments = message.attachments
      .filter((part) => !part.inline)
      .map((attachment) => ({
        filename: attachment.filename,
        mimeType: attachment.mimeType,
        size: attachment.size,
        source: { kind: "blob" as const, blobId: this.splitAttachmentId(attachment.id).blobId },
      }));
    return {
      accountId: this.accountId,
      fromEmail: message.from.email || null,
      draftKey: email.messageId?.[0] ?? null,
      to: message.to,
      cc: message.cc,
      // Bcc recipients saved with the draft come back too, so continuing a draft does not silently
      // send without them (security-audit W-10).
      bcc: toAddresses(email.bcc),
      subject: message.subject,
      // A draft without HTML is plain text, and plain text is not markup: the reader escapes it
      // the same way before it shows it.
      html: message.bodyHtml ?? (message.bodyText ? textToHtml(message.bodyText) : ""),
      // Sending looks the answered mail up again, so a reopened reply keeps its threading.
      inReplyTo: await this.answeredMailOf(email),
      attachments,
    };
  }

  /** The mail a saved draft answers, looked up in the draft's conversation. */
  private async answeredMailOf(draft: JmapEmail): Promise<string | null> {
    if (!draft.inReplyTo?.length || !draft.threadId) return null;
    try {
      const body = await call([
        ["Thread/get", { accountId: this.accountId, ids: [draft.threadId] }, "t"],
        [
          "Email/get",
          {
            accountId: this.accountId,
            "#ids": { resultOf: "t", name: "Thread/get", path: "/list/*/emailIds" },
            properties: ["id", "messageId"],
          },
          "e",
        ],
      ]);
      return answeredMail(draft, responseOf<GetResponse<JmapEmail>>(body, "e").list);
    } catch {
      // The draft itself is there; it only goes on as a new mail, as it did before.
      return null;
    }
  }

  async birthdayImportAvailable(): Promise<boolean> {
    await this.start();
    return supports(BIRTHDAYS) && supports(CALENDARS) && supports(CONTACTS);
  }

  async scanBirthdays(): Promise<BirthdayScan> {
    await this.start();
    if (!supports(BIRTHDAYS)) throw new BackendError("not_supported", "This server doesn't move birthdays.");
    return scanFrom(await one<Record<string, unknown>>("Birthdays/scan", {}, [CORE, BIRTHDAYS]));
  }

  async importBirthdays(entries: BirthdayImportEntry[]): Promise<BirthdayImportResult> {
    await this.start();
    if (!supports(BIRTHDAYS)) throw new BackendError("not_supported", "This server doesn't move birthdays.");
    const result: BirthdayImportResult = { imported: [], failed: [] };
    // The server takes a few hundred at once; more go in turns.
    for (let start = 0; start < entries.length; start += BIRTHDAYS_PER_IMPORT) {
      const part = entries.slice(start, start + BIRTHDAYS_PER_IMPORT);
      const response = await one<Record<string, unknown>>("Birthdays/import", { entries: importEntries(part) }, [
        CORE,
        BIRTHDAYS,
      ]);
      const done = importResultFrom(response);
      result.imported.push(...done.imported);
      result.failed.push(...done.failed);
    }
    if (result.imported.length > 0) {
      this.emit({ type: "calendar:changed" });
      this.emit({ type: "contacts:changed" });
    }
    return result;
  }

  async calendarsAvailable(): Promise<boolean> {
    await this.start();
    return supports(CALENDARS);
  }

  private calendarCall<T>(name: string, args: Record<string, unknown>): Promise<T> {
    return one<T>(name, args, [CORE, CALENDARS]);
  }

  async calendars(): Promise<CalendarInfo[]> {
    await this.start();
    const response = await this.calendarCall<GetResponse<JmapCalendar>>("Calendar/get", {
      ids: null,
      properties: CALENDAR_PROPERTIES,
    });
    return response.list
      .map((calendar) => toCalendarInfo(calendar, this.accountId))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  async createCalendar(input: { name: string; color: string | null }): Promise<CalendarInfo> {
    await this.start();
    const response = await this.calendarCall<SetResponse>("Calendar/set", {
      create: { new: { name: input.name, color: input.color, isVisible: true } },
    });
    throwOnError(response);
    const id = response.created?.new?.id;
    if (!id) throw new BackendError("internal", "The server didn't create the calendar.");
    this.emit({ type: "calendar:changed" });
    const created = (await this.calendars()).find((calendar) => calendar.id === id);
    return (
      created ?? {
        id,
        accountId: this.accountId,
        name: input.name,
        color: input.color,
        isDefault: false,
        isVisible: true,
        sortOrder: 0,
        mayWrite: true,
        mayDelete: true,
      }
    );
  }

  async updateCalendar(id: string, patch: { name?: string; color?: string | null; isVisible?: boolean }) {
    await this.start();
    throwOnError(await this.calendarCall<SetResponse>("Calendar/set", { update: { [id]: patch } }));
    this.emit({ type: "calendar:changed" });
  }

  async deleteCalendar(id: string): Promise<void> {
    await this.start();
    throwOnError(await this.calendarCall<SetResponse>("Calendar/set", { destroy: [id], onDestroyRemoveEvents: true }));
    this.emit({ type: "calendar:changed" });
  }

  async setDefaultCalendar(id: string): Promise<void> {
    await this.start();
    throwOnError(
      await this.calendarCall<SetResponse>("Calendar/set", { update: { [id]: {} }, onSuccessSetIsDefault: id }),
    );
    this.emit({ type: "calendar:changed" });
  }

  /**
   * One request for the calendars, the expanded query and its occurrences, and a second one for
   * the rules of the series among them, which expanded instances don't carry.
   */
  async calendarEvents(from: string, to: string, timeZone: string): Promise<CalendarOccurrence[]> {
    await this.start();
    const accountId = this.accountId;
    const prm = this.prm() !== null;
    const body = await call(
      [
        ["Calendar/get", { accountId, ids: null, properties: CALENDAR_PROPERTIES }, "c"],
        [
          "CalendarEvent/query",
          {
            accountId,
            filter: { after: from, before: to },
            sort: [{ property: "start", isAscending: true }],
            expandRecurrences: true,
            timeZone,
            limit: 5000,
          },
          "q",
        ],
        [
          "CalendarEvent/get",
          {
            accountId,
            "#ids": { resultOf: "q", name: "CalendarEvent/query", path: "/ids" },
            properties: prm ? [...EVENT_PROPERTIES, "uwuPrm"] : EVENT_PROPERTIES,
            timeZone,
          },
          "e",
        ],
      ],
      prm ? [CORE, CALENDARS, PRM] : [CORE, CALENDARS],
    );
    const calendars = new Map(
      responseOf<GetResponse<JmapCalendar>>(body, "c").list.map((calendar) => [
        calendar.id,
        toCalendarInfo(calendar, accountId),
      ]),
    );
    const events = responseOf<GetResponse<JmapCalendarEvent>>(body, "e").list;
    const ownAddresses = await this.ownAddresses();
    const baseIds = [...new Set(events.map((event) => event.baseEventId).filter((id): id is string => !!id))];
    const bases = new Map<string, JmapCalendarEvent>();
    if (baseIds.length > 0) {
      const found = await this.calendarCall<GetResponse<JmapCalendarEvent>>("CalendarEvent/get", {
        ids: baseIds,
        properties: RULE_PROPERTIES,
      });
      for (const base of found.list) bases.set(base.id, base);
    }
    // One event the server sent malformed (an unreadable time, an unknown time zone) is left out
    // instead of failing the whole range (security-audit W-27).
    return events.flatMap((event) => {
      try {
        return [
          toOccurrence(event, {
            accountId,
            viewerZone: timeZone,
            calendar: calendars.get(Object.keys(event.calendarIds)[0] ?? ""),
            base: event.baseEventId ? bases.get(event.baseEventId) : undefined,
            ownAddresses,
          }),
        ];
      } catch {
        return [];
      }
    });
  }

  async createEvent(input: EventInput): Promise<string> {
    await this.start();
    const response = await this.calendarCall<SetResponse>("CalendarEvent/set", {
      create: { new: newEventObject(input, deviceTimeZone()) },
    });
    throwOnError(response);
    const id = response.created?.new?.id;
    if (!id) throw new BackendError("internal", "The server didn't keep the event.");
    this.emit({ type: "calendar:changed" });
    return id;
  }

  async updateEvent(eventId: string, input: EventInput, occurrenceStart?: string): Promise<void> {
    await this.start();
    const found = await this.calendarCall<GetResponse<JmapCalendarEvent>>("CalendarEvent/get", {
      ids: [eventId],
      properties: EDIT_PROPERTIES,
    });
    const current = found.list[0];
    if (!current) throw new BackendError("not_found", "That event is gone.");
    const patch = eventPatch(current, input, deviceTimeZone(), occurrenceStart);
    if (Object.keys(patch).length === 0) return;
    throwOnError(await this.calendarCall<SetResponse>("CalendarEvent/set", { update: { [eventId]: patch } }));
    this.emit({ type: "calendar:changed" });
  }

  /** An instance of a series goes by its own (synthetic) id: the server records the exception. */
  async deleteEvent(occurrenceId: string, scope: EventDeleteScope): Promise<void> {
    await this.start();
    let target = occurrenceId;
    if (scope === "series") {
      const found = await this.calendarCall<GetResponse<JmapCalendarEvent>>("CalendarEvent/get", {
        ids: [occurrenceId],
        properties: ["id", "baseEventId"],
      });
      target = found.list[0]?.baseEventId ?? occurrenceId;
    }
    throwOnError(await this.calendarCall<SetResponse>("CalendarEvent/set", { destroy: [target] }));
    this.emit({ type: "calendar:changed" });
  }

  /** Every address of the account, to find it among an event's participants. */
  private async ownAddresses(): Promise<string[]> {
    try {
      return (await this.listIdentities()).map((identity) => identity.email);
    } catch {
      return [];
    }
  }

  /**
   * Answers an invitation: the account's participant gets the status, and the server tells the
   * organizer (iTIP), straight into their calendar on this server or by mail elsewhere.
   */
  async respondToInvitation(eventId: string, participantKey: string, status: ParticipationStatus): Promise<void> {
    await this.start();
    const response = await one<SetResponse>(
      "CalendarEvent/set",
      {
        update: { [eventId]: { [`participants/${participantKey}/participationStatus`]: status } },
        sendSchedulingMessages: true,
      },
      [CORE, CALENDARS],
    );
    throwOnError(response);
    this.emit({ type: "calendar:changed" });
  }

  /**
   * The scheduling message a mail carries: its iCalendar part names the event by UID, and the
   * server put that event into the calendar (or updated it) when the mail arrived — if the mail
   * came from who may send it. What is shown is always the stored event; the mail itself only
   * says which one, and whether its sender matches (see schedulingMailVerified). Null when there
   * is none, or the account has no part in it.
   */
  async mailInvitation(messageId: string): Promise<MailScheduling | null> {
    await this.start();
    if (!supports(CALENDARS)) return null;
    const target = unscopeId(messageId, this.accountId);
    // Only the account's own mail: a shared folder's invitations are its owner's.
    if (target.accountId !== this.accountId) return null;
    const found = await one<GetResponse<JmapEmail>>("Email/get", {
      ids: [target.id],
      properties: ["id", "from", "attachments"],
    });
    const email = found.list[0];
    const part = (email?.attachments ?? []).find(
      (entry) =>
        !!entry.blobId &&
        ((entry.type ?? "").toLowerCase().startsWith("text/calendar") || /\.ics$/i.test(entry.name ?? "")),
    );
    if (!email || !part?.blobId) return null;
    const text = await (await downloadBlob(part.blobId, part.name ?? "invite.ics")).text();
    const ics = icsInvitation(text);
    if (!ics) return null;
    const body = await call(
      [
        ["CalendarEvent/query", { accountId: this.accountId, filter: { uid: ics.uid }, limit: 1 }, "q"],
        [
          "CalendarEvent/get",
          {
            accountId: this.accountId,
            "#ids": { resultOf: "q", name: "CalendarEvent/query", path: "/ids" },
            properties: [
              "id",
              "baseEventId",
              "isOrigin",
              "title",
              "start",
              "showWithoutTime",
              "utcStart",
              "participants",
              "organizerCalendarAddress",
              "status",
            ],
          },
          "g",
        ],
      ],
      [CORE, CALENDARS],
    );
    const event = responseOf<GetResponse<JmapCalendarEvent>>(body, "g").list[0];
    if (!event) return null;
    const from = email.from?.[0]?.email ?? null;
    // From the organizer by its From, and — for a cancellation — borne out by the calendar (W-33).
    const verified = schedulingMailVerified(ics, from, event) && cancellationApplied(ics, event);
    const allDay = event.showWithoutTime === true;
    const shared = {
      title: event.title ?? "",
      start: allDay ? event.start.slice(0, 10) : (event.utcStart ?? null),
      allDay,
      method: schedulingMethod(ics.method),
      verified,
    };
    const own = await this.ownAddresses();

    if (ics.method === "REPLY") {
      // An answer only matters for the account's own event.
      const organizer = (event.organizerCalendarAddress ?? "")
        .replace(/^mailto:/i, "")
        .trim()
        .toLowerCase();
      const organizing = event.isOrigin === true || own.some((address) => address.toLowerCase() === organizer);
      if (!organizing || !from) return null;
      const answered = participantWith(event, from);
      return {
        kind: "reply",
        ...shared,
        attendee: answered?.participant.name?.trim() || from,
        attendeeEmail: from.toLowerCase(),
        status: answered ? statusOf(answered.participant) : "needs-action",
      };
    }

    const invitation = invitationOf(event, own);
    if (!invitation) return null;
    return {
      kind: "invitation",
      ...invitation,
      ...shared,
      // Only the calendar's word counts: the server cancels the stored event when the organizer's
      // cancellation really comes from them, and the webmail can't tell a forged From (W-33).
      cancelled: event.status === "cancelled",
    };
  }

  async shareCalendar(calendarId: string, personId: string, level: ShareLevel | null): Promise<void> {
    await this.start();
    throwOnError(
      await this.calendarCall<SetResponse>("Calendar/set", {
        update: { [calendarId]: { [`shareWith/${personId}`]: level ? calendarRightsFor(level) : null } },
      }),
    );
    this.emit({ type: "calendar:changed" });
  }

  async mailRulesAvailable(): Promise<boolean> {
    await this.start();
    return supports(SIEVE);
  }

  private async sieveScripts(): Promise<JmapSieveScript[]> {
    const response = await one<GetResponse<JmapSieveScript>>("SieveScript/get", { ids: null }, [CORE, SIEVE]);
    return response.list;
  }

  private async rulesScript(): Promise<JmapSieveScript | null> {
    return (await this.sieveScripts()).find((script) => script.name === RULES_SCRIPT) ?? null;
  }

  async mailRules(): Promise<{ script: string | null; active: boolean; otherActive: string | null }> {
    await this.start();
    if (!supports(SIEVE)) throw new BackendError("not_supported", "This server has no mail rules.");
    const scripts = await this.sieveScripts();
    const found = scripts.find((script) => script.name === RULES_SCRIPT) ?? null;
    // Saving activates "UwUMail", and the server runs one script: say which one that would stop.
    const other = scripts.find((script) => script.isActive && script.name !== RULES_SCRIPT);
    const otherActive = other ? (other.name ?? "") : null;
    if (!found) return { script: null, active: false, otherActive };
    const blob = await downloadBlob(found.blobId, `${RULES_SCRIPT}.sieve`);
    return { script: await blob.text(), active: found.isActive, otherActive };
  }

  private async uploadScript(script: string): Promise<string> {
    const uploaded = await uploadBlob(new Blob([script], { type: SIEVE_TYPE }), SIEVE_TYPE);
    return uploaded.blobId;
  }

  async validateMailRules(script: string): Promise<string | null> {
    await this.start();
    const blobId = await this.uploadScript(script);
    const response = await one<{ error: { type: string; description?: string } | null }>(
      "SieveScript/validate",
      { blobId },
      [CORE, SIEVE],
    );
    return response.error ? (response.error.description ?? response.error.type) : null;
  }

  async saveMailRules(script: string): Promise<void> {
    await this.start();
    const blobId = await this.uploadScript(script);
    const existing = await this.rulesScript();
    const response = await one<SetResponse>(
      "SieveScript/set",
      existing
        ? { update: { [existing.id]: { blobId } }, onSuccessActivateScript: existing.id }
        : { create: { rules: { name: RULES_SCRIPT, blobId } }, onSuccessActivateScript: "#rules" },
      [CORE, SIEVE],
    );
    const problem = Object.values(response.notCreated ?? {})[0] ?? Object.values(response.notUpdated ?? {})[0] ?? null;
    if (problem) {
      throw new BackendError(
        problem.type === "invalidSieve" || problem.type === "tooLarge" ? "invalid_input" : "internal",
        problem.description ?? problem.type,
      );
    }
  }

  async contactsAvailable(): Promise<boolean> {
    await this.start();
    return supports(CONTACTS);
  }

  private contactCall<T>(name: string, args: Record<string, unknown>): Promise<T> {
    return one<T>(name, args, this.prm() ? [CORE, CONTACTS, PRM] : [CORE, CONTACTS]);
  }

  /** The PRM of the own account; the private card properties only exist with it. */
  private prm(): PrmAccount | null {
    return supports(PRM) ? accountCapability<PrmAccount>(PRM) : null;
  }

  private cardProperties(): string[] {
    return this.prm() ? [...CARD_PROPERTIES, ...PRM_CARD_PROPERTIES] : CARD_PROPERTIES;
  }

  private entryCall<T>(name: string, args: Record<string, unknown>): Promise<T> {
    if (!this.prm()) throw new BackendError("not_supported", "This server keeps no notes on contacts.");
    return one<T>(name, args, [CORE, PRM]);
  }

  async addressBooks(): Promise<AddressBookInfo[]> {
    await this.start();
    const response = await this.contactCall<GetResponse<JmapAddressBook>>("AddressBook/get", { ids: null });
    return response.list
      .map((book) => toAddressBookInfo(book, this.accountId))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  async createAddressBook(name: string): Promise<AddressBookInfo> {
    await this.start();
    const response = await this.contactCall<SetResponse>("AddressBook/set", { create: { new: { name } } });
    throwOnError(response);
    const id = response.created?.new?.id;
    if (!id) throw new BackendError("internal", "The server didn't create the address book.");
    this.emit({ type: "contacts:changed" });
    return { id, accountId: this.accountId, name, isDefault: false, sortOrder: 0, mayDelete: true };
  }

  async renameAddressBook(id: string, name: string): Promise<void> {
    await this.start();
    throwOnError(await this.contactCall<SetResponse>("AddressBook/set", { update: { [id]: { name } } }));
    this.emit({ type: "contacts:changed" });
  }

  async deleteAddressBook(id: string): Promise<void> {
    await this.start();
    throwOnError(
      await this.contactCall<SetResponse>("AddressBook/set", { destroy: [id], onDestroyRemoveContents: true }),
    );
    this.emit({ type: "contacts:changed" });
  }

  async setDefaultAddressBook(id: string): Promise<void> {
    await this.start();
    throwOnError(
      await this.contactCall<SetResponse>("AddressBook/set", { update: { [id]: {} }, onSuccessSetIsDefault: id }),
    );
    this.emit({ type: "contacts:changed" });
  }

  /** The ids first, then the cards in pages the server takes, all in one more request. */
  async contacts(): Promise<ContactRecord[]> {
    await this.start();
    const query = await this.contactCall<{ ids: string[] }>("ContactCard/query", {});
    if (query.ids.length === 0) return [];
    const pages: string[][] = [];
    for (let start = 0; start < query.ids.length; start += CARDS_PER_GET) {
      pages.push(query.ids.slice(start, start + CARDS_PER_GET));
    }
    const body = await call(
      pages.map((ids, index) => [
        "ContactCard/get",
        { accountId: this.accountId, ids, properties: this.cardProperties() },
        `p${index}`,
      ]),
      this.prm() ? [CORE, CONTACTS, PRM] : [CORE, CONTACTS],
    );
    return pages.flatMap((_, index) =>
      responseOf<GetResponse<JmapCard>>(body, `p${index}`).list.map((card) => toContactRecord(card, this.accountId)),
    );
  }

  async createContact(input: ContactInput): Promise<string> {
    await this.start();
    const response = await this.contactCall<SetResponse>("ContactCard/set", {
      create: { new: cardFromInput(input) },
    });
    throwOnContactError(response);
    const id = response.created?.new?.id;
    if (!id) throw new BackendError("internal", "The server didn't save the contact.");
    this.emit({ type: "contacts:changed" });
    return id;
  }

  /** Reads the card as it is now, so the patch only touches what the editor changed. */
  async updateContact(id: string, input: ContactInput): Promise<void> {
    await this.start();
    const current = await this.contactCall<GetResponse<JmapCard>>("ContactCard/get", {
      ids: [id],
      properties: this.cardProperties(),
    });
    const card = current.list[0];
    if (!card) throw new BackendError("not_found", "This contact is gone.");
    const patch = patchFromInput(card, input);
    if (Object.keys(patch).length === 0) return;
    throwOnContactError(await this.contactCall<SetResponse>("ContactCard/set", { update: { [id]: patch } }));
    this.emit({ type: "contacts:changed" });
  }

  async deleteContact(id: string): Promise<void> {
    await this.start();
    throwOnError(await this.contactCall<SetResponse>("ContactCard/set", { destroy: [id] }));
    this.emit({ type: "contacts:changed" });
  }

  async prmSupport(): Promise<PrmSupport> {
    await this.start();
    const prm = this.prm();
    return {
      available: prm !== null,
      calendars: prm?.calendars === true,
      channels: prm !== null && prm2.channelsSupported(),
    };
  }

  async openContactEntries(): Promise<ContactEntry[]> {
    await this.start();
    if (!this.prm()) return [];
    const body = await call(
      [
        ["ContactEntry/query", { accountId: this.accountId, filter: { kind: ["task", "debt"] }, limit: 500 }, "q"],
        [
          "ContactEntry/get",
          { accountId: this.accountId, "#ids": { resultOf: "q", name: "ContactEntry/query", path: "/ids" } },
          "g",
        ],
      ],
      [CORE, PRM],
    );
    return responseOf<GetResponse<Record<string, unknown>>>(body, "g")
      .list.map(toContactEntry)
      .filter((entry): entry is ContactEntry => entry !== null)
      .filter((entry) => (entry.kind === "task" && !entry.done) || (entry.kind === "debt" && !entry.settled));
  }

  private async prm2<T>(work: () => Promise<T>, changed = false): Promise<T> {
    await this.start();
    const result = await work();
    if (changed) this.emit({ type: "contacts:changed" });
    return result;
  }

  prmChannels() {
    return this.prm2(() => prm2.channels());
  }
  createPrmChannel(input: PrmChannelInput) {
    return this.prm2(() => prm2.createChannel(input));
  }
  updatePrmChannel(id: string, patch: Partial<PrmChannelInput>) {
    return this.prm2(() => prm2.updateChannel(id, patch));
  }
  rotatePrmToken(id: string) {
    return this.prm2(() => prm2.rotateToken(id));
  }
  deletePrmChannel(id: string) {
    return this.prm2(() => prm2.deleteChannel(id), true);
  }
  prmHandles(filter: { unassigned?: boolean; contactId?: string; channelId?: string }) {
    return this.prm2(() => prm2.handles(filter));
  }
  updatePrmHandle(id: string, patch: { contactId?: string | null; ignored?: boolean }) {
    return this.prm2(() => prm2.updateHandle(id, patch), true);
  }
  prmMessages(filter: PrmMessageFilter, limit?: number) {
    return this.prm2(() => prm2.messages(filter, limit));
  }
  prmSignals(contactId: string, after?: string) {
    return this.prm2(() => prm2.signals(contactId, after));
  }
  prmCheckIn(contactIds: string[], channelId?: string) {
    return this.prm2(() => prm2.checkIn(contactIds, channelId), true);
  }
  prmSuggestions() {
    return this.prm2(() => prm2.suggestions());
  }
  decidePrmSuggestion(id: string, state: PrmSuggestionDecision, accept?: PrmSuggestionAccept) {
    return this.prm2(() => prm2.decideSuggestion(id, state, accept), true);
  }
  prmCapture(text: string, contactIds: string[]) {
    return this.prm2(() => prm2.capture(text, contactIds));
  }
  prmCheatSheet(contactId: string) {
    return this.prm2(() => prm2.cheatSheet(contactId));
  }
  prmPhotoSources() {
    return this.prm2(() => prm2.photoSources());
  }
  createPrmPhotoSource(input: PrmPhotoSourceInput) {
    return this.prm2(() => prm2.savePhotoSource(input));
  }
  deletePrmPhotoSource(id: string) {
    return this.prm2(() => prm2.deletePhotoSource(id));
  }
  testPrmPhotoSource(id: string) {
    return this.prm2(() => prm2.testPhotoSource(id));
  }

  async updateContactPrivate(
    id: string,
    patch: Partial<Pick<ContactPrivate, "favorite" | "archived" | "stayInTouchDays">>,
  ): Promise<void> {
    await this.start();
    const update: Record<string, unknown> = {};
    if (patch.favorite !== undefined) update.uwuFavorite = patch.favorite;
    if (patch.archived !== undefined) update.uwuArchived = patch.archived;
    if (patch.stayInTouchDays !== undefined) update.uwuStayInTouchDays = patch.stayInTouchDays;
    if (Object.keys(update).length === 0) return;
    throwOnContactError(await this.contactCall<SetResponse>("ContactCard/set", { update: { [id]: update } }));
    this.emit({ type: "contacts:changed" });
  }

  async contactEntries(contactId: string): Promise<ContactEntry[]> {
    await this.start();
    if (!this.prm()) return [];
    const body = await call(
      [
        // shortcut: one page = the server's maxObjectsInGet (500); page with position if people ever log more.
        ["ContactEntry/query", { accountId: this.accountId, filter: { contactId }, limit: 500 }, "q"],
        [
          "ContactEntry/get",
          { accountId: this.accountId, "#ids": { resultOf: "q", name: "ContactEntry/query", path: "/ids" } },
          "g",
        ],
      ],
      [CORE, PRM],
    );
    return responseOf<GetResponse<Record<string, unknown>>>(body, "g")
      .list.map(toContactEntry)
      .filter((entry): entry is ContactEntry => entry !== null);
  }

  async createContactEntry(input: ContactEntryInput): Promise<string> {
    await this.start();
    const response = await this.entryCall<SetResponse>("ContactEntry/set", { create: { new: entryCreate(input) } });
    throwOnContactError(response);
    const id = response.created?.new?.id;
    if (!id) throw new BackendError("internal", "The server didn't save the entry.");
    this.emit({ type: "contacts:changed" });
    return id;
  }

  async updateContactEntry(before: ContactEntry, input: ContactEntryInput): Promise<void> {
    await this.start();
    const patch = entryPatch(before, input);
    if (Object.keys(patch).length === 0) return;
    throwOnContactError(await this.entryCall<SetResponse>("ContactEntry/set", { update: { [before.id]: patch } }));
    this.emit({ type: "contacts:changed" });
  }

  async deleteContactEntry(id: string): Promise<void> {
    await this.start();
    throwOnError(await this.entryCall<SetResponse>("ContactEntry/set", { destroy: [id] }));
    this.emit({ type: "contacts:changed" });
  }

  async contactMails(contactId: string, position: number): Promise<ContactMailPage> {
    await this.start();
    if (!this.prm()) return { mails: [], next: null };
    const excluded = (["junk", "trash"] as const)
      .map((role) => this.folderWithRole(role)?.id)
      .filter((id): id is string => Boolean(id));
    const accountId = this.accountId;
    const body = await call(
      [
        [
          "Email/query",
          {
            accountId,
            filter: mailFilter(contactId, excluded),
            sort: [{ property: "receivedAt", isAscending: false }],
            collapseThreads: false,
            position,
            limit: MAILS_PER_PAGE,
          },
          "q",
        ],
        [
          "Email/get",
          {
            accountId,
            "#ids": { resultOf: "q", name: "Email/query", path: "/ids" },
            properties: MAIL_PROPERTIES,
          },
          "g",
        ],
      ],
      [CORE, MAIL, PRM],
    );
    const ids = responseOf<{ ids: string[] }>(body, "q").ids;
    const mails = responseOf<GetResponse<Record<string, unknown>>>(body, "g").list.map(toContactMail);
    return { mails, next: ids.length === MAILS_PER_PAGE ? position + MAILS_PER_PAGE : null };
  }

  contactVcardUrl(contact: ContactRecord): string | null {
    const blobId = contact.prm?.vcardBlobId;
    if (!blobId || contact.accountId !== this.accountId) return null;
    return downloadPath(blobId, vcardFileName(contact.displayName), undefined, "text/vcard");
  }

  async maskedOptions(): Promise<MaskedOptions | null> {
    await this.start();
    return maskedOptionsFrom(jmapSession().accounts[this.accountId]?.accountCapabilities);
  }

  private maskedCall<T>(name: string, args: Record<string, unknown>): Promise<T> {
    if (!maskedOptionsFrom(jmapSession().accounts[this.accountId]?.accountCapabilities)) {
      throw new BackendError("not_supported", "This server makes no masked addresses.");
    }
    return one<T>(name, args, [CORE, MASKED]);
  }

  async maskedAddresses(): Promise<MaskedAddress[]> {
    await this.start();
    const response = await this.maskedCall<GetResponse<JmapMaskedEmail>>("MaskedEmail/get", { ids: null });
    return newestFirst(response.list.map(toMaskedAddress));
  }

  async createMaskedAddress(input: MaskedAddressInput): Promise<MaskedAddress> {
    await this.start();
    const create = maskedCreate(input);
    const response = await this.maskedCall<MaskedSetResponse>("MaskedEmail/set", { create: { new: create } });
    const problem = response.notCreated?.new;
    if (problem) throw maskedSetError(problem);
    const created = response.created?.new;
    if (!created?.id || !created.email) throw new BackendError("internal", "The server didn't make the address.");
    this.emit({ type: "masked:changed" });
    return toMaskedAddress({ ...create, createdAt: new Date().toISOString(), ...created } as JmapMaskedEmail);
  }

  async updateMaskedAddress(id: string, patch: MaskedAddressPatch): Promise<void> {
    await this.start();
    const response = await this.maskedCall<MaskedSetResponse>("MaskedEmail/set", {
      update: { [id]: maskedUpdate(patch) },
    });
    const problem = response.notUpdated?.[id];
    if (problem) throw maskedSetError(problem);
    this.emit({ type: "masked:changed" });
  }

  async shipmentsSupport(): Promise<ShipmentsSupport> {
    await this.start();
    return shipmentsSupport(jmapSession());
  }

  async setShipmentsEnabled(on: boolean): Promise<void> {
    await this.start();
    if (!shipmentsSupport(jmapSession()).offered || !supports(SETTINGS)) {
      throw new BackendError("not_supported", "This server doesn't track parcels.");
    }
    await patchUserSettings({ [SHIPMENTS_SETTING]: on ? "on" : "off" });
    // The server answers with the account's capability in the session or without it.
    await reloadJmapSession();
    this.emit({ type: "accounts:changed" });
  }

  private shipmentSet(args: Record<string, unknown>): Promise<SetResponse> {
    if (!shipmentsSupport(jmapSession()).enabled)
      throw new BackendError("not_supported", "This server doesn't track parcels.");
    return one<SetResponse>("Shipment/set", args, [CORE, SHIPMENTS]);
  }

  async shipments(hidden = false): Promise<Shipment[]> {
    await this.start();
    if (!shipmentsSupport(jmapSession()).enabled) return [];
    const body = await call(shipmentCalls(this.accountId, hidden), [CORE, SHIPMENTS]);
    const { ids } = responseOf<{ ids: string[] }>(body, "q");
    const byId = new Map(
      responseOf<GetResponse<unknown>>(body, "g")
        .list.map(toShipment)
        .filter((item): item is Shipment => item !== null)
        .map((item) => [item.id, item]),
    );
    // In the query's order: the get answers in any.
    return ids.map((id) => byId.get(id)).filter((item): item is Shipment => item !== undefined);
  }

  async createShipment(input: ShipmentInput): Promise<string> {
    await this.start();
    const response = await this.shipmentSet({ create: { new: shipmentCreate(input) } });
    const problem = response.notCreated?.new;
    if (problem) throw shipmentSetError(problem);
    const id = response.created?.new?.id;
    if (!id) throw new BackendError("internal", "The server didn't add the parcel.");
    this.emit({ type: "shipments:changed" });
    return id;
  }

  async updateShipment(id: string, patch: ShipmentPatch): Promise<void> {
    await this.start();
    const response = await this.shipmentSet({ update: { [id]: shipmentUpdate(patch) } });
    const problem = response.notUpdated?.[id];
    if (problem) throw shipmentSetError(problem);
    this.emit({ type: "shipments:changed" });
  }

  async deleteShipment(id: string, ignoreSenders = false): Promise<void> {
    await this.start();
    const response = await this.shipmentSet(shipmentDestroy(id, ignoreSenders));
    const problem = response.notDestroyed?.[id];
    if (problem) throw shipmentSetError(problem);
    this.emit({ type: "shipments:changed" });
  }

  /** On the own account only: the method is the owner's (one() asks with it). */
  private async shipmentIgnored(remove: string[] = []): Promise<IgnoredSender[]> {
    await this.start();
    if (!shipmentsSupport(jmapSession()).enabled) return [];
    const args = remove.length ? { remove } : {};
    return ignoredSendersOf(await one<{ list?: unknown }>("Shipment/ignored", args, [CORE, SHIPMENTS]));
  }

  ignoredSenders(): Promise<IgnoredSender[]> {
    return this.shipmentIgnored();
  }

  async removeIgnoredSenders(ids: string[]): Promise<void> {
    await this.shipmentIgnored(ids);
  }

  async refreshShipment(id: string): Promise<ShipmentNotRefreshed | null> {
    await this.start();
    if (!shipmentsSupport(jmapSession()).enabled) return "notSupported";
    const response = await one<{ refreshed?: unknown; notRefreshed?: unknown }>(
      "Shipment/refresh",
      { accountId: this.accountId, ids: [id] },
      [CORE, SHIPMENTS],
    );
    // What the carrier said may have changed the parcel; the push may come later or not at all.
    this.emit({ type: "shipments:changed" });
    return refreshOutcome(response, id);
  }

  /** Own account only, like `Shipment/ignored`; hidden in the apps without `fromEmail` in the capability. */
  async detectShipment(emailId: string, learnSender: boolean): Promise<ShipmentDetected> {
    await this.start();
    if (!shipmentsSupport(jmapSession()).detect)
      throw new BackendError("not_supported", "This server can't read a mail for a parcel on request.");
    const response = await one<Record<string, unknown>>("Shipment/fromEmail", { emailId, learnSender }, [
      CORE,
      SHIPMENTS,
    ]);
    this.emit({ type: "shipments:changed" });
    return detectedOf(response);
  }

  async undoDetectShipment(emailId: string, forgetSender: boolean): Promise<void> {
    await this.start();
    await one("Shipment/fromEmail", { emailId, undo: true, forgetSender }, [CORE, SHIPMENTS]);
    this.emit({ type: "shipments:changed" });
  }

  private async shipmentLearned(remove: string[] = []): Promise<IgnoredSender[]> {
    await this.start();
    if (!shipmentsSupport(jmapSession()).detect) return [];
    const args = remove.length ? { remove } : {};
    return ignoredSendersOf(await one<{ list?: unknown }>("Shipment/learned", args, [CORE, SHIPMENTS]));
  }

  learnedSenders(): Promise<IgnoredSender[]> {
    return this.shipmentLearned();
  }

  async removeLearnedSenders(ids: string[]): Promise<void> {
    await this.shipmentLearned(ids);
  }

  async receiptsSupport(): Promise<ReceiptsSupport> {
    await this.start();
    return receiptsSupport(jmapSession());
  }

  private receiptsOn() {
    if (!receiptsSupport(jmapSession()).enabled)
      throw new BackendError("not_supported", "This server doesn't keep receipts.");
  }

  async receipts(filter: ReceiptFilter): Promise<ReceiptList> {
    await this.start();
    if (!receiptsSupport(jmapSession()).enabled) return { receipts: [], complete: true };
    return pagedReceipts(async (position) => {
      const body = await call(receiptCalls(this.accountId, filter, position), [CORE, RECEIPTS]);
      const { ids, total } = responseOf<{ ids: string[]; total?: number }>(body, "q");
      const byId = new Map(
        responseOf<GetResponse<unknown>>(body, "g")
          .list.map(toReceipt)
          .filter((item): item is Receipt => item !== null)
          .map((item) => [item.id, item]),
      );
      return {
        receipts: ids.map((id) => byId.get(id)).filter((item): item is Receipt => item !== undefined),
        asked: ids.length,
        total,
      };
    });
  }

  async updateReceipt(id: string, patch: ReceiptPatch): Promise<void> {
    await this.start();
    this.receiptsOn();
    const response = await one<SetResponse>("Receipt/set", { update: { [id]: receiptUpdate(patch) } }, [
      CORE,
      RECEIPTS,
    ]);
    const problem = response.notUpdated?.[id];
    if (problem) throw receiptSetError(problem);
    this.emit({ type: "receipts:changed" });
  }

  async deleteReceipt(id: string): Promise<string | null> {
    await this.start();
    this.receiptsOn();
    const body = await call(receiptDestroyCalls(this.accountId, id), [CORE, RECEIPTS]);
    const problem = responseOf<SetResponse>(body, "d").notDestroyed?.[id];
    if (problem) throw receiptSetError(problem);
    this.emit({ type: "receipts:changed" });
    return trashedUntil(responseOf<{ list?: unknown }>(body, "g"), id);
  }

  receiptDocumentUrl(document: ReceiptDocument): string {
    return downloadPath(document.blobId, document.name, undefined, document.type);
  }

  async exportReceipts(input: ReceiptExportInput): Promise<ReceiptExportFile> {
    await this.start();
    this.receiptsOn();
    let response: unknown;
    try {
      response = await one<unknown>("Receipt/export", receiptExportArgs(input), [CORE, RECEIPTS]);
    } catch (error) {
      if (error instanceof JmapMethodError && error.type === "requestTooLarge") {
        throw new BackendError("invalid_input", error.description ?? "Too many receipts for one file.");
      }
      throw error;
    }
    const blob = exportedBlob(response, input.format);
    return { url: downloadPath(blob.blobId, blob.name, undefined, blob.type), name: blob.name };
  }

  mailThreadId(emailId: string): string {
    return listThreadId(emailId, emailId, false);
  }

  private newsApi = new NewsApi(() => this.accountId);

  /** Every News call: only while the server has it on for this account. */
  private async news(): Promise<NewsApi> {
    await this.start();
    if (!newsSupport(jmapSession())) throw new BackendError("not_supported", "News is off on this server.");
    return this.newsApi;
  }

  /** Runs a change and tells the views, ahead of the server's push. */
  private async newsChange<T>(work: (api: NewsApi) => Promise<T>): Promise<T> {
    const result = await work(await this.news());
    this.emit({ type: "news:changed" });
    return result;
  }

  async newsSupport(): Promise<NewsSupport | null> {
    await this.start();
    return newsSupport(jmapSession());
  }

  async newsSources(): Promise<NewsSource[]> {
    return (await this.news()).sources();
  }

  async newsCollections(): Promise<NewsCollection[]> {
    return (await this.news()).collections();
  }

  async newsItems(filter: NewsFilter, position: number) {
    return (await this.news()).items(filter, position);
  }

  async newsCount(filter: NewsFilter) {
    return (await this.news()).count(filter);
  }

  async newsContent(id: string): Promise<NewsContent> {
    return (await this.news()).content(id);
  }

  setNewsItems(ids: string[], patch: { isRead?: boolean; isStarred?: boolean }): Promise<void> {
    return this.newsChange((api) => api.setItems(ids, patch));
  }

  markAllNewsRead(scope: { sourceId?: string; collectionId?: string }): Promise<string[]> {
    return this.newsChange((api) => api.markAllRead(scope));
  }

  addNewsSource(input: NewsSourceInput): Promise<NewsAddOutcome> {
    return this.newsChange((api) => api.addSource(input));
  }

  updateNewsSource(id: string, patch: NewsSourcePatch): Promise<void> {
    return this.newsChange((api) => api.updateSource(id, patch));
  }

  removeNewsSource(id: string): Promise<void> {
    return this.newsChange((api) => api.removeSource(id));
  }

  saveNewsCollection(id: string | null, input: NewsCollectionInput): Promise<string> {
    return this.newsChange((api) => api.saveCollection(id, input));
  }

  removeNewsCollection(id: string): Promise<void> {
    return this.newsChange((api) => api.removeCollection(id));
  }

  async suggestNewsSources(emailId: string): Promise<NewsMatcherSuggestion[]> {
    return (await this.news()).suggest(emailId);
  }

  importNewsOpml(file: Blob): Promise<NewsImportResult> {
    return this.newsChange((api) => api.importOpml(file));
  }

  async exportNewsOpml(): Promise<Blob> {
    return (await this.news()).exportOpml();
  }

  private spaceApi = new SpaceApi(() => this.accountId);

  /** Every Space call: only while the session offers it for this account. */
  private async space(): Promise<SpaceApi> {
    await this.start();
    if (!spaceSupport(jmapSession())) throw new BackendError("not_supported", "Space is off for this account.");
    return this.spaceApi;
  }

  // No "space:changed" here: the views refresh after each change themselves (useSpaceActions).
  private async spaceChange<T>(work: (api: SpaceApi) => Promise<T>): Promise<T> {
    return work(await this.space());
  }

  async spaceSupport(): Promise<SpaceSupport | null> {
    await this.start();
    return spaceSupport(jmapSession());
  }

  spaceCapture(text: string): Promise<string> {
    return this.spaceChange((api) => api.capture(text));
  }

  async spaceNotes(filter: SpaceNoteFilter): Promise<SpaceNote[]> {
    return (await this.space()).notes(filter);
  }

  saveSpaceNote(id: string | null, input: SpaceNoteInput): Promise<string> {
    return this.spaceChange((api) => api.saveNote(id, input));
  }

  removeSpaceNote(id: string): Promise<void> {
    return this.spaceChange((api) => api.removeNote(id));
  }

  processSpaceNotes(ids: string[]): Promise<string[]> {
    return this.spaceChange((api) => api.process(ids));
  }

  undoSpaceNote(id: string): Promise<void> {
    return this.spaceChange((api) => api.undo(id));
  }

  async journal(filter: JournalFilter): Promise<JournalEntry[]> {
    return (await this.space()).journal(filter);
  }

  startYearReview(years: number[], language: string): Promise<string> {
    return this.spaceChange((api) => api.review(years, language));
  }

  saveJournal(id: string | null, input: JournalInput): Promise<string> {
    return this.spaceChange((api) => api.saveJournal(id, input));
  }

  removeJournal(id: string): Promise<void> {
    return this.spaceChange((api) => api.removeJournal(id));
  }

  async spaceTasks(filter: { done?: boolean }): Promise<SpaceTask[]> {
    return (await this.space()).tasks(filter);
  }

  saveSpaceTask(id: string | null, input: SpaceTaskInput): Promise<string> {
    return this.spaceChange((api) => api.saveTask(id, input));
  }

  removeSpaceTask(id: string): Promise<void> {
    return this.spaceChange((api) => api.removeTask(id));
  }

  moveSpaceTasksToTomorrow(ids: string[] | null): Promise<number> {
    return this.spaceChange((api) => api.moveToTomorrow(ids));
  }

  async spacePrompt(date: string, language: string): Promise<string | null> {
    return (await this.space()).prompt(date, language);
  }

  async uploadSpacePhoto(file: Blob): Promise<string> {
    await this.space();
    return (await uploadBlob(file, file.type)).blobId;
  }

  spacePhotoUrl(blobId: string): string {
    return downloadPath(blobId, "photo");
  }

  async spaceLinkInfo(links: SpaceLink[]): Promise<SpaceLinkInfo[]> {
    return (await this.space()).linkInfo(links);
  }

  async spaceLinksFor(link: SpaceLink): Promise<SpaceLinkedItem[]> {
    return (await this.space()).linksFor(link);
  }

  async backupsAvailable(): Promise<boolean> {
    await this.start();
    return backupsSupported(jmapSession().accounts[this.accountId]?.accountCapabilities);
  }

  private backupCall<T>(name: string, args: Record<string, unknown>): Promise<T> {
    if (!backupsSupported(jmapSession().accounts[this.accountId]?.accountCapabilities)) {
      throw new BackendError("not_supported", "This server lets nobody search its backups.");
    }
    return one<T>(name, args, [CORE, BACKUPS]);
  }

  async searchBackups(query: BackupQuery): Promise<BackupSearchResult> {
    await this.start();
    const response = await this.backupCall<JmapBackupQueryResponse>("BackupEmail/query", {
      filter: backupFilter(query),
      limit: 200,
    });
    return toBackupSearch(response);
  }

  async backupMails(ids: string[]): Promise<BackupMailContent[]> {
    await this.start();
    const response = await this.backupCall<{ list?: JmapBackupEmail[] }>("BackupEmail/get", { ids: ids.slice(0, 10) });
    return (response.list ?? []).map(toBackupContent);
  }

  async restoreFromBackups(ids: string[]): Promise<BackupRestoreResult> {
    await this.start();
    const response = await this.backupCall<JmapBackupRestoreResponse>("BackupEmail/restore", { ids: ids.slice(0, 50) });
    const result = toRestoreResult(response);
    // The new folder "Restored <date>" shows up at once, ahead of the server's push.
    if (Object.keys(result.restored).length > 0) this.emit({ type: "mail:changed", accountId: this.accountId });
    return result;
  }

  async profilePictureOptions(): Promise<ProfilePictureOptions | null> {
    await this.start();
    return supports(PROFILE) ? profileOptionsFrom(accountCapability(PROFILE)) : null;
  }

  private profileCall<T>(name: string, args: Record<string, unknown>): Promise<T> {
    return one<T>(name, args, [CORE, PROFILE]);
  }

  /** The object URL of the picture last shown, freed when another replaces it. */
  private profileUrl: { blobId: string; url: string } | null = null;

  async profilePicture(): Promise<ProfilePicture> {
    await this.start();
    const response = await this.profileCall<GetResponse<JmapProfilePicture>>("ProfilePicture/get", {
      ids: [PROFILE_ID],
    });
    const raw = response.list[0] ?? { id: PROFILE_ID };
    return {
      url: raw.blobId ? await this.profilePictureUrl(raw.blobId, raw.type ?? "image/jpeg") : null,
      visibility: visibilityOf(raw),
      sendFace: raw.sendFace === true,
      updated: raw.updated ?? null,
    };
  }

  private async profilePictureUrl(blobId: string, type: string): Promise<string> {
    if (this.profileUrl?.blobId === blobId) return this.profileUrl.url;
    const blob = await downloadBlob(blobId, "picture");
    const url = URL.createObjectURL(new Blob([blob], { type }));
    if (this.profileUrl) URL.revokeObjectURL(this.profileUrl.url);
    this.profileUrl = { blobId, url };
    return url;
  }

  private async setProfile(patch: Record<string, unknown>): Promise<void> {
    const response = await this.profileCall<{
      notUpdated?: Record<string, { type: string; description?: string; properties?: string[] }>;
    }>("ProfilePicture/set", { update: { [PROFILE_ID]: patch } });
    const problem = response.notUpdated?.[PROFILE_ID];
    if (problem) throw profileSetError(problem);
    this.emit({ type: "profile:changed" });
  }

  async setProfilePicture(picture: Blob | null): Promise<ProfilePicture> {
    const options = await this.profilePictureOptions();
    if (!options) throw new BackendError("not_supported", "This server keeps no profile pictures.");
    if (picture && picture.size > options.maxSize) {
      throw new BackendError("invalid_input", "That picture is too big for the server.");
    }
    const blobId = picture ? (await uploadBlob(picture, picture.type || "image/jpeg")).blobId : null;
    await this.setProfile({ blobId });
    return this.profilePicture();
  }

  async updateProfilePicture(patch: ProfilePicturePatch): Promise<void> {
    await this.start();
    if (Object.keys(patch).length > 0) await this.setProfile({ ...patch });
  }

  async assistOptions(): Promise<AssistOptions | null> {
    await this.start();
    return assistOptionsFrom(jmapSession().accounts[this.accountId]?.accountCapabilities);
  }

  async assistFeatures(): Promise<AssistFeatures | null> {
    return (await this.assistOptions())?.features ?? null;
  }

  /** One method of the extension; its errors become `AssistError`s. */
  private async assistCall<T = Record<string, unknown>>(name: string, args: Record<string, unknown>): Promise<T> {
    await this.start();
    if (!assistOptionsFrom(jmapSession().accounts[this.accountId]?.accountCapabilities)) {
      throw new AssistError("assistUnavailable", "This server has no AI assistant.");
    }
    try {
      return await one<T>(name, args, ASSIST_USING);
    } catch (error) {
      throw assistError(error);
    }
  }

  /** The id the server knows an own mail by; mail of a shared account has no assistant. */
  private ownEmailId(emailId: string): string {
    const { accountId, id } = unscopeId(emailId, this.accountId);
    if (accountId !== this.accountId) throw new AssistError("forbidden", "Only the own mail has the assistant.");
    return id;
  }

  /**
   * `Assist/compose` or `Assist/summarize`: streamed where the server offers it and somebody
   * listens, otherwise in one answer, which then goes to the handlers in one piece.
   */
  private async assistText(
    method: string,
    args: Record<string, unknown>,
    handlers: AssistStreamHandlers | undefined,
  ): Promise<Record<string, unknown>> {
    await this.start();
    const url = streamUrlFrom(jmapSession().capabilities);
    if (url && handlers) {
      return streamAssist(onOwnOrigin(url), csrfToken(), method, { accountId: this.accountId, ...args }, handlers);
    }
    const answer = await this.assistCall<Record<string, unknown>>(method, args);
    if (handlers?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (typeof answer.subject === "string") handlers?.onSubject?.(answer.subject);
    const text = typeof answer.text === "string" ? answer.text : answer.summary;
    if (typeof text === "string") handlers?.onDelta?.(text);
    return answer;
  }

  async assistProviders(): Promise<AssistProvider[]> {
    const response = await this.assistCall<{ list: Record<string, unknown>[] }>("AssistProvider/get", { ids: null });
    return (response.list ?? []).map(toAssistProvider);
  }

  private async providerSet(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const response = await this.assistCall<{
      created?: Record<string, Record<string, unknown>>;
      notCreated?: Record<string, { type: string; description?: string; properties?: string[] }>;
      notUpdated?: Record<string, { type: string; description?: string; properties?: string[] }>;
      notDestroyed?: Record<string, { type: string; description?: string; properties?: string[] }>;
    }>("AssistProvider/set", args);
    const problem =
      Object.values(response.notCreated ?? {})[0] ??
      Object.values(response.notUpdated ?? {})[0] ??
      Object.values(response.notDestroyed ?? {})[0];
    if (problem) throw assistSetError(problem);
    this.emit({ type: "assist:changed" });
    return response.created?.new ?? {};
  }

  async createAssistProvider(input: AssistProviderInput): Promise<AssistProvider> {
    const create = providerCreate(input);
    const created = await this.providerSet({ create: { new: create } });
    if (typeof created.id !== "string") throw new BackendError("internal", "The server didn't add the provider.");
    const { apiKey, ...shown } = create;
    return toAssistProvider({
      scope: "personal",
      hasKey: typeof apiKey === "string" && apiKey !== "",
      connected: input.kind !== "chatgpt" && (input.kind === "ollama" || Boolean(apiKey)),
      ...shown,
      ...created,
    });
  }

  async updateAssistProvider(id: string, patch: AssistProviderInput): Promise<void> {
    await this.providerSet({ update: { [id]: providerUpdate(patch) } });
  }

  async deleteAssistProvider(id: string): Promise<void> {
    await this.providerSet({ destroy: [id] });
  }

  async assistModels(providerId: string): Promise<AssistModels> {
    return toAssistModels(await this.assistCall("AssistProvider/models", { providerId }));
  }

  async chatgptLogin(providerId: string): Promise<ChatgptLogin> {
    return toChatgptLogin(await this.assistCall("AssistProvider/chatgptLogin", { providerId }));
  }

  async chatgptPoll(providerId: string): Promise<ChatgptPoll> {
    const poll = toChatgptPoll(await this.assistCall("AssistProvider/chatgptPoll", { providerId }));
    if (poll.status === "connected") this.emit({ type: "assist:changed" });
    return poll;
  }

  async assistSettings(): Promise<AssistSettings> {
    const response = await this.assistCall<{ list: Record<string, unknown>[] }>("AssistSettings/get", {
      ids: [ASSIST_SETTINGS_ID],
    });
    return toAssistSettings(response.list?.[0]);
  }

  async updateAssistSettings(patch: AssistSettingsPatch): Promise<void> {
    const response = await this.assistCall<{
      notUpdated?: Record<string, { type: string; description?: string; properties?: string[] }>;
    }>("AssistSettings/set", { update: { [ASSIST_SETTINGS_ID]: assistSettingsUpdate(patch) } });
    const problem = response.notUpdated?.[ASSIST_SETTINGS_ID];
    if (problem) throw assistSetError(problem);
    this.emit({ type: "assist:changed" });
  }

  /** The arguments of `Assist/compose`, for the call and for its estimate. */
  private composeArgs(request: AssistComposeRequest): Record<string, unknown> {
    return {
      mode: request.mode,
      instruction: request.instruction ?? null,
      preset: request.preset ?? null,
      targetLanguage: request.targetLanguage ?? null,
      text: request.text ?? null,
      subject: request.subject ?? null,
      replyToEmailId: request.replyToEmailId ? this.ownReplyId(request.replyToEmailId) : null,
      wantSubject: request.wantSubject === true,
      language: request.language ?? null,
    };
  }

  /** The arguments of `Assist/summarize`. */
  private summarizeArgs(request: AssistSummarizeRequest): Record<string, unknown> {
    return {
      emailId: request.emailId ? this.ownEmailId(request.emailId) : null,
      threadId: request.threadId ? this.ownEmailId(request.threadId) : null,
      language: request.language ?? null,
    };
  }

  async assistCompose(request: AssistComposeRequest, handlers?: AssistStreamHandlers): Promise<AssistComposeResult> {
    const answer = await this.assistText("Assist/compose", this.composeArgs(request), handlers);
    return {
      ...answerOf(answer),
      text: typeof answer.text === "string" ? answer.text : "",
      subject: typeof answer.subject === "string" && answer.subject.trim() !== "" ? answer.subject : null,
    };
  }

  /** A mail of a shared account is no context the assistant can read: it is left out. */
  private ownReplyId(emailId: string): string | null {
    const { accountId, id } = unscopeId(emailId, this.accountId);
    return accountId === this.accountId ? id : null;
  }

  async assistSummarize(request: AssistSummarizeRequest, handlers?: AssistStreamHandlers): Promise<AssistSummary> {
    const answer = await this.assistText("Assist/summarize", this.summarizeArgs(request), handlers);
    return {
      ...answerOf(answer),
      emailId: request.emailId ?? null,
      threadId: request.threadId ?? null,
      summary: typeof answer.summary === "string" ? answer.summary : "",
    };
  }

  async assistSpamCheck(emailId: string, language?: string): Promise<AssistSpamCheck> {
    const answer = await this.assistCall("Assist/spamCheck", {
      emailId: this.ownEmailId(emailId),
      language: language ?? null,
    });
    return { ...toSpamCheck(answer, emailId), emailId };
  }

  async extractEvents(emailId: string, includeImages: boolean): Promise<AssistEventsResult> {
    const answer = await this.assistCall("Assist/extractEvents", {
      emailId: this.ownEmailId(emailId),
      includeImages,
    });
    return { events: toEvents(answer), answer: answerOf(answer) };
  }

  async assistEstimate(request: AssistEstimateRequest, currency?: string): Promise<AssistEstimate | null> {
    const args =
      request.method === "Assist/compose"
        ? this.composeArgs(request.request)
        : request.method === "Assist/summarize"
          ? this.summarizeArgs(request.request)
          : request.method === "Assist/spamCheck"
            ? { emailId: this.ownEmailId(request.emailId), language: request.language ?? null }
            : request.method === "Assist/extractEvents"
              ? { emailId: this.ownEmailId(request.emailId), includeImages: request.includeImages }
              : { emailId: this.ownEmailId(request.emailId), language: request.language ?? null };
    try {
      const answer = await this.assistCall("Assist/estimate", {
        method: request.method,
        arguments: args,
        ...(currency ? { currency } : {}),
      });
      return toEstimate(answer, request.method);
    } catch (error) {
      // A server from before estimates: there is simply nothing to show.
      if (error instanceof AssistError && error.type === "unknownMethod") return null;
      throw error;
    }
  }

  async assistUsage(days = 30, currency?: string): Promise<AssistUsage> {
    return toUsage(
      await this.assistCall("Assist/usage", {
        days: Math.min(90, Math.max(1, Math.round(days))),
        ...(currency ? { currency } : {}),
      }),
    );
  }

  async assistLabels(): Promise<AssistLabel[]> {
    const response = await this.assistCall<{ list: Record<string, unknown>[] }>("AssistLabel/get", { ids: null });
    return (response.list ?? []).map(toAssistLabel);
  }

  private async labelSet(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const response = await this.assistCall<{
      created?: Record<string, Record<string, unknown>>;
      notCreated?: Record<string, { type: string; description?: string; properties?: string[] }>;
      notUpdated?: Record<string, { type: string; description?: string; properties?: string[] }>;
      notDestroyed?: Record<string, { type: string; description?: string; properties?: string[] }>;
    }>("AssistLabel/set", args);
    const problem =
      Object.values(response.notCreated ?? {})[0] ??
      Object.values(response.notUpdated ?? {})[0] ??
      Object.values(response.notDestroyed ?? {})[0];
    if (problem) throw assistSetError(problem);
    this.emit({ type: "assist:changed" });
    return response.created?.new ?? {};
  }

  async createAssistLabel(input: AssistLabelInput): Promise<AssistLabel> {
    const create = labelCreate(input);
    const created = await this.labelSet({ create: { new: create } });
    if (typeof created.id !== "string") throw new BackendError("internal", "The server didn't make the label.");
    return toAssistLabel({ ...create, ...created });
  }

  async updateAssistLabel(id: string, patch: AssistLabelPatch): Promise<void> {
    await this.labelSet({ update: { [id]: labelUpdate(patch) } });
  }

  async deleteAssistLabel(id: string): Promise<void> {
    await this.labelSet({ destroy: [id] });
    // Its keyword went off every mail.
    this.emit({ type: "mail:changed", accountId: this.accountId });
  }

  async restoreBaseLabel(base: LabelBase, auto?: boolean): Promise<AssistLabel> {
    const created = await this.labelSet({ create: { new: baseLabelCreate(base, auto) } });
    if (typeof created.id !== "string") throw new BackendError("internal", "The server didn't make the label.");
    return toAssistLabel({ base, auto: auto ?? true, ...created });
  }

  async checkLabelOverlap(name: string, description: string, id?: string): Promise<LabelOverlap[]> {
    const trimmed = name.trim();
    if (!trimmed || [...trimmed].length > OVERLAP_LIMITS.name || [...description].length > OVERLAP_LIMITS.description)
      return [];
    try {
      const answer = await this.assistCall("AssistLabel/checkOverlap", {
        name: trimmed,
        description: description.trim(),
        ...(id ? { id } : {}),
      });
      return toLabelOverlaps(answer);
    } catch (error) {
      // Servers before base labels don't know the check: no warning then.
      if (error instanceof AssistError && error.type === "unknownMethod") return [];
      throw error;
    }
  }

  async assistLabelLog(emailIds: string[] | null, limit = 100): Promise<AssistLabelLogEntry[]> {
    const ids = emailIds?.flatMap((id) => this.ownReplyId(id) ?? []) ?? null;
    if (ids && ids.length === 0) return [];
    const response = await this.assistCall<{ list?: Record<string, unknown>[] }>("AssistLabel/log", {
      emailIds: ids?.slice(0, 500) ?? null,
      limit: Math.min(500, Math.max(1, limit)),
    });
    return (response.list ?? []).map(toLabelLogEntry);
  }

  async undoAssistLabels(logIds: string[]): Promise<void> {
    if (logIds.length === 0) return;
    await this.assistCall("AssistLabel/undo", { ids: logIds });
    this.emit({ type: "assist:changed" });
    this.emit({ type: "mail:changed", accountId: this.accountId });
  }

  async applyAssistLabels(emailIds: string[]): Promise<Record<string, string[]>> {
    const ids = emailIds.flatMap((id) => this.ownReplyId(id) ?? []).slice(0, 20);
    if (ids.length === 0) return {};
    const response = await this.assistCall<{ labeled?: Record<string, string[]> }>("AssistLabel/apply", {
      emailIds: ids,
    });
    this.emit({ type: "assist:changed" });
    this.emit({ type: "mail:changed", accountId: this.accountId });
    return response.labeled ?? {};
  }

  async suggestLabels(emailId: string, language?: string): Promise<LabelSuggestions> {
    const answer = await this.assistCall("AssistLabel/suggest", {
      emailId: this.ownEmailId(emailId),
      language: language ?? null,
    });
    return toLabelSuggestions(answer, emailId);
  }

  /** The labels without AI are a switch of the assistant's settings (`AssistSettings.nonAiLabels`). */
  async labelSettings(): Promise<LabelSettings> {
    const response = await this.assistCall<{ list?: Record<string, unknown>[] }>("AssistSettings/get", {
      ids: [ASSIST_SETTINGS_ID],
    });
    return toLabelSettings(response.list?.[0]);
  }

  async updateLabelSettings(patch: Partial<LabelSettings>): Promise<void> {
    const response = await this.assistCall<{
      notUpdated?: Record<string, { type: string; description?: string; properties?: string[] }>;
    }>("AssistSettings/set", {
      update: { [ASSIST_SETTINGS_ID]: patch.nonAiLabels === undefined ? {} : { nonAiLabels: patch.nonAiLabels } },
    });
    const problem = response.notUpdated?.[ASSIST_SETTINGS_ID];
    if (problem) throw assistSetError(problem);
    this.emit({ type: "assist:changed" });
  }

  /**
   * Recipient suggestions: ranked by the server from the address books and the mail history where
   * it offers that (`AddressSuggestion/query`), otherwise the address books' matches.
   */
  async recentInboxIds(limit: number): Promise<string[]> {
    await this.start();
    const inbox = this.folderWithRole("inbox");
    if (!inbox) return [];
    const found = await one<QueryResponse>("Email/query", {
      filter: { inMailbox: unscopeId(inbox.id, this.accountId).id },
      sort: [{ property: "receivedAt", isAscending: false }],
      limit: Math.min(100, Math.max(1, limit)),
      calculateTotal: false,
    });
    return found.ids;
  }

  async searchContacts(query: string): Promise<Contact[]> {
    const wanted = query.trim();
    if (!wanted) return [];
    await this.start();
    if (supports(SUGGEST)) {
      try {
        const response = await one<{ list: JmapAddressSuggestion[] }>(
          "AddressSuggestion/query",
          { text: wanted.slice(0, 256), limit: suggestionLimit(SUGGESTIONS, accountCapability(SUGGEST)) },
          [CORE, SUGGEST],
        );
        return suggestionsToContacts(response.list ?? []);
      } catch {
        // The address books still know some.
      }
    }
    return this.searchAddressBooks(wanted);
  }

  /** The address books' matches by name, address or company, fetched in the same request. */
  private async searchAddressBooks(wanted: string): Promise<Contact[]> {
    if (!supports(CONTACTS)) return [];
    const accountId = this.accountId;
    const body = await call(
      [
        [
          "ContactCard/query",
          {
            accountId,
            filter: {
              operator: "OR",
              conditions: [{ name: wanted }, { email: wanted }, { organization: wanted }],
            },
            limit: SUGGESTION_CARDS,
          },
          "q",
        ],
        [
          "ContactCard/get",
          {
            accountId,
            "#ids": { resultOf: "q", name: "ContactCard/query", path: "/ids" },
            properties: ["id", "name", "emails", "organizations"],
          },
          "g",
        ],
      ],
      [CORE, CONTACTS],
    );
    const lower = wanted.toLowerCase();
    return contactSuggestions(responseOf<GetResponse<JmapCard>>(body, "g").list, accountId)
      .sort(
        (a, b) => Number(!a.email.toLowerCase().startsWith(lower)) - Number(!b.email.toLowerCase().startsWith(lower)),
      )
      .slice(0, SUGGESTIONS);
  }

  private splitAttachmentId(attachmentId: string): { emailId: string; blobId: string } {
    const separator = attachmentId.indexOf(":");
    if (separator < 0) throw new BackendError("invalid_input", "That attachment id makes no sense.");
    return { emailId: attachmentId.slice(0, separator), blobId: attachmentId.slice(separator + 1) };
  }

  /** From the account the mail belongs to: a shared folder's mail downloads from its owner's. */
  private async attachmentBlob(attachmentId: string, filename: string): Promise<Blob> {
    const { emailId, blobId } = this.splitAttachmentId(attachmentId);
    return downloadBlob(blobId, filename, unscopeId(emailId, this.accountId).accountId);
  }

  async getAttachment(attachmentId: string): Promise<AttachmentContent> {
    await this.start();
    const { emailId } = this.splitAttachmentId(attachmentId);
    const target = unscopeId(emailId, this.accountId);
    const response = await one<GetResponse<JmapEmail>>("Email/get", {
      accountId: target.accountId,
      ids: [target.id],
      properties: ["id", "attachments"],
    });
    const email = response.list[0];
    const part = email?.attachments?.find((candidate) => `${emailId}:${candidate.blobId}` === attachmentId);
    // (`emailId` is the id as the interface knows it, so the comparison holds for shared mail too.)
    if (!part) throw new BackendError("not_found", "That attachment is gone.");
    const filename = cleanFilename(part.name ?? "attachment");
    const blob = await this.attachmentBlob(attachmentId, filename);
    const { isDangerous } = await import("@/lib/attachments");
    return {
      url: URL.createObjectURL(blob),
      filename,
      mimeType: part.type ?? "application/octet-stream",
      size: part.size ?? blob.size,
      dangerous: isDangerous(filename),
    };
  }

  async saveAttachment(attachmentId: string): Promise<boolean> {
    const content = await this.getAttachment(attachmentId);
    // This copy is made for the download alone; the viewer and the tiles fetch their own.
    const release = () => URL.revokeObjectURL(content.url);
    if (content.dangerous) {
      const { confirmDangerousFile } = await import("@/state/dangerousFile");
      if (!(await confirmDangerousFile(content.filename))) {
        release();
        return false;
      }
    }
    offerDownload(content.url, content.filename);
    setTimeout(release, 60_000);
    return true;
  }

  async saveMessage(messageId: string): Promise<boolean> {
    await this.start();
    const target = unscopeId(messageId, this.accountId);
    const response = await one<GetResponse<JmapEmail & { blobId?: string }>>("Email/get", {
      accountId: target.accountId,
      ids: [target.id],
      properties: ["id", "blobId", "subject"],
    });
    const email = response.list[0];
    if (!email?.blobId) throw new BackendError("not_found", "That mail is gone.");
    const name = `${(email.subject ?? "mail").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "mail"}.eml`;
    const blob = await downloadBlob(email.blobId, name, target.accountId);
    const url = URL.createObjectURL(blob);
    offerDownload(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  }

  /** A few picture lookups at a time, so a long list never holds up the mail itself. */
  private pictureSlots = createLimiter(4);
  /** The object URL handed out per picture address, with a fingerprint of its bytes. */
  private pictureUrls = new Map<string, { url: string; print: string }>();

  /**
   * The server looks the address up and keeps what it found, so a sender's website or mail
   * server never sees who reads their mail. A server without pictures leaves the initials.
   */
  async getSenderPicture(email: string, lookup: SenderPictureLookup = {}): Promise<SenderPicture | null> {
    await this.start();
    const path = senderPicturePath(email, { local: lookup.local, message: lookup.message });
    if (!path) return null;
    return this.pictureSlots(async () => {
      try {
        // After a change, the server is asked again: a logo's long cache must not hide a new photo.
        const response = await fetch(path, {
          credentials: "same-origin",
          ...(lookup.fresh ? { cache: "no-cache" } : {}),
        });
        if (!response.ok) {
          this.dropPictureUrl(path);
          return null;
        }
        const kind = pictureKind(response.headers.get("x-picture-kind"));
        return { url: await this.pictureUrl(path, await response.blob()), kind };
      } catch {
        return null;
      }
    });
  }

  /** The same URL again for the same picture, so avatars don't reload; a new one replaces the old. */
  private async pictureUrl(path: string, blob: Blob): Promise<string> {
    const print = `${blob.type}:${blob.size}:${fingerprint(new Uint8Array(await blob.arrayBuffer()))}`;
    const known = this.pictureUrls.get(path);
    if (known?.print === print) return known.url;
    if (known) releasePictureUrl(known.url);
    const url = await pictureSource(blob);
    this.pictureUrls.set(path, { url, print });
    return url;
  }

  private dropPictureUrl(path: string): void {
    const known = this.pictureUrls.get(path);
    if (!known) return;
    releasePictureUrl(known.url);
    this.pictureUrls.delete(path);
  }

  contactPhotoUrl(photo: string): string | null {
    return contactPhotoSource(photo, remoteImagePath);
  }

  /** Only the logo steps of the server's lookup, so a person's own picture never comes back. */
  async companyLogo(email: string): Promise<Blob | null> {
    await this.start();
    const path = senderPicturePath(email, { logo: true });
    if (!path) return null;
    try {
      const response = await fetch(path, { credentials: "same-origin" });
      return response.ok ? await response.blob() : null;
    } catch {
      return null;
    }
  }

  /**
   * Through the server's picture proxy, which is on our own origin, so the page may read what it
   * hands back. Without one, the page may only read images whose server allows it (CORS); dark
   * mode tries that itself.
   */
  async fetchMailImage(url: string): Promise<Blob | null> {
    const own = url.startsWith(`${window.location.origin}/`) ? url : remoteImagePath(url);
    if (!own) return null;
    try {
      const response = await fetch(own, { credentials: "same-origin" });
      return response.ok ? await response.blob() : null;
    } catch {
      return null;
    }
  }

  imageProxy(): ImageProxy | null {
    // Whatever can't be sent through it stays blocked by the reader's CSP, so `url` is a safe answer.
    return supports(REMOTE) ? (url) => remoteImagePath(url) ?? url : null;
  }

  imageSizes(): ImageSizeProbe | null {
    const path = imageSizesPath();
    if (!path) return null;
    return async (urls, onSize, signal) => {
      const { csrfToken } = (await import("../server")).currentSession();
      await probeImageSizes(path, csrfToken, urls, onSize, signal);
    };
  }

  /** `Email/imageText`; without the server's OCR there is nothing to ask. */
  async imageText(emailId: string, remote: boolean): Promise<ImageTextResult> {
    await this.start();
    if (!supports(IMAGETEXT)) return { emailId, unavailable: true, images: [], skipped: 0 };
    const target = unscopeId(emailId, this.accountId);
    const raw = await one<Record<string, unknown>>(
      "Email/imageText",
      { accountId: target.accountId, emailId: target.id, remote },
      [CORE, MAIL, IMAGETEXT],
    );
    return toImageTextResult(emailId, raw);
  }

  async companyDomain(email: string): Promise<string | null> {
    const domain = email.split("@")[1]?.toLowerCase();
    if (!domain || MAIL_PROVIDERS.has(domain)) return null;
    return domain;
  }

  async takeMailto(): Promise<MailtoDraft | null> {
    if (this.mailtoTaken) return null;
    this.mailtoTaken = true;
    const params = new URLSearchParams(window.location.search);
    const target = params.get("mailto");
    if (!target) return null;
    const { parseMailto } = await import("@/lib/mailto");
    return parseMailto(target);
  }

  subscribe(listener: (event: BackendEvent) => void): () => void {
    this.listeners.add(listener);
    void this.start();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stopPush?.();
        this.stopPush = null;
      }
    };
  }
}

/** Frees a picture's object URL; a `data:` one holds nothing to free (see pictureSource). */
function releasePictureUrl(url: string): void {
  if (url.startsWith("blob:")) URL.revokeObjectURL(url);
}

/** FNV-1a over the bytes: enough to tell whether a picture changed. */
function fingerprint(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return (hash >>> 0).toString(16);
}
