// Shapes shared by the UI and the mail engine. The Rust side serializes the
// same structures with serde (camelCase), see crates/uwumail-core/src/model.rs.

export type AccountColor = "pink" | "violet" | "sky" | "mint" | "amber" | "coral";

export const ACCOUNT_COLORS: readonly AccountColor[] = ["pink", "violet", "sky", "mint", "amber", "coral"];

export type AuthKind = "password" | "microsoft" | "google";

export type AccountStatus =
  | { state: "idle" }
  | { state: "syncing"; progress?: number }
  | { state: "offline" }
  | { state: "error"; message: string };

/** IMAP for reading plus SMTP for sending, or JMAP for both. */
export type Protocol = "imap" | "jmap";

export interface Account {
  id: string;
  name: string;
  email: string;
  displayName: string;
  color: AccountColor;
  auth: AuthKind;
  status: AccountStatus;
  protocol: Protocol;
  /** Protocols this account can switch to. */
  protocols: Protocol[];
}

/** An address a mailbox can send from. */
export interface Identity {
  /** The account id for the mailbox's own address. */
  id: string;
  accountId: string;
  email: string;
  name: string;
  /** The mailbox's own address: can be renamed, not removed. */
  primary: boolean;
  /** Comes from the mail server and is managed there. */
  fromServer: boolean;
}

/** A signature for one sender address; one can be the default for new mail and one for replies. */
export interface Signature {
  /** Empty when saving a new one. */
  id: string;
  email: string;
  name: string;
  html: string;
  forNew: boolean;
  forReplies: boolean;
}

export type FolderRole = "inbox" | "sent" | "drafts" | "archive" | "trash" | "junk";

/**
 * What the account may do in a folder (RFC 8621 `myRights`, plus `mayAdmin` for sharing). Its own
 * folders allow everything; folders somebody shares allow what they chose.
 */
export interface FolderRights {
  mayReadItems: boolean;
  mayAddItems: boolean;
  mayRemoveItems: boolean;
  maySetSeen: boolean;
  maySetKeywords: boolean;
  mayCreateChild: boolean;
  mayRename: boolean;
  mayDelete: boolean;
  /** May share it with others. */
  mayAdmin: boolean;
}

/** How much a folder or calendar is shared: read, read and write, or everything including sharing on. */
export type ShareLevel = "read" | "write" | "all";

/** Somebody on the same server, to share with (a JMAP Principal). */
export interface Person {
  /** The principal id, e.g. `p7`. */
  id: string;
  name: string;
  email: string;
}

export interface Share {
  person: Person;
  level: ShareLevel;
}

/** Somebody who shares folders with this account: their mailbox as far as they share it. */
export interface SharedAccount {
  id: string;
  /** The owner's login address. */
  email: string;
  /** The owner's name, or their address when the server doesn't say. */
  name: string;
  /** Every folder they share is read-only here. */
  readOnly: boolean;
}

export interface Folder {
  id: string;
  accountId: string;
  name: string;
  path: string;
  role: FolderRole | null;
  /** The folder this one is nested in. */
  parentId: string | null;
  /** False for containers that hold folders but no messages. */
  selectable: boolean;
  unread: number;
  total: number;
  /** What the account may do here; left out where the server doesn't say, which means everything. */
  rights?: FolderRights;
  /** Somebody else's folder, shared with the account: its `accountId` is theirs (see SharedAccount). */
  shared?: boolean;
  /** Who else sees it, by principal id; only for folders the account may share. */
  sharedWith?: Record<string, ShareLevel>;
}

export interface Address {
  name?: string;
  email: string;
}

/** Where the message list is looking. */
export type MailboxView =
  | { kind: "unified"; role: "inbox" | "unread" | "flagged" | "drafts" | "sent" }
  | { kind: "folder"; accountId: string; folderId: string }
  /** Every mail with one label (its keyword), across the folders, without trash and junk. */
  | { kind: "label"; keyword: string };

export type ListFilter = "all" | "unread" | "flagged" | "attachments";

export interface ThreadQuery {
  view: MailboxView;
  filter: ListFilter;
  search?: string;
  /** Only mail with every one of these label keywords (the chips above the list, `label:` in the search). */
  labels?: string[];
  conversations: boolean;
  /** Only mail from these mailboxes, e.g. the business ones; every mailbox when left out. */
  accountIds?: string[];
  /** More folders the unified inbox (and its unread view) takes in, see lib/arrangement. */
  includeFolderIds?: string[];
  cursor?: string;
  limit: number;
}

/**
 * Where "mark all as read" marks: a view's mail (with the mailboxes and extra folders of its
 * list), or every folder of a mailbox but trash and junk.
 */
export type MarkReadScope =
  | { kind: "view"; view: MailboxView; accountIds?: string[]; includeFolderIds?: string[] }
  | { kind: "account"; accountId: string };

export interface ThreadSummary {
  id: string;
  accountIds: string[];
  subject: string;
  participants: Address[];
  snippet: string;
  lastDate: string;
  messageCount: number;
  unreadCount: number;
  flagged: boolean;
  hasAttachments: boolean;
  /** Somewhere in the conversation is an unsent draft. */
  hasDraft: boolean;
  /**
   * The own keywords of its messages (lower case, without the `$` system ones), e.g. the labels
   * the AI assistant sets; left out where the backend doesn't know them.
   */
  keywords?: string[];
  /** Lowercase sender address → the shop address whose picture stands for it (shop mail sent through a service). */
  pictureAddresses?: Record<string, string>;
  /** Lowercase sender address → the id of its newest mail here, whose authentication decides its logo. */
  pictureMessages?: Record<string, string>;
  /** Lowercase sender addresses whose mail here the server wrote itself (UwUMail notices): shown with the UwUMail icon. */
  systemSenders?: string[];
}

export interface ThreadPage {
  threads: ThreadSummary[];
  nextCursor?: string;
}

export interface MessageFlags {
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  draft: boolean;
}

export interface Attachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  inline: boolean;
  /** The server's blob, so a forward can send it on without a download. */
  blobId?: string;
  /** For images the HTML shows through `cid:`. */
  contentId?: string;
}

/** How a newsletter says to unsubscribe. */
export interface Unsubscribe {
  /**
   * The server can unsubscribe with the one POST of RFC 8058 itself: it offers that, and the mail
   * has a List-Unsubscribe-Post header. The mail or the page is then only the way back.
   */
  oneClick: boolean;
  url?: string;
  mailto?: string;
}

/** What else there is when the one-click way didn't work: a mail, the sender's page, or nothing. */
export type UnsubscribeFallback = "mail" | "page" | null;

export type UnsubscribeOutcome =
  | { kind: "done"; via: "oneClick" | "mail" }
  | { kind: "openPage"; url: string }
  /** The server tried the one click, and the sender's side didn't take it. */
  | { kind: "oneClickFailed"; reason: string; fallback: UnsubscribeFallback };

export interface Message {
  id: string;
  threadId: string;
  accountId: string;
  folderId: string;
  from: Address;
  to: Address[];
  cc: Address[];
  /** Blind copies; only known for mail sent from this account (and missing in older caches). */
  bcc?: Address[];
  replyTo: Address[];
  subject: string;
  date: string;
  flags: MessageFlags;
  snippet: string;
  /** Already sanitized by the engine. Never contains scripts. */
  bodyHtml: string | null;
  bodyText: string | null;
  hasRemoteContent: boolean;
  attachments: Attachment[];
  unsubscribe?: Unsubscribe;
  /** Its own keywords (lower case, without the `$` system ones), e.g. AI assistant labels. */
  keywords?: string[];
  /** For shop mail sent through a service (Shopify, Sendcloud, …): the shop address whose picture stands for the sender. */
  pictureAddress?: string;
  /** The server wrote it itself (a UwUMail security notice or alert): shown with the UwUMail icon. */
  systemNotice?: boolean;
  /** The sign-in code or link the server found in it (`Email.verification`), expired ones too. */
  verification?: VerificationCode;
  /** A draft an AI assistant wrote (keyword `$aiDraft`): which connection, as the server names it. */
  aiDraft?: { connectionName: string };
}

/** What a code or a sign-in link is for, as the server reads it from the mail. */
export type CodePurpose = "login" | "signup" | "confirm-email" | "reset-password" | "confirm-action" | "other";

/**
 * A one-time code or a sign-in link the server found in a mail. "header" means the sender stated
 * it in signed headers (Verification-Info, DKIM checked), "heuristic" that it was read from the
 * text, so the origin is a guess and the code is never filled in by itself.
 */
export interface VerificationCode {
  id: string;
  emailId: string;
  /** The conversation of the mail, so the list can mark its row. */
  threadId?: string;
  kind: "otp" | "link";
  code?: string;
  url?: string;
  /** The site the code is for, e.g. login.bank.example. */
  origin: string;
  /** The sender's display name. */
  sender: string;
  /** The subject of the mail it came in. */
  subject?: string;
  purpose: CodePurpose;
  source: "header" | "heuristic";
  /** The browser extension or the apps may fill it in on `origin` by themselves (DMARC passed). */
  autofill: boolean;
  /** A sign-in link that leads to another domain than the sender's (`origin` is the link's). */
  foreign?: boolean;
  /** ISO 8601. */
  expiresAt: string;
}

export interface ThreadDetail {
  thread: ThreadSummary;
  messages: Message[];
}

export type FlagChange = Partial<Pick<MessageFlags, "seen" | "flagged">> & {
  /** Own keywords (e.g. AI assistant labels) to set (true) or take off (false). */
  keywords?: Record<string, boolean>;
};

export interface OutgoingAttachment {
  filename: string;
  mimeType: string;
  size: number;
  /**
   * Base64 content, or a blob already on the server (uploaded, or part of a stored mail). `accountId`
   * names the account that holds the blob when it may not be the sending one (a shared mailbox's mail).
   */
  source: { kind: "base64"; data: string } | { kind: "blob"; blobId: string; accountId?: string };
}

export interface OutgoingMessage {
  accountId: string;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  html: string;
  text: string;
  inReplyTo?: string;
  attachments: OutgoingAttachment[];
  /** The draft this was written in: saving replaces it, sending removes it. */
  draftKey?: string;
  /** One of the account's addresses; its own when left out. */
  fromEmail?: string;
}

/** A blocked sender: in this app, or on the UwUMail server of one account. */
export interface BlockedSender {
  /** An address or `@domain`; on a server also an IP address, network or host name. */
  entry: string;
  /** The account whose server keeps the entry; null for the app's own list. */
  accountId: string | null;
  serverId: string | null;
}

/** A moved message and the folder it came from, for undoing. */
export interface MovedMessage {
  id: string;
  fromFolderId: string;
}

/** A mail that went into the Snoozed folder, with what bringing it back needs. */
export interface SnoozedMessage {
  id: string;
  accountId: string;
  /** The Message-ID header, without angle brackets. */
  headerId: string;
  /** Where it came from; null when it already was in the Snoozed folder. */
  folderId: string | null;
}

/** Back in its folder; not in the Snoozed folder (any more); or this page can't tell yet. */
export type UnsnoozeOutcome = "moved" | "gone" | "waiting";

/**
 * What sending handed back. The server holds every mail back for the person's "undo send" window
 * (or until the time they chose) and only then sends it; until `sendAt` it can be cancelled.
 */
export interface SendReceipt {
  /** The server's submission; null where nothing can be taken back (the demo without a window). */
  submissionId: string | null;
  /** When the mail goes, or went. */
  sendAt: string;
  /** Still waiting on the server. False for servers that send at once. */
  pending: boolean;
}

/**
 * Where the account may send to. An administrator can limit an account to addresses on its own
 * server (UwUMail's `uwuInternalOnly`); the server then refuses every other recipient.
 */
export interface SendPolicy {
  internalOnly: boolean;
  /** The domains on this server, lowercase. Empty when the account may send anywhere, or the server didn't say. */
  internalDomains: string[];
}

export interface SendOptions {
  /** A later time to send at (ISO 8601), within `maxSendDelay`. Without it the undo window applies. */
  sendAt?: string;
}

/** A mail the server still holds back: sent later, or within its undo window. */
export interface ScheduledSend {
  /** The submission, for cancelling. */
  id: string;
  emailId: string;
  sendAt: string;
  subject: string;
  to: Address[];
}

export interface DraftSaveResult {
  draftKey: string;
  savedAt: string;
  /** The saved draft's id in the Drafts folder, to open it again (see `openDraft`). */
  emailId?: string;
  /** The attachments as the server now keeps them, in the same order: the next save sends these. */
  attachments?: OutgoingAttachment[];
}

/** A draft from the Drafts folder, ready to continue writing. */
export interface DraftContent {
  accountId: string;
  fromEmail: string | null;
  draftKey: string | null;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  html: string;
  /** The local id of the message it answers, if that is still around. */
  inReplyTo: string | null;
  attachments: OutgoingAttachment[];
}

/**
 * The picture for an address: a person's photo (a contact's, or their own profile picture), which
 * fills the avatar; a company's brand logo (fills it too, unless it is see-through); or a website
 * icon, which sits on a plain background.
 */
export interface SenderPicture {
  url: string;
  kind: "photo" | "logo" | "icon";
}

/** How a sender picture is looked up. */
export interface SenderPictureLookup {
  /** Only what the server has itself: no request to another server (the reader switched them off). */
  local?: boolean;
  /** Ask the server again instead of taking the browser's copy, after pictures changed. */
  fresh?: boolean;
  /**
   * The mail the sender is shown for: a company's logo then only as far as that mail authenticated
   * (BIMI with DMARC, the website icon with an aligned DKIM signature), see the server's
   * docs/sender-logos.md. Without it, as for the composer, the address alone.
   */
  message?: string;
}

export interface AttachmentContent {
  url: string;
  filename: string;
  mimeType: string;
  size: number;
  /** The file type can run code when opened. */
  dangerous: boolean;
}

export interface Contact {
  name?: string;
  email: string;
  lastUsed?: string;
  timesContacted: number;
}

export type Security = "tls" | "starttls" | "none";

export interface ServerSettings {
  host: string;
  port: number;
  security: Security;
}

export interface DiscoveredSettings {
  email: string;
  providerName?: string;
  /** "microsoft" / "google" when the provider requires OAuth sign-in. */
  oauth?: Exclude<AuthKind, "password">;
  imap: ServerSettings;
  smtp: ServerSettings;
  username: string;
  source: "ispdb" | "autoconfig" | "microsoft" | "srv" | "mx" | "guess";
  /** The JMAP session URL, when the server offers JMAP. */
  jmap?: string;
}

export interface NewAccount {
  displayName: string;
  email: string;
  auth: AuthKind;
  password?: string;
  imap: ServerSettings;
  smtp: ServerSettings;
  username: string;
  color: AccountColor;
  protocol: Protocol;
  jmapUrl?: string;
  /**
   * The address to sign in with, when it is not the mailbox itself: a shared
   * mailbox is opened by someone who has access to it.
   */
  signInAs?: string;
}

/** What a mailto: link asks for. */
export interface MailtoDraft {
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  body: string;
}

/** A calendar of the account. `color` is a CSS `#rrggbb`, or null for the app's default. */
export interface CalendarInfo {
  id: string;
  accountId: string;
  name: string;
  color: string | null;
  isDefault: boolean;
  isVisible: boolean;
  sortOrder: number;
  /** Its IANA zone; the default calendar's is the account's (Space reads "today" in it). */
  timeZone?: string | null;
  mayWrite: boolean;
  mayDelete: boolean;
  /** May change its name and colour and share it (own calendars, or shared with everything). */
  mayShare?: boolean;
  /** Who owns it, for a calendar somebody shares with the account; null for its own. */
  sharedBy?: { email: string; name: string } | null;
  /** Who else sees it, by principal id; only where the account may share it. */
  sharedWith?: Record<string, ShareLevel>;
  /**
   * The birthdays calendar the server makes from the contacts: read-only, never deleted, its
   * events open their contact.
   */
  isBirthdays?: boolean;
}

/** An answer to an invitation (iTIP): the participant's `participationStatus`. */
export type ParticipationStatus = "needs-action" | "accepted" | "tentative" | "declined";

/** An event somebody invited the account to, and how it answered so far. */
export interface Invitation {
  /** The stored event (the series for a repeating one), where the answer goes. */
  eventId: string;
  /** The account's participant in it. */
  participantKey: string;
  status: ParticipationStatus;
  /** Who invited, as an address (or a name) where the event says. */
  organizer: string | null;
  /** The organizer's address, for their picture; null where the event names none. */
  organizerEmail?: string | null;
}

/** What a scheduling mail says it is (its iCalendar METHOD). */
export type SchedulingMethod = "request" | "cancel" | "reply" | "other";

/** The event a scheduling mail names, as it sits in the calendar. */
interface MailSchedulingBase {
  title: string;
  /** UTC start, or the date of an all-day event. */
  start: string | null;
  allDay: boolean;
  method: SchedulingMethod;
  /**
   * The mail comes from who may say this (security-audit-0.16.0 WEBMAIL-2): the event's organizer
   * for invitations, updates and cancellations, a participant for answers; a cancellation of the
   * whole event also only once the calendar has it (W-33). An unverified one is shown as such, and
   * nothing is offered on its account.
   */
  verified: boolean;
}

/** The invitation a mail carries (its text/calendar part), as the server put it into the calendar. */
export interface MailInvitation extends Invitation, MailSchedulingBase {
  kind: "invitation";
  /** The event is cancelled, as the calendar says: a mail's word alone doesn't count (W-33). */
  cancelled: boolean;
}

/** An answer to the account's own event a mail carries, with the answer as the calendar has it. */
export interface MailReply extends MailSchedulingBase {
  kind: "reply";
  /** Who answered: their name where the event has one, else the mail's sender. */
  attendee: string;
  attendeeEmail: string;
  status: ParticipationStatus;
}

export type MailScheduling = MailInvitation | MailReply;

export type Weekday = "mo" | "tu" | "we" | "th" | "fr" | "sa" | "su";

/** The part of a recurrence rule the editor understands. */
export interface Recurrence {
  frequency: "daily" | "weekly" | "monthly" | "yearly";
  /** At least 1. */
  interval: number;
  /** Weekly only. */
  byDay: Weekday[] | null;
  /** "YYYY-MM-DD", inclusive, local. */
  until: string | null;
  count: number | null;
}

/** One event on screen: a single event, or one instance of a series. */
export interface CalendarOccurrence {
  /** Synthetic for instances of a series. */
  id: string;
  /** The stored event; the base event for a series. */
  eventId: string;
  accountId: string;
  calendarId: string;
  title: string;
  description: string;
  location: string;
  allDay: boolean;
  /** Local wall time in the viewer's zone, "YYYY-MM-DDTHH:mm:ss". */
  start: string;
  /** Exclusive, same format; all-day events end the next day at T00:00:00. */
  end: string;
  /** The event's own zone; null for all-day and floating events. */
  timeZone: string | null;
  /** The series rule; null when the event doesn't repeat. */
  recurrence: Recurrence | null;
  /** False when the stored rule says more than Recurrence can. */
  recurrenceEditable: boolean;
  recurrenceId: string | null;
  /** No write right, or somebody else's invitation. */
  readOnly: boolean;
  color: string | null;
  /** Somebody else's event the account was invited to, with its answer; null for its own. */
  invitation?: Invitation | null;
  /** Who takes part, the organizer first; empty for an event without participants. */
  participants?: EventParticipant[];
  /** An event of the birthdays calendar: whose date it is, and how old or how many years. */
  birthday?: OccurrenceBirthday | null;
  /** An event the server writes from a contact's activity, reminder or stay-in-touch (`uwuPrm`); read-only. */
  prm?: { kind: "activity" | "reminder" | "stayInTouch"; contactId: string | null } | null;
}

/** What a birthdays calendar event is for (the server's `uwuBirthday`). */
export interface OccurrenceBirthday {
  contactId: string;
  kind: "birth" | "wedding" | "other";
  /** The label of an "other" date ("Kennenlerntag"). */
  label: string | null;
  name: string;
  /** The year it happened; null when the card doesn't say. */
  year: number | null;
  /** The age (or years) on this occurrence; null without a year or in the year itself. */
  age: number | null;
}

/** A contact's reminder of their birthday and anniversary: days before, at a time of day ("09:00"). */
export interface BirthdayReminder {
  daysBefore: number;
  time: string;
}

/** How a birthday event of another calendar fits the contacts (see Backend.scanBirthdays). */
export type BirthdayMatch = "matched" | "known" | "conflict" | "ambiguous" | "unmatched";

/** A birthday found as an event in one of the calendars, with the contacts it may belong to. */
export interface BirthdayCandidate {
  eventId: string;
  calendarId: string;
  title: string;
  /** The name read from the title. */
  name: string;
  /** "YYYY-MM-DD", or "--MM-DD" without a year. */
  birthday: string;
  /** The event can be deleted afterwards (not in a subscribed or read-only calendar). */
  mayDeleteEvent: boolean;
  match: BirthdayMatch;
  /** The contacts it may belong to, the match first. */
  contacts: { contactId: string; name: string; birthday: string | null }[];
}

export interface BirthdayScan {
  candidates: BirthdayCandidate[];
  /** There were more than the server looked at. */
  truncated: boolean;
}

/** What to do with one found birthday: into a contact, or into a new one with this name. */
export type BirthdayImportEntry =
  { eventId: string; contactId: string; overwrite?: boolean } | { eventId: string; newContactName: string };

export interface BirthdayImportResult {
  imported: { eventId: string; contactId: string; created: boolean; eventDeleted: boolean }[];
  failed: { eventId: string; reason: string }[];
}

/** Someone taking part in an event, with their answer. */
export interface EventParticipant {
  name: string;
  /** Lower case; empty where the event names no address. */
  email: string;
  status: ParticipationStatus;
  organizer: boolean;
}

/** What the event editor saves. */
export interface EventInput {
  calendarId: string;
  title: string;
  description: string;
  location: string;
  allDay: boolean;
  /** Wall time in `timeZone`; all-day: dates at T00:00:00, end exclusive. */
  start: string;
  end: string;
  /** The device's IANA zone for timed events; null for all-day ones. */
  timeZone: string | null;
  /** Left as it was when `recurrenceEditable` was false. */
  recurrence: Recurrence | null;
}

export type EventDeleteScope = "occurrence" | "series";

/** An address book of the account (JMAP Contacts, a CardDAV address book on the server). */
export interface AddressBookInfo {
  id: string;
  accountId: string;
  name: string;
  isDefault: boolean;
  sortOrder: number;
  mayDelete: boolean;
}

/** Where an email address, phone number or postal address belongs. */
export type ContactKind = "home" | "work" | "other";

/** One entry of a contact; `id` is the entry's key in the card, empty for a new one. */
export interface ContactEmail {
  id: string;
  address: string;
  kind: ContactKind;
}

export interface ContactPhone {
  id: string;
  number: string;
  kind: ContactKind | "mobile";
}

export interface ContactPostal {
  id: string;
  street: string;
  postcode: string;
  locality: string;
  region: string;
  country: string;
  kind: ContactKind;
}

/** A contact as the contacts view shows it: the parts of the card the editor knows. */
export interface ContactRecord {
  id: string;
  accountId: string;
  addressBookId: string;
  /** The name to show: the full name, else given and surname, else the organization or the email. */
  displayName: string;
  given: string;
  surname: string;
  organization: string;
  title: string;
  emails: ContactEmail[];
  phones: ContactPhone[];
  addresses: ContactPostal[];
  /** "YYYY-MM-DD", or "--MM-DD" when the year isn't known. */
  birthday: string | null;
  /** The wedding anniversary, the same way. */
  anniversary?: string | null;
  /** Reminders of the birthday and anniversary; none by default. */
  reminders?: BirthdayReminder[];
  note: string;
  /**
   * The card's picture: a `data:` URI inside the card, or an `https:` link that is only ever
   * shown through the server (Backend.contactPhotoUrl).
   */
  photo: string | null;
  /** A group rather than a person; groups are shown but not edited. */
  isGroup: boolean;
  /** The vCard fields of the PRM; left out without `urn:uwumail:jmap:prm`. */
  profile?: ContactProfile;
  /** The own private PRM part of the card; left out without `urn:uwumail:jmap:prm`. */
  prm?: ContactPrm;
}

/** The PRM's fields that live in the vCard (shared with whoever shares the address book). */
export interface ContactProfile {
  nicknames: string[];
  pronouns: string | null;
  socialProfiles: SocialProfile[];
  websites: string[];
  department: string | null;
}

export interface SocialProfile {
  service: string;
  user: string;
  uri: string;
}

/** How we met: each part optional; `introducedBy` (a card) and `introducedByName` exclude each other. */
export interface HowMet {
  date: string | null;
  context: string | null;
  introducedBy: string | null;
  introducedByName: string | null;
}

/** What only the own account sees of a card (`uwu*`); the editor writes the first part. */
export interface ContactPrivate {
  favorite: boolean;
  archived: boolean;
  tags: string[];
  /** Days between contacts the person wants; null when off. */
  stayInTouchDays: number | null;
  howMet: HowMet | null;
  food: string | null;
}

export interface ContactPrm extends ContactPrivate {
  /** Set by the server from mail, events and activities. */
  lastContact: {
    date: string;
    source: "mail" | "event" | "activity" | "channel";
    /** With `channel`: which one (PRM 2). */
    channelId?: string;
  } | null;
  /** "YYYY-MM-DD" when the next contact is due; null without stay-in-touch. */
  stayInTouchDue: string | null;
  vcardBlobId: string | null;
}

export type Money = { amount: string; currency: string };

export const RELATIONS = [
  "partner",
  "spouse",
  "exPartner",
  "parent",
  "child",
  "sibling",
  "grandparent",
  "grandchild",
  "auntUncle",
  "nieceNephew",
  "cousin",
  "inLaw",
  "godparent",
  "godchild",
  "friend",
  "bestFriend",
  "colleague",
  "boss",
  "report",
  "mentor",
  "mentee",
  "neighbor",
  "acquaintance",
  "other",
] as const;
export type Relation = (typeof RELATIONS)[number];
export const PET_SPECIES = ["dog", "cat", "bird", "fish", "rabbit", "rodent", "reptile", "horse", "other"] as const;
export const LIFE_CATEGORIES = [
  "work",
  "education",
  "family",
  "relationship",
  "home",
  "health",
  "travel",
  "achievement",
  "loss",
  "other",
] as const;
export type RepeatFrequency = "week" | "month" | "year";

/** One PRM entry of a contact (`ContactEntry`), told apart by `kind`. */
export type ContactEntryData =
  | { kind: "note"; pinned: boolean }
  | {
      kind: "relationship";
      relation: Relation;
      relatedContactId: string | null;
      name: string | null;
      label: string | null;
      /** The mirror on the related card; set by the server. */
      pairId?: string | null;
    }
  | { kind: "pet"; name: string; species: (typeof PET_SPECIES)[number] }
  | { kind: "lifeEvent"; category: (typeof LIFE_CATEGORIES)[number] }
  | { kind: "activity"; time: string | null; durationMinutes: number | null }
  | {
      kind: "reminder";
      time: string | null;
      repeat: { frequency: RepeatFrequency; interval: number } | null;
      emailAlert: boolean;
    }
  | { kind: "task"; done: boolean; doneAt?: string | null }
  | {
      kind: "gift";
      direction: "idea" | "given" | "received";
      url: string | null;
      price: Money | null;
      occasion: string | null;
    }
  | { kind: "debt"; direction: "iOwe" | "owesMe"; amount: Money; settled: boolean; settledAt?: string | null };

export interface EntryCommon {
  contactIds: string[];
  title: string | null;
  text: string | null;
  /** "YYYY-MM-DD". */
  date: string | null;
}

/** What the client writes; `doneAt` and `settledAt` are the server's. */
export type ContactEntryInput = EntryCommon & ContactEntryData;
export type ContactEntryKind = ContactEntryData["kind"];

export type ContactEntry = ContactEntryInput & { id: string; createdAt: string; updatedAt: string };

/** A mail to or from a contact, for the history. */
export interface ContactMail {
  id: string;
  threadId: string;
  subject: string;
  from: Address | null;
  preview: string;
  date: string;
}

export interface ContactMailPage {
  mails: ContactMail[];
  /** The position of the next page; null at the end. */
  next: number | null;
}

/** Where activities and reminders go: a calendar of their own, none, or one of the own calendars. */
export type PrmCalendarChoice = "auto" | "off" | string;

export interface PrmSupport {
  available: boolean;
  /** Entries become calendar events. */
  calendars: boolean;
  /** Channels, chats, signals and suggestions (`urn:uwumail:jmap:prmchannels`, PRM 2). */
  channels: boolean;
}

/** What the contact editor saves. Entries keep their `id` so what the editor doesn't show stays. */
export interface ContactInput {
  addressBookId: string;
  given: string;
  surname: string;
  organization: string;
  title: string;
  emails: ContactEmail[];
  phones: ContactPhone[];
  addresses: ContactPostal[];
  /** Left as it was when `birthdayChanged` is false. */
  birthday: string | null;
  birthdayChanged: boolean;
  /** Left as it was when `anniversaryChanged` isn't true. */
  anniversary?: string | null;
  anniversaryChanged?: boolean;
  /** Left as they were when undefined. */
  reminders?: BirthdayReminder[];
  note: string;
  /**
   * A new picture as a `data:image/jpeg` URI (cropped in the browser), or null to remove the
   * card's; left out, the card keeps its picture.
   */
  photo?: string | null;
  /** Left as they were when undefined. */
  profile?: ContactProfile;
  /** The private part the editor shows (tags, how met, food); left as it was when undefined. */
  prm?: Pick<ContactPrivate, "tags" | "howMet" | "food">;
}

/**
 * Who sees the own profile picture: nobody, people of the same server, or everyone — other mail
 * servers and apps too, through Libravatar.
 */
export type PictureVisibility = "off" | "server" | "public";

/** The own profile picture and who may see it. */
export interface ProfilePicture {
  /** Where to show it from (an object URL); null without a picture. */
  url: string | null;
  visibility: PictureVisibility;
  /** Sent along in mails as a `Face:` header; only while the picture is public. */
  sendFace: boolean;
  updated: string | null;
}

/** What the server allows for the own picture. */
export interface ProfilePictureOptions {
  /** Largest upload in bytes. */
  maxSize: number;
  /** False when the admin switched public pictures off for the server or the account's domain. */
  mayBePublic: boolean;
}

export interface ProfilePicturePatch {
  visibility?: PictureVisibility;
  sendFace?: boolean;
}

/**
 * A masked address: a random address for one website that delivers to the account (Fastmail's
 * MaskedEmail). `pending` ones wait for their first mail, `deleted` ones refuse mail for good.
 */
export type MaskedState = "pending" | "enabled" | "disabled" | "deleted";

export interface MaskedAddress {
  id: string;
  email: string;
  state: MaskedState;
  /** The site it is for, as an origin like `https://shop.example`; empty when not given. */
  forDomain: string;
  description: string;
  /** A link back to where it is used, e.g. a password manager's entry. */
  url: string | null;
  createdAt: string;
  /** When the latest mail to it arrived; null before the first. */
  lastMessageAt: string | null;
  /** Who made it, as the server says (`JMAP`, `Portal`, …). */
  createdBy: string;
}

// ---------------------------------------------------------------------------------------------
// Parcels (UwUMail Server's `urn:uwumail:jmap:shipments`, see the server's docs/jmap-shipments.md).
// The server finds them in shipping mails; clients such as Home Assistant add the live status.

export type ShipmentCarrier =
  "dhl" | "deutschePost" | "dpd" | "hermes" | "gls" | "ups" | "amazonLogistics" | "fedex" | "other";

export type ShipmentStatus =
  | "ordered"
  | "shipped"
  | "inTransit"
  | "outForDelivery"
  | "delivered"
  | "readyForPickup"
  | "deliveryFailed"
  | "returned"
  | "cancelled";

export interface ShipmentEvent {
  at: string;
  status: ShipmentStatus | null;
  text: string;
  location: string | null;
  /** Where it came from: `mail`, `ai`, `carrier` (the server asked it) or `client` (then `clientName` says which). */
  source: string;
  clientName: string | null;
  emailId: string | null;
}

export interface ShipmentPickup {
  kind: "packstation" | "postOffice" | "parcelShop" | "accessPoint";
  name: string;
  address: string;
  /** The last day to collect it, "YYYY-MM-DD"; null when not known. */
  until: string | null;
}

export interface Shipment {
  id: string;
  carrier: ShipmentCarrier;
  number: string;
  trackingUrl: string | null;
  /** The shop's own tracking page; null when the server doesn't know one (or is older). */
  shopTrackingUrl: string | null;
  /** The name the person gave it; null shows the shop. */
  title: string | null;
  merchant: string | null;
  orderRef: string | null;
  status: ShipmentStatus;
  statusAt: string | null;
  expected: { from: string; to: string | null; allDay: boolean } | null;
  deliveredAt: string | null;
  pickup: ShipmentPickup | null;
  hidden: boolean;
  /** The mails it was found in. */
  emailIds: string[];
  /** Oldest first. */
  events: ShipmentEvent[];
  /** When the server last asked the carrier; null when never (or an older server). */
  lookedUpAt: string | null;
  /** How that last question went wrong; null when it went well or was never asked. */
  lookupError: ShipmentLookupError | null;
  created: string;
  updated: string;
  /** The parcels the person put into this one, oldest first; null when the server doesn't know merging (older than 0.40). */
  merged: ShipmentMerged[] | null;
  /** Its payments, invoices and refunds in short (empty without receipts on the server). */
  receipts: ShipmentReceipt[];
}

/** A receipt as a parcel lists it (`Shipment.receipts`). */
export interface ShipmentReceipt {
  id: string;
  kind: ReceiptKind;
  amount: number;
  currency: string;
  method: string | null;
  /** It has a PDF document. */
  invoice: boolean;
}

/** A parcel merged into another: what is left of it to show and to take it out again by. */
export interface ShipmentMerged {
  id: string;
  carrier: ShipmentCarrier;
  number: string;
  trackingUrl: string | null;
  merchant: string | null;
  orderRef: string | null;
}

/** A sender whose mail makes no parcel any more (`Shipment/ignored`). */
export interface IgnoredSender {
  id: string;
  sender: string;
}

export type ShipmentLookupError = "notFound" | "unavailable" | "rateLimited";

/** Why `Shipment/refresh` didn't ask the carrier about a parcel. */
export type ShipmentNotRefreshed = "tooSoon" | "notSupported" | "unavailable" | "notFound";

export interface ShipmentInput {
  carrier: ShipmentCarrier;
  number: string;
  title?: string | null;
  /** The mail the parcel came in, added by hand from the reader ("Als Paket erkennen"). */
  emailId?: string;
}

/** What "Als Paket erkennen" did with one mail (`Shipment/fromEmail`). */
export interface ShipmentDetected {
  /** The parcel the mail now belongs to; null when it named no carrier and number. */
  shipmentId: string | null;
  /** A new parcel (else the mail went into one already there). */
  created: boolean;
  /** The sender learned for later mail, when asked to. */
  learnedSender: string | null;
  /** Nothing found: the carrier and the shop or sender the server guessed, for the add dialog. */
  carrier: ShipmentCarrier | null;
  merchant: string | null;
}

/** Whether parcels are there: the server offers them (`offered`), and this account kept them on (`enabled`). */
export interface ShipmentsSupport {
  offered: boolean;
  enabled: boolean;
  /** The carriers the server asks itself for this account; empty while the lookup is off (or on older servers). */
  lookupCarriers: ShipmentCarrier[];
  /** The server can read one mail again on request (`fromEmail` in the capability); older servers can't. */
  detect: boolean;
}

/** An event set by hand, or one to take back: by its `at` and status, as it was sent. */
export interface ShipmentMark {
  at: string;
  status: ShipmentStatus;
}

export interface ShipmentPatch {
  title?: string | null;
  hidden?: boolean;
  addEvents?: ShipmentMark[];
  removeEvents?: ShipmentMark[];
  /** Other parcels to put into this one, or to take out again. */
  mergeIds?: string[];
  unmergeIds?: string[];
}

// ---------------------------------------------------------------------------------------------
// Receipts („Belege“, UwUMail Server's `urn:uwumail:jmap:receipts`, see the server's docs/jmap-receipts.md).

export type ReceiptKind = "payment" | "invoice" | "refund";

/** A PDF of a receipt's mails, kept with the receipt even when the mail is deleted. */
export interface ReceiptDocument {
  /** Null once the mail is deleted. */
  emailId: string | null;
  blobId: string;
  name: string;
  type: string;
  size: number;
}

/** The receipts of a filter; `complete` is false when the list stopped before the last one. */
export interface ReceiptList {
  receipts: Receipt[];
  complete: boolean;
}

export interface Receipt {
  id: string;
  kind: ReceiptKind;
  /** Minor units (cents), negative for a refund. */
  amount: number;
  /** ISO 4217. */
  currency: string;
  payee: string;
  payeeAddress: string | null;
  provider: string | null;
  method: string | null;
  transactionId: string | null;
  orderRef: string | null;
  invoiceRef: string | null;
  /** `YYYY-MM-DD`. */
  date: string;
  business: boolean;
  merchantRemembered: boolean;
  shipmentId: string | null;
  /** Oldest first. */
  emailIds: string[];
  documents: ReceiptDocument[];
  /** Set while a deleted business receipt waits in the trash. */
  trashedAt: string | null;
  purgeAfter: string | null;
  created: string;
  updated: string;
}

/** Whether receipts are there for this account, and how the server keeps them. */
export interface ReceiptsSupport {
  enabled: boolean;
  /** Days a deleted business receipt stays in the trash. */
  graceDays: number;
  retentionYears: number;
  exportFormats: ReceiptExportFormat[];
}

/** `Receipt/query` conditions; `after` inclusive, `before` exclusive (`YYYY-MM-DD`). */
export interface ReceiptFilter {
  after?: string;
  before?: string;
  business?: boolean;
  kind?: ReceiptKind;
  text?: string;
  emailId?: string;
  shipmentId?: string;
  trashed?: boolean;
}

export interface ReceiptPatch {
  business?: boolean;
  merchantRemembered?: boolean;
  shipmentId?: string | null;
  /** Back from the trash. */
  restore?: true;
}

export type ReceiptExportFormat = "csv" | "zip";

export interface ReceiptExportInput {
  after: string;
  before: string;
  /** Only business receipts; false exports all. */
  business: boolean;
  format: ReceiptExportFormat;
}

/** A file ready to download. */
export interface ReceiptExportFile {
  url: string;
  name: string;
}

// ---------------------------------------------------------------------------------------------
// News (UwUMail Server's `urn:uwumail:jmap:news`, see the server's docs/news.md). The server
// fetches the feeds; the webmail only shows them. Newsletters are items with the mail behind them.

/** What the server allows; null from `newsSupport()` while the admin has News off. */
export interface NewsSupport {
  maxSources: number;
  maxCollections: number;
  retentionDays: number[];
  defaultRetentionDays: number;
}

/** What a newsletter source takes: a list (`List-Id`), a sender address or a whole domain. */
export interface NewsMatcher {
  type: "listId" | "sender" | "domain";
  value: string;
}

export interface NewsSource {
  id: string;
  kind: "feed" | "mail";
  matcher: NewsMatcher | null;
  url: string | null;
  /** The person's own name; null shows `feedTitle`. */
  title: string | null;
  feedTitle: string | null;
  siteUrl: string | null;
  iconUrl: string | null;
  notify: boolean;
  fullText: boolean;
  position: number;
  folder: string | null;
  lastFetchAt: string | null;
  lastError: string | null;
  failures: number;
}

export interface NewsRules {
  any: string[];
  all: string[];
  exclude: string[];
  searchIn: "title" | "titleAndContent";
}

export interface NewsCollection {
  id: string;
  name: string;
  /** Null: every source. */
  sourceIds: string[] | null;
  rules: NewsRules;
  notify: boolean;
  position: number;
}

export interface NewsItem {
  id: string;
  sourceId: string;
  /** A newsletter: the mail to show instead of `contentHtml`. */
  emailId: string | null;
  title: string;
  link: string | null;
  author: string | null;
  publishedAt: string | null;
  receivedAt: string;
  summary: string;
  imageUrl: string | null;
  hasFullText: boolean;
  isRead: boolean;
  isStarred: boolean;
}

/** The item's HTML, cleaned by the server; asked for only when it is opened. */
export interface NewsContent {
  contentHtml: string;
  fullTextHtml: string | null;
}

export interface NewsFilter {
  sourceId?: string;
  collectionId?: string;
  isUnread?: boolean;
  isStarred?: boolean;
  text?: string;
}

/** A feed the server found at an address. */
export interface NewsFeedChoice {
  url: string;
  title: string | null;
  siteUrl: string | null;
}

export type NewsSourceInput =
  | { kind: "feed"; url: string; title?: string | null; folder?: string | null }
  | { kind: "mail"; matcher: NewsMatcher; title?: string | null };

export interface NewsSourcePatch {
  title?: string | null;
  notify?: boolean;
  fullText?: boolean;
  folder?: string | null;
}

export type NewsCollectionInput = Omit<NewsCollection, "id" | "position">;

/** How the add went: the new source, or several feeds to choose from. */
export type NewsAddOutcome = { id: string } | { feeds: NewsFeedChoice[] };

export interface NewsMatcherSuggestion extends NewsMatcher {
  /** The person's source with this matcher already. */
  sourceId: string | null;
}

export interface NewsImportResult {
  created: number;
  skipped: number;
}

/** What the server lets the account make masked addresses on. */
export interface MaskedOptions {
  /**
   * The domains a new one may go on; null when the server doesn't say (older servers), which
   * leaves the choice to it. Empty: nobody enabled masked addresses for the account.
   */
  domains: string[] | null;
  /** The one taken when none is named; null leaves it to the server. */
  defaultDomain: string | null;
}

/** A new masked address, made by hand and therefore `enabled` at once. */
export interface MaskedAddressInput {
  description: string;
  forDomain: string;
  url: string | null;
  /** Put in front of the random part: `a-z`, `0-9` and `_`, up to 64. */
  emailPrefix?: string;
  /** One of `MaskedOptions.domains`; the server's default when left out. */
  domain?: string;
}

export interface MaskedAddressPatch {
  /** Never back to `pending`. */
  state?: Exclude<MaskedState, "pending">;
  description?: string;
  forDomain?: string;
  url?: string | null;
}

/** A mail found in the server's backups (UwUMail's `urn:uwumail:jmap:backups`); only the account's own. */
export interface BackupMail {
  id: string;
  subject: string;
  from: Address[];
  to: Address[];
  receivedAt: string;
  size: number;
  /** The folder it was in. */
  folder: string;
  /** When the backups it is in were made, oldest first. */
  snapshots: string[];
  /** The account has it already (the same Message-ID or content). */
  inMailbox: boolean;
}

/** Searched in the headers: the subject, senders and recipients; dates are of when it arrived. */
export interface BackupQuery {
  text?: string;
  after?: string;
  before?: string;
}

export interface BackupSearchResult {
  list: BackupMail[];
  /** While `done` is below `total`, older backups are still being read and more may turn up. */
  indexing: { done: number; total: number };
}

/** One mail read from the backup: its text only, never HTML, and what is attached. */
export interface BackupMailContent extends BackupMail {
  text: string;
  attachments: { name: string; type: string; size: number }[];
}

export type BackupRestoreProblem = "notFound" | "overQuota" | "invalidEmail" | "other";

export interface BackupRestoreResult {
  /** Mail id → the id of the folder "Restored <date>" it went into. */
  restored: Record<string, string>;
  alreadyThere: string[];
  notRestored: Record<string, BackupRestoreProblem>;
}

/** What the server found out about one remote picture of a mail, see `Backend.imageSizes`. */
export interface RemoteImageSize {
  /** The picture's address as the mail has it, not the server's proxy address. */
  url: string;
  /** Pixels; null while the picture loads fine but its size is unknown. */
  width: number | null;
  height: number | null;
  /** The picture can't be had: a dead host, an error, or not a picture. */
  failed: boolean;
}

/**
 * Asks the server for the sizes of a mail's remote pictures. `onSize` runs once per address as
 * soon as the server knows, in any order; the promise settles when every address is answered or
 * the server gave up. It rejects when the server can't be asked at all.
 */
export type ImageSizeProbe = (
  urls: string[],
  onSize: (size: RemoteImageSize) => void,
  signal: AbortSignal,
) => Promise<void>;

/** The text in a mail's pictures, read by the server (OCR). */
export interface ImageTextResult {
  emailId: string;
  /** The server can't read pictures (no OCR there); `images` is then empty. */
  unavailable: boolean;
  images: ImageText[];
  /** Pictures the server left out, e.g. too big or too many. */
  skipped: number;
}

export interface ImageText {
  /** `cid:<content-id>` for an embedded picture, `blob:<blobId>` for an attached one, else the https URL. */
  source: string;
  text: string;
  width: number;
  height: number;
}

export type BackendEvent =
  | { type: "mail:changed"; accountId: string }
  | { type: "mail:received"; accountId: string; messageIds: string[] }
  | { type: "account:status"; accountId: string; status: AccountStatus }
  /** Mail waiting to be sent changed: a new one, a cancelled one, or one that went. */
  | { type: "scheduled:changed" }
  | { type: "compose:mailto" }
  /** The account's shared settings changed, here or on another device (e.g. signatures). */
  | { type: "settings:changed"; accountId: string; state?: string }
  /** Folders shared with the account came or went, or changed between read-only and writable. */
  | { type: "accounts:changed" }
  /** Calendars or events changed, here or on another device. */
  | { type: "calendar:changed" }
  /** Address books or contacts changed, here or on another device. */
  | { type: "contacts:changed" }
  /** Masked addresses changed, here, on another device, or by arriving mail. */
  | { type: "masked:changed" }
  /** Parcels changed: a shipping mail arrived, a client wrote a status, or they were edited here. */
  | { type: "shipments:changed" }
  /** Receipts changed: a payment mail arrived, or they were edited here or elsewhere. */
  | { type: "receipts:changed" }
  /** News changed: new items, marks or sources, here or elsewhere. */
  | { type: "news:changed" }
  /** Space changed: notes, journal entries or tasks, here, in another app or over CalDAV. */
  | { type: "space:changed" }
  /** A Space task's reminder rang (`SpaceReminder`), while the webmail is open. */
  | { type: "space:reminder"; taskId: string; title: string }
  /** The evening review came (`SpaceReview`), while the webmail is open. */
  | ({ type: "space:review" } & SpaceReview)
  /** The December offer of a year review came (`SpaceYearReview`), while the webmail is open. */
  | { type: "space:yearReview"; year: number }
  /** The own profile picture or its settings changed, here or elsewhere. */
  | { type: "profile:changed" }
  /** The AI assistant's providers, settings or labels changed, here or on another device. */
  | { type: "assist:changed" }
  /** Approvals of AI assistants came, were decided or ran out (`McpApproval`). */
  | { type: "approvals:changed" };

// ---------------------------------------------------------------------------------------------
// AI assistant (UwUMail Server's `urn:uwumail:jmap:assist`, see the server's docs/jmap-assist.md).
// Every call to a model is made by the server; the webmail only asks it and shows the answers.

/** What the assistant does, as the server names it. */
export type AssistFeature = "compose" | "summarize" | "spamCheck" | "extractEvents" | "autoLabels";

export const ASSIST_FEATURES: readonly AssistFeature[] = [
  "compose",
  "summarize",
  "spamCheck",
  "extractEvents",
  "autoLabels",
];

/**
 * Per feature, whether this person can use it right now. `autoLabels` means it *can* be switched
 * on; whether it is on is `AssistSettings.autoLabels`.
 */
export type AssistFeatures = Record<AssistFeature, boolean>;

/** What the server allows the person, from the own account's capability. */
export interface AssistOptions {
  features: AssistFeatures;
  /** People may add providers with their own keys. */
  mayAddProviders: boolean;
  /** Such a provider may point into the local network (Ollama on the LAN). */
  mayUsePrivateAddresses: boolean;
  maxProviders: number;
  maxLabels: number;
  maxInstructionChars: number;
  maxTextChars: number;
  /** The base labels the server knows; empty on servers before 0.22. */
  baseLabels: LabelBase[];
}

export type AssistProviderKind =
  "openai" | "anthropic" | "gemini" | "mistral" | "openrouter" | "ollama" | "openaiCompatible" | "chatgpt";

/** A way to reach a model: the admin's for the server, or the person's own with their key. */
export interface AssistProvider {
  id: string;
  name: string;
  kind: AssistProviderKind;
  scope: "server" | "personal";
  /** For `ollama` and `openaiCompatible`; null for server providers and fixed addresses. */
  baseUrl: string | null;
  hasKey: boolean;
  /** The last four characters of the key, like `…a1b2`. */
  keyHint: string | null;
  /** The model for writing. */
  model: string | null;
  /** The cheaper model for everything else; `model` when null. */
  fastModel: string | null;
  features: AssistFeature[];
  /** A server provider's daily limit per person. */
  quota: { requestsPerDay: number | null; tokensPerDay: number | null } | null;
  /** `chatgpt`: an unofficial way to use a ChatGPT subscription. */
  experimental: boolean;
  /** `chatgpt`: signed in; others: a key is stored or none is needed. */
  connected: boolean;
  /** Own providers: the price set by hand, USD per million tokens; null follows the known prices. */
  inputPricePerMillion?: number | null;
  outputPricePerMillion?: number | null;
  /** What the default model costs as the server knows it; null when it doesn't (or an older server). */
  price?: AssistPrice | null;
}

/** A model's price in USD per million tokens, and where it comes from. */
export interface AssistPrice {
  inputPerMillion: number;
  outputPerMillion: number;
  source: "auto" | "manual" | "free";
}

/** What something costs, in the currency asked for and in USD. */
export interface AssistCost {
  amount: number;
  /** ISO 4217, e.g. `EUR`. */
  currency: string;
  usd: number | null;
}

/** What may be set on an own provider. `apiKey` left out keeps the stored key, `""` removes it. */
export interface AssistProviderInput {
  name?: string;
  /** Only when it is made. */
  kind?: AssistProviderKind;
  baseUrl?: string | null;
  apiKey?: string;
  model?: string | null;
  fastModel?: string | null;
  /** USD per million tokens; null goes back to the known prices. */
  inputPricePerMillion?: number | null;
  outputPricePerMillion?: number | null;
}

export interface AssistModel {
  id: string;
  name: string;
}

/** The models a provider offers, and its settings (or the kind's suggestion). */
export interface AssistModels {
  models: AssistModel[];
  model: string | null;
  fastModel: string | null;
}

/** OpenAI's device-code login for a `chatgpt` provider (experimental). */
export interface ChatgptLogin {
  userCode: string;
  verificationUri: string;
  /** Seconds between two polls. */
  interval: number;
  expiresAt: string | null;
}

export interface ChatgptPoll {
  status: "pending" | "connected" | "expired" | "failed";
  description: string | null;
}

/** A provider, and a model of it; `model` null means the provider's own for that feature. */
export interface AssistChoice {
  providerId: string;
  model: string | null;
}

/** What a feature really uses. */
export interface AssistEffective {
  providerId: string;
  providerName: string;
  model: string | null;
  scope: "server" | "personal";
}

export interface AssistSettings {
  /** What every feature uses unless it has its own choice. */
  default: AssistChoice | null;
  features: Record<AssistFeature, AssistChoice | null>;
  /** Labels are put on incoming mail (opt-in). */
  autoLabels: boolean;
  /** Per feature what will really be used, or null when nothing can. */
  effective: Record<AssistFeature, AssistEffective | null>;
}

/** A change of the settings: only what is named changes, per feature too. */
export interface AssistSettingsPatch {
  default?: AssistChoice | null;
  features?: Partial<Record<AssistFeature, AssistChoice | null>>;
  autoLabels?: boolean;
}

export interface AssistTokenUsage {
  inputTokens: number;
  outputTokens: number;
}

/** Who answered: comes with every answer of a model. */
export interface AssistAnswer {
  providerId: string;
  providerName: string;
  model: string | null;
  usage: AssistTokenUsage | null;
}

export type AssistComposeMode = "write" | "rewrite" | "adjust";

export type AssistPreset = "formal" | "casual" | "shorter" | "friendlier" | "clearer" | "proofread" | "translate";

export const ASSIST_PRESETS: readonly AssistPreset[] = [
  "formal",
  "casual",
  "shorter",
  "friendlier",
  "clearer",
  "proofread",
  "translate",
];

/** `Assist/compose`: a new text from an instruction, or the draft's text rewritten. */
export interface AssistComposeRequest {
  mode: AssistComposeMode;
  instruction?: string | null;
  preset?: AssistPreset | null;
  /** For `translate`: a language name or tag. */
  targetLanguage?: string | null;
  /** The draft as plain text; needed for `rewrite` and `adjust`. */
  text?: string | null;
  subject?: string | null;
  /** The mail being answered, as context. */
  replyToEmailId?: string | null;
  /** `write` only: also propose a subject. */
  wantSubject?: boolean;
  /** The UI language as a hint. */
  language?: string | null;
}

export interface AssistComposeResult extends AssistAnswer {
  text: string;
  /** A proposed subject, or null. */
  subject: string | null;
}

/** One mail, or a whole conversation. */
export interface AssistSummarizeRequest {
  emailId?: string | null;
  threadId?: string | null;
  language?: string | null;
}

export interface AssistSummary extends AssistAnswer {
  emailId: string | null;
  threadId: string | null;
  /** One or two sentences, then up to five lines starting with `- `. */
  summary: string;
}

/** What the text arrives in while the model writes (the stream endpoint). */
export interface AssistStreamHandlers {
  onSubject?: (subject: string) => void;
  /** The next piece of the text. */
  onDelta?: (text: string) => void;
  /** Aborting closes the request, which stops the model. */
  signal?: AbortSignal;
}

export type AssistVerdict = "legitimate" | "suspicious" | "spam" | "phishing";

/** What the server itself found about a mail, next to the model's opinion. */
export interface AssistSpamSignals {
  /** SPF, DKIM and DMARC as the server recorded them; null each when the mail came from no other server. */
  authentication: {
    spf: string | null;
    dkim: string | null;
    dmarc: string | null;
    fromDomain: string | null;
  };
  /** The spam filter's points and its limit for Junk; null when it did not look. */
  spamScore: number | null;
  spamThreshold: number | null;
  /** The rules that counted. */
  tests: string[];
  inJunk: boolean;
  sender: {
    address: string;
    earlierMessages: number;
    earlierInJunk: number;
    writtenTo: number;
    inContacts: boolean;
    /** When the first mail from it came (UTC), null when this is the first. */
    firstSeen: string | null;
  };
}

export interface AssistSpamCheck extends AssistAnswer {
  emailId: string;
  verdict: AssistVerdict;
  /** 0 to 1. */
  confidence: number;
  /**
   * What the model said when the server moved it back into the range the facts allow (see
   * `facts.allowed`); absent when the verdict is the model's own.
   */
  modelVerdict?: AssistVerdict;
  reasons: string[];
  /**
   * The same reasons with what each rests on: a quote from the mail or one of the server's
   * facts. Reasons the mail does not back are not in here (only counted in `droppedReasons`).
   */
  reasonDetails: AssistSpamReason[];
  /** How many reasons of the model were left out because nothing in the mail backs them. */
  droppedReasons: number;
  /** What the server weighed before the model said anything; null from older servers. */
  facts: AssistSpamFacts | null;
  signals: AssistSpamSignals;
}

/** A reason of the spam check and the evidence it cites. */
export interface AssistSpamReason {
  text: string;
  /** Words from the mail the reason rests on, as they stand there. */
  quote: string | null;
  /** The server fact it rests on (`F3`), when it cites one. */
  fact: string | null;
}

/** How far the facts point towards spam, from "clean" to "spam". */
export type AssistSpamBand = "clean" | "leaningClean" | "unclear" | "leaningSpam" | "spam";

/** One fact the server weighed, by a stable code (`DMARC_PASS`, `LOOKALIKE_BRAND_FROM`, …). */
export interface AssistSpamEvidence {
  code: string;
  tone: "good" | "bad";
  /** How much it moved the score; positive is towards spam. */
  weight: number;
  /** What exactly was seen (a domain, a count); technical, not translated. */
  detail: string | null;
  /** Part of the phishing checks. */
  phishing: boolean;
}

/** The server's own weighing: the facts decide the range, the model only explains within it. */
export interface AssistSpamFacts {
  score: number;
  band: AssistSpamBand;
  evidence: AssistSpamEvidence[];
  /** The verdicts the model could choose from. */
  allowed: AssistVerdict[];
  defaultVerdict: AssistVerdict;
}

/** Somebody an event names, with an address from the address book or the mail's headers. */
export interface AssistEventParticipant {
  name: string;
  email: string;
}

/**
 * An appointment, deadline or trip the model read out of a mail. `start` and `end` are JMAP
 * LocalDateTimes (`2026-10-06T09:30:00`); all-day events start at `T00:00:00` and end the day
 * after the last one. `timeZone` is null when the mail names none (use the person's).
 */
export interface AssistEvent {
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  timeZone: string | null;
  location: string | null;
  description: string | null;
  /** Only ever an `https` address that is in the mail. */
  url: string | null;
  participants: AssistEventParticipant[];
  /** 0 to 1. */
  confidence: number;
  /** The text it was read from, as it stands in the mail. */
  quote: string;
}

export interface AssistEventsResult {
  events: AssistEvent[];
  /** Who answered; null where the backend doesn't say. */
  answer?: AssistAnswer | null;
}

/** The methods whose cost `Assist/estimate` can tell before asking the model. */
export type AssistEstimateMethod =
  "Assist/compose" | "Assist/summarize" | "Assist/spamCheck" | "Assist/extractEvents" | "AssistLabel/suggest";

/** What would be asked: the same arguments the real call gets. */
export type AssistEstimateRequest =
  | { method: "Assist/compose"; request: AssistComposeRequest }
  | { method: "Assist/summarize"; request: AssistSummarizeRequest }
  | { method: "Assist/spamCheck"; emailId: string; language?: string | null }
  | { method: "Assist/extractEvents"; emailId: string; includeImages: boolean }
  | { method: "AssistLabel/suggest"; emailId: string; language?: string | null };

/**
 * One model call a request would make: the main one, and the extra ones the server really makes
 * for it (reading pictures, summarizing a long thread in chunks, a retry on an invalid answer, …).
 * `purpose` is open-ended; `weight` is how likely the call is (a retry happens only sometimes).
 */
export interface AssistEstimateCall {
  purpose: string;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  images: number;
  weight: number;
}

/** What an estimated cost is made of, in the estimate's currency. */
export interface AssistCostParts {
  input: number;
  output: number;
  reasoning: number;
  images: number;
  /** Fees per request, over all calls. */
  requests: number;
  other: number;
}

/** An estimated cost, with the worst case and its parts where the server says (newer servers). */
export interface AssistEstimateCost extends AssistCost {
  /** Every call answering as long as it may, thinking included. */
  max: AssistCost | null;
  parts: AssistCostParts | null;
}

/**
 * About how many tokens a call would use and how much of the day's allowance is left; nothing is
 * asked of the model and nothing counts. The left values are null where there is no limit. The
 * token counts cover every call of the request; `totalTokens` includes thinking.
 */
export interface AssistEstimate {
  method: AssistEstimateMethod;
  inputTokens: number;
  outputTokens: number;
  /** Thinking of a reasoning model; 0 for others and from an older server. */
  reasoningTokens: number;
  totalTokens: number;
  /** Pictures the model would look at. */
  imageCount: number;
  /** Every model call of the request; empty from an older server. */
  calls: AssistEstimateCall[];
  /** The numbers were corrected by how far earlier estimates were off from the real calls. */
  calibrated: boolean;
  providerId: string;
  providerName: string;
  model: string | null;
  tokensLeftToday: number | null;
  requestsLeftToday: number | null;
  /** About what it costs; null where the price is unknown or hidden from the person (or an older server). */
  cost: AssistEstimateCost | null;
}

/** A built-in recognizer a label can use without any AI: it sets the label on mail of that kind. */
export type LabelDetector =
  "invoice" | "appointment" | "newsletter" | "shipping" | "account" | "personal" | "work" | "advertising";
export const LABEL_DETECTORS: readonly LabelDetector[] = [
  "invoice",
  "appointment",
  "newsletter",
  "shipping",
  "account",
  "personal",
  "work",
  "advertising",
];

/**
 * One of the eight fixed base labels every person has: its definition is the server's and can't be
 * changed, its name, colour and automatic parts can.
 */
export type LabelBase =
  | "invoice"
  | "shipping"
  | "appointment"
  | "newsletter"
  | "account"
  | "personal"
  | "work"
  | "advertising"
  /** "Not for AI": hides a mail and its thread from every AI assistant; can't be renamed or deleted. */
  | "notForAI";
/** The base labels that can be renamed, switched and deleted (and made again), in the server's order. */
export const LABEL_BASES: readonly LabelBase[] = [
  "invoice",
  "shipping",
  "appointment",
  "newsletter",
  "account",
  "personal",
  "work",
  "advertising",
];

/** The base label of "Not for AI" and the keyword it puts on mail (JMAP keywords are lower case here). */
export const NOT_FOR_AI_BASE = "notForAI" satisfies LabelBase;
export const NOT_FOR_AI_KEYWORD = "$notforai";

/** Whether a label is "Not for AI", which can't be renamed, deleted or put on by itself. */
export function isNotForAI(label: Pick<AssistLabel, "base" | "keyword">): boolean {
  return label.base === NOT_FOR_AI_BASE || label.keyword === NOT_FOR_AI_KEYWORD;
}

/** What a label's own condition looks at; `hasAttachment` takes "true" or "false". */
export type LabelRuleField = "from" | "subject" | "text" | "hasAttachment";
export const LABEL_RULE_FIELDS: readonly LabelRuleField[] = ["from", "subject", "text", "hasAttachment"];

export interface LabelRuleCondition {
  field: LabelRuleField;
  /** An address, a domain or a part of one for `from`; words for `subject` and `text`. */
  value: string;
}

/** "has attachment" takes only "true" (has one) or "false" (has none); anything else means "true". */
export function attachmentValue(value: string): "true" | "false" {
  return value.trim() === "false" ? "false" : "true";
}

/** Conditions that put a label on arriving mail by themselves, without any AI. */
export interface LabelRules {
  match: "all" | "any";
  conditions: LabelRuleCondition[];
}

/** The person's own word for a kind of mail; set on mail as the keyword `keyword`. */
export interface AssistLabel {
  id: string;
  name: string;
  /** What belongs there: what the model reads. A base label's is its fixed definition. */
  description: string;
  keyword: string;
  /** Which base label it is; null for the person's own. */
  base: LabelBase | null;
  /** Put on automatically (detectors, senders, similar mail, classifier, model); off: only by hand. */
  auto: boolean;
  /** `#rrggbb`, or null for the default. */
  color: string | null;
  /** Own conditions for arriving mail; null without. */
  rules: LabelRules | null;
  /** A built-in recognizer that sets it; null for none. */
  detector: LabelDetector | null;
  /** A sender whose mail got it by hand twice gets it by itself. */
  learnSenders: boolean;
  /** The local classifier may set it once it learned enough from mail labelled by hand. */
  classifier: boolean;
  /** Mail with it, and how much of that is unread (server-set, like a folder's counts). */
  totalEmails: number;
  unreadEmails: number;
  /** Mail labelled or unlabelled by hand the classifier learned from. */
  examples: number;
  /** The person's own description a base label replaced when it was adopted (server-set). */
  previousDescription: string | null;
}

/** What may be set on a label; the automatic parts are left as they are when not named. */
export interface AssistLabelInput {
  name: string;
  description: string;
  color: string | null;
  rules?: LabelRules | null;
  detector?: LabelDetector | null;
  learnSenders?: boolean;
  classifier?: boolean;
  auto?: boolean;
}

/** A change to a label: what changes, and `previousDescription: null` to forget an adopted base label's earlier description, so the model no longer gets it as a hint. */
export type AssistLabelPatch = Partial<AssistLabelInput> & { previousDescription?: null };

/** How a label overlaps another: the same name, the meaning of a base label, or largely the same words. */
export type LabelOverlapKind = "name" | "meaning" | "words";

/** A label a new or changed one would overlap with (`AssistLabel/checkOverlap`). */
export interface LabelOverlap {
  id: string;
  name: string;
  base: LabelBase | null;
  kind: LabelOverlapKind;
  /** The words both share (for "words"). */
  words: string[];
}

/**
 * Who put a label on a mail: the model, the label's conditions, a learned sender, a detector, the
 * classifier, or its likeness to the person's mails with the label.
 */
export type LabelSource = "ai" | "rule" | "sender" | "detector" | "classifier" | "similar";

/** A label put on a mail by itself, and why. */
export interface AssistLabelLogEntry {
  id: string;
  emailId: string;
  labelId: string;
  name: string;
  keyword: string;
  /** "ai" from servers before labels without AI. */
  source: LabelSource;
  /** One sentence: the model's own words for "ai", otherwise English made from `code` and `params`. */
  reason: string;
  /** What the reason says, for putting it in the person's language (`rule`, `sender`, `invoice`, …); null when unknown. */
  code: string | null;
  /** The details `code` names. */
  params: Record<string, unknown>;
  createdAt: string;
  /** Taken off again, with undo or by removing the keyword. */
  undone: boolean;
  /** Who chose it, where the server says (newer servers); null for the automatic ones without AI. */
  providerName: string | null;
  model: string | null;
}

/**
 * Labels set by themselves without AI (conditions, senders, detectors, classifier): the server's
 * `AssistSettings.nonAiLabels`. The AI part is `AssistSettings.autoLabels`.
 */
export interface LabelSettings {
  nonAiLabels: boolean;
}

/** The model's judgement of one label for one mail. */
export interface LabelVerdict {
  labelId: string;
  fits: boolean;
  reason: string;
  /** The mail carries it already. */
  isSet: boolean;
}

/** A label the model would make for a mail none of the person's labels fit. */
export interface NewLabelSuggestion {
  name: string;
  description: string;
  color: string | null;
  reason: string;
}

/** "Label again": what the model thinks of every label for a mail; the mail itself stays as it is. */
export interface LabelSuggestions extends AssistAnswer {
  emailId: string;
  verdicts: LabelVerdict[];
  /** At most two, only when no label fits well. */
  newLabels: NewLabelSuggestion[];
}

export interface AssistUsageDay {
  day: string;
  providerId: string;
  providerName: string;
  feature: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** Thinking of a reasoning model, counted apart from the answer; missing or 0 from an older server. */
  reasoningTokens?: number;
  /** Null (or missing, from an older server) where the price was unknown or is hidden. */
  cost?: AssistCost | null;
}

export interface AssistUsageToday {
  providerId: string;
  providerName: string;
  requests: number;
  tokens: number;
  requestsPerDay: number | null;
  tokensPerDay: number | null;
  cost?: AssistCost | null;
}

export interface AssistUsage {
  days: AssistUsageDay[];
  today: AssistUsageToday[];
}

// ---------------------------------------------------------------------------------------------
// Approvals of AI assistants (UwUMail Server's `urn:uwumail:jmap:mcp`, see its docs/jmap-mcp.md).
// An assistant connected over MCP asks; the person says yes or no here.

/** What the server says about AI assistants for the own account; null without the capability. */
export interface McpOptions {
  /** The admin allows assistants and the person switched them on. Approving needs it; declining doesn't. */
  enabled: boolean;
  /** How long an approval waits, in seconds. */
  approvalTtlSecs: number;
}

export type McpApprovalKind =
  "send" | "delete" | "emptyTrash" | "vacation" | "vacationOff" | "invite" | "respond" | "cancel" | "prmDelete";

export type McpApprovalStatus = "pending" | "approved" | "declined" | "expired" | "changed" | "failed";

/** An address in an approval; `known` says whether it is in the contacts or was written to before. */
export interface McpRecipient {
  name: string | null;
  email: string;
  known: boolean;
}

export interface McpSendDetails {
  kind: "send";
  emailId: string | null;
  from: { name: string | null; email: string };
  sendAs: "self" | "shared" | "alias" | "masked";
  to: McpRecipient[];
  cc: McpRecipient[];
  bcc: McpRecipient[];
  subject: string;
  /** The whole text, as plain text. */
  text: string;
  attachments: { name: string; type: string; size: number }[];
}

export interface McpDeleteDetails {
  kind: "delete" | "emptyTrash";
  emails: { id: string; from: string; subject: string; receivedAt: string | null }[];
  /** For `emptyTrash`: how many go, which may be more than `emails` lists. */
  count: number | null;
}

export interface McpVacationDetails {
  kind: "vacation";
  isEnabled: boolean;
  fromDate: string | null;
  toDate: string | null;
  subject: string;
  textBody: string;
}

/** Switching the vacation reply off: nothing more to show than that. */
export interface McpVacationOffDetails {
  kind: "vacationOff";
}

/** One property of an event that changes, with its JSON values before and after (either may be null). */
export interface McpEventChange {
  property: string;
  old: unknown;
  new: unknown;
}

export interface McpEventDetails {
  kind: "invite" | "respond" | "cancel";
  title: string;
  start: string | null;
  /** ISO 8601 duration, e.g. `PT1H`. */
  duration: string | null;
  attendees: McpRecipient[];
  participation: "accepted" | "declined" | "tentative" | null;
  note: string | null;
  /**
   * For a change of an event: every property that changes. Null when the server sent none (a new
   * event); `unreadable` when it sent something that isn't a list of changes, which can't be approved.
   */
  changes: McpEventChange[] | "unreadable" | null;
}

export interface McpPrmDeleteDetails {
  kind: "prmDelete";
  entries: { id: string; kind: string; contactName: string; title: string; text: string }[];
}

/** Exactly what will happen; `unknown` for a kind this webmail doesn't know yet. */
export type McpApprovalDetails =
  | McpSendDetails
  | McpDeleteDetails
  | McpVacationDetails
  | McpVacationOffDetails
  | McpEventDetails
  | McpPrmDeleteDetails
  | { kind: "unknown" };

/** An action an AI assistant asked for, waiting for the person's yes (or already decided). */
export interface McpApproval {
  id: string;
  connectionId: string;
  /** The connection's name, e.g. "Claude". */
  connectionName: string;
  /** The server's kind; a kind unknown here is kept as it came. */
  kind: string;
  status: McpApprovalStatus;
  /** One sentence in the person's language, from the server. */
  summary: string;
  details: McpApprovalDetails;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  /** Why it failed (`approval_changed`, `scope_removed`, `quota`, …). */
  outcome: string | null;
}

/** The answer to a decision: the approval's status afterwards (`changed` when the draft changed meanwhile). */
export interface McpDecision {
  status: McpApprovalStatus;
}

/** The account's link to UwUDocs (`urn:uwumail:jmap:uwudocs`); the server never gives out the token. */
export interface UwuDocsStatus {
  connected: boolean;
  /** The UwUDocs address the server files to. */
  url: string | null;
  /** Receipts the server recognises go to UwUDocs by themselves. */
  autoReceipts: boolean;
  lastError: string | null;
  /** ISO time of the last file that arrived. */
  lastSentAt: string | null;
}

/** `UwUDocs/set`: a pairing code connects, `url` overrides its address, `disconnect` removes the link. */
export interface UwuDocsPatch {
  code?: string;
  url?: string;
  autoReceipts?: boolean;
  disconnect?: boolean;
}

/** What goes to UwUDocs: a whole mail, or one attachment of it. */
export type UwuDocsTarget = { messageId: string } | { attachmentId: string };

// --- PRM 2: channels, chats, signals, suggestions (server docs/plans/prm-channels.md) ---------

/** A place the account talks to people: built in (`mail`, `calendar`, `call`, `manual`, `photos:…`) or `custom`. */
export interface PrmChannel {
  id: string;
  kind: string;
  name: string;
  /** A key of the neutral channel icons (`@uwusuite/design` CHANNEL_ICON_KEYS). */
  icon: string;
  color: string | null;
  /** `https://…/{handle}`: where "open" jumps to; http/https only. */
  linkTemplate: string | null;
  bridge: {
    hasToken: boolean;
    name: string | null;
    seenAt: string | null;
    state: "ok" | "needsLogin" | "error" | null;
    detail: string | null;
  };
  /** Off: the server keeps only that there was contact, not the text. */
  storeText: boolean;
  createdAt: string;
}

export interface PrmChannelInput {
  name: string;
  icon: string;
  color: string | null;
  linkTemplate: string | null;
  storeText: boolean;
}

/** A person's address in one channel; `contactId` null while nobody said whose it is. */
export interface PrmHandle {
  id: string;
  channelId: string;
  value: string;
  displayName: string | null;
  phone: string | null;
  contactId: string | null;
  firstSeen: string;
  lastSeen: string;
  ignored: boolean;
  /** The server's guesses, best first (§6.1). */
  suggestedContactIds: string[];
}

/** One chat message or one-to-one call, read only. */
export interface PrmMessage {
  id: string;
  channelId: string;
  conversationId: string;
  handleId: string;
  contactId: string | null;
  kind: "message" | "call";
  direction: "in" | "out";
  sentAt: string;
  text: string | null;
  attachments: { kind: string; name: string; size: number }[];
  durationSeconds: number | null;
  editedAt: string | null;
  deleted: boolean;
}

export interface PrmMessageFilter {
  contactId?: string;
  channelId?: string;
  conversationId?: string;
  before?: string;
  after?: string;
  /** Full-text search; only inside a profile, never in the mail search. */
  text?: string;
}

/** Contact on a day through a channel, with how many messages or calls it stands for. */
export interface PrmSignal {
  contactId: string;
  day: string;
  channelId: string;
  direction: "in" | "out";
  count: number;
}

export type PrmSuggestionKind =
  "payment" | "rhythm" | "fact" | "lifeEvent" | "task" | "gift" | "askAbout" | "cheatSheet" | "howWas" | "digest";

/** Something the server or the AI proposes; never applied without a tap. */
export interface PrmSuggestion {
  id: string;
  kind: PrmSuggestionKind;
  contactId: string | null;
  payload: Record<string, unknown>;
  source: "rule" | "ai";
  createdAt: string;
}

export type PrmSuggestionDecision = "accepted" | "dismissed" | "never";

/**
 * What accepting does, the server applies it (`PrmSuggestion/set` `accept`): a payment settles or
 * reduces a debt or makes a new one; `howWas` may carry the person's text.
 */
export type PrmSuggestionAccept =
  | { action: "settle" | "subtract"; debtId: string }
  | { action: "create"; contactId?: string; title?: string }
  | { text?: string };

/** One entry `Prm/capture` proposes; nothing is stored until the person ticks it. */
export interface PrmProposal {
  entry: ContactEntryInput;
  reason: string;
}

export type PrmPhotoKind = "immich" | "photoprism" | "synology";

export interface PrmPhotoSource {
  id: string;
  kind: PrmPhotoKind;
  name: string;
  baseUrl: string;
  /** Synology only: the account name. */
  username: string | null;
  /** `new`, `ok` or `error`. */
  status: string | null;
  detail: string | null;
  syncedAt: string | null;
}

export interface PrmPhotoSourceInput {
  kind: PrmPhotoKind;
  name: string;
  baseUrl: string;
  username: string | null;
  /** API key, app password or account password; write only. */
  secret: string;
}

// ---------------------------------------------------------------------------------------------
// Space (UwUMail Server's `urn:uwumail:jmap:space`, see the server's docs/jmap-space.md): quick
// notes, notes, one journal entry per day and tasks. The tasks are VTODOs in the calendar "Space".

/** What the server allows; null from `spaceSupport()` without CalDAV for the account. */
export interface SpaceSupport {
  maxTextChars: number;
  maxTitleChars: number;
  maxTags: number;
  maxTagChars: number;
  /** Photos per journal entry and bytes per photo. */
  maxPhotos: number;
  maxPhotoBytes: number;
  maxLinks: number;
  /** The link types the server takes. */
  linkTypes: SpaceLinkType[];
}

/** What a note, journal entry or task can be linked to (only by the person; the AI suggests). */
export type SpaceLinkType = "contact" | "email" | "event" | "document";

export interface SpaceLink {
  type: SpaceLinkType;
  /** A ContactCard, Email or CalendarEvent id; a document as `source/docId`. */
  id: string;
}

/** A link with what the views show of it; `title` null when its target is gone. */
export interface SpaceLinkInfo extends SpaceLink {
  title: string | null;
  /** An event's start (local "YYYY-MM-DDTHH:MM:SS" or a date), to open its day. */
  start?: string;
}

/** A Space item that links to something: what `linksFor` answers. */
export interface SpaceLinkedItem {
  type: "SpaceNote" | "Journal" | "SpaceTask";
  id: string;
  /** Its title, a note's first line, a journal entry's date; null when it is gone. */
  title: string | null;
}

/** The evening review (`SpaceReview`): what was ticked off on `date`, and how many are left today. */
export interface SpaceReview {
  date: string;
  done: string[];
  doneCount: number;
  left: number;
}

/** Where a task stands: unsorted, due today or earlier, this week, on a date, some day. */
export type SpaceBucket = "inbox" | "today" | "soon" | "planned" | "someday";

export interface SpaceNote {
  id: string;
  /** "inbox": captured and not yet sorted; "processed": the AI made something of it (server only). */
  state: "inbox" | "note" | "processed";
  text: string;
  tags: string[];
  pinned: boolean;
  links: SpaceLink[];
  /** The captured note an AI result came from. */
  sourceNoteId: string | null;
  /** What the AI made of the note; empty unless processed. */
  results: SpaceResult[];
  /** Why the last sort made nothing; null when there was none or it worked. */
  sortError: SpaceSortError | null;
  createdAt: string;
  updatedAt: string;
}

export type SpaceSortError = "nothingFound" | "overQuota" | "unavailable" | "failed";

/**
 * One thing the AI made of a note. `title` is the made object's title (a note's first line, the
 * text added to the journal) as far as it could be read; null when it is gone.
 */
export type SpaceResult =
  | { type: "SpaceTask"; id: string; title: string | null; suggestedLinks: SpaceLink[] }
  | { type: "CalendarEvent" | "SpaceNote" | "Journal"; id: string; title: string | null }
  | {
      type: "EventSuggestion";
      title: string;
      notes: string;
      /** Local "YYYY-MM-DDTHH:MM:SS" (or a date) in the account's zone. */
      start: string;
      end: string | null;
      people: string[];
      suggestedLinks: SpaceLink[];
    };

export type SpaceNoteInput = Partial<Pick<SpaceNote, "text" | "tags" | "pinned" | "links">> & {
  state?: "inbox" | "note";
};

export interface SpaceNoteFilter {
  state?: SpaceNote["state"];
  tag?: string;
  text?: string;
}

export interface JournalEntry {
  id: string;
  /** "YYYY-MM-DD"; one entry per day. */
  date: string;
  text: string;
  /** The AI never reads private entries. */
  private: boolean;
  /** 1 (bad) to 5 (great); null without. */
  mood: number | null;
  /** The writing prompt the entry answers. */
  prompt: string | null;
  /** Blob ids of its photos. */
  photos: string[];
  links: SpaceLink[];
  /** A year review's result, set by the server only; null for every other entry. */
  review: YearReview | null;
  createdAt: string;
  updatedAt: string;
}

/** A year review (`Space/review`), written by the person's AI into a journal entry of its own. */
export interface YearReview {
  years: number[];
  /** True while the AI still writes it. */
  pending: boolean;
  error: SpaceSortError | null;
  /** The server's own counts per year: done tasks, notes and journal entries that aren't private. */
  counts: { year: number; done: number; notes: number; entries: number }[];
  summary: string;
  themes: string[];
  /** Names of contacts, as they are in the data. */
  people: string[];
  highlights: string[];
  /** Only for several years. */
  comparison: string | null;
}

/** Which journal entries: days from `after` up to before `before`, and only (true) or no (false) year reviews. */
export interface JournalFilter {
  after?: string;
  before?: string;
  review?: boolean;
}

export type JournalInput = Partial<
  Pick<JournalEntry, "date" | "text" | "private" | "mood" | "prompt" | "photos" | "links">
>;

export interface SpaceTask {
  id: string;
  title: string;
  notes: string;
  /** "YYYY-MM-DD", or a local "YYYY-MM-DDTHH:MM:SS" in the account's zone; null without. */
  due: string | null;
  bucket: SpaceBucket;
  done: boolean;
  order: number | null;
  /** The task this one belongs to, as a list of its sub-tasks. */
  parentId: string | null;
  /** When it reminds: local "YYYY-MM-DDTHH:MM:SS" in the account's zone; null without. */
  alert: string | null;
  /** When it was ticked off (UTC); null while open. */
  completedAt: string | null;
  links: SpaceLink[];
  updatedAt: string;
}

export type SpaceTaskInput = Partial<
  Pick<SpaceTask, "title" | "notes" | "due" | "bucket" | "done" | "order" | "parentId" | "alert" | "links">
>;
