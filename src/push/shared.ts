/**
 * Web Push for the webmail: what the page and the service worker share.
 *
 * The server pushes a JMAP `StateChange` (RFC 8620, section 7.2) to the browser's push service
 * when mail arrives, and nothing else: no sender, no subject. The service worker (src/sw) then
 * asks the server itself, with the session cookie, what is new in the inbox and shows it. So this
 * module may not import anything of the app: it is bundled into the service worker on its own.
 */

/** The server's VAPID key for push subscriptions (RFC 9749), as `applicationServerKey`. */
export const WEBPUSH_VAPID = "urn:ietf:params:jmap:webpush-vapid";

/**
 * The types the webmail asks to be pushed, each one something to show, since every push has to:
 * new mail, an AI assistant waiting for an approval (`McpApprovalRequest`, see the server's
 * docs/jmap-mcp.md; servers without assistants never send it), and a Space task's reminder
 * (`SpaceReminder`, docs/jmap-space.md; only for logins with calendars) and the evening review
 * (`SpaceReview`) and the December offer of a year review (`SpaceYearReview`), both of which the
 * server sends only to subscriptions that name them.
 */
export const PUSH_TYPES = ["EmailDelivery", "McpApprovalRequest", "SpaceReminder", "SpaceReview", "SpaceYearReview"];
/** A week, which is what the server allows at most. */
export const LIFETIME_MS = 7 * 24 * 3600 * 1000;

/** Messages between the service worker and the page. */
export const MESSAGE_OPEN = "uwumail-push-open";
export const MESSAGE_VERIFIED = "uwumail-push-verified";
/** A notification of an approval was clicked: `{ type, approvalId }`. */
export const MESSAGE_OPEN_APPROVAL = "uwumail-push-approval";
/** A notification of a task's reminder was clicked: `{ type, spaceTaskId }`. */
export const MESSAGE_OPEN_TASK = "uwumail-push-task";
/** A notification of the evening review was clicked: `{ type, reviewDate }`. */
export const MESSAGE_OPEN_REVIEW = "uwumail-push-review";
/** A notification of the year review was clicked: `{ type, reviewYear }`. */
export const MESSAGE_OPEN_YEAR_REVIEW = "uwumail-push-year-review";

/** Texts of the notifications, in the language and tone of the webmail when push was set up. */
export interface PushTexts {
  /** Title when the content is hidden, and for a sender without a name. */
  newMail: string;
  /** Title for several at once; `{{count}}` is replaced. */
  newMails: string;
  noSubject: string;
  /** Body when the content is hidden. */
  hidden: string;
  /** Title of an approval an AI assistant waits for (missing in what older webmails left). */
  approval?: string;
  /** Title of a task's reminder when the push hides it (missing in what older webmails left). */
  reminder?: string;
  /** Title of the evening review (missing in what older webmails left). */
  review?: string;
  /** Title of the December offer of a year review (missing in what older webmails left). */
  yearReview?: string;
}

export const DEFAULT_TEXTS: PushTexts = {
  newMail: "New mail",
  newMails: "{{count}} new messages",
  noSubject: "(no subject)",
  hidden: "Open the webmail to read it.",
  approval: "An AI assistant is waiting for your approval",
  reminder: "Reminder",
  review: "What did you get done today?",
  yearReview: "Your year in review?",
};

/** What the page leaves for the service worker in IndexedDB. */
export interface PushConfig {
  /** The login it was set up for; another login in this browser starts over. */
  login: string;
  /** The own mail account; its new mail is looked for in the inbox. */
  accountId: string;
  /**
   * Every account of the session with mail, by id, with its name (for a shared mailbox its
   * address): the own one and those others share folders from, whose new mail comes too.
   */
  accounts?: Record<string, string>;
  apiUrl: string;
  /** This browser's `deviceClientId`, for a subscription the service worker makes anew. */
  deviceClientId: string;
  /** Show sender and subject, or only that something came. */
  showContent: boolean;
  texts: PushTexts;
  /** The subscription on the server, once created. */
  subscriptionId?: string;
  /** The browser subscription's address it was made for; another one needs a new subscription. */
  endpoint?: string;
  /** When the server drops it (UTCDate), as it last said. */
  expires?: string;
}

/** What the service worker remembers about one account between pushes. */
export interface AccountProgress {
  /** Mail received before this (UTCDate) was already seen or announced. */
  since: string;
  /** Ids announced at `since` or later, so a message is never announced twice. */
  announced: string[];
  /** The account's folders as far as they matter: its inbox, and those whose mail is no news. */
  mailboxes?: { inbox: string | null; skip: string[] };
}

/** What the service worker remembers between pushes. */
export interface PushProgress {
  /** Where an account seen for the first time starts: when push was switched on. */
  since: string;
  accounts: Record<string, AccountProgress>;
}

/** A UTCDate as JMAP writes it: no fractions of a second. */
export function utcDate(date: Date): string {
  return date.toISOString().replace(/\.\d+Z$/, "Z");
}

export const CONFIG_KEY = "config";
export const PROGRESS_KEY = "progress";
/** Where the page leaves which mail stays quiet: a `PushFilter`. */
export const FILTER_KEY = "filter";

/** The tag of the notification shown and taken away at once when everything a push brought stays quiet. */
export const QUIET_TAG = "uwumail-quiet";

/**
 * Times without notifications, local time: from `from` to `to` ("HH:MM") on `days` (0 = Sunday).
 * Past midnight belongs to the day it starts on; `from === to` is the whole day.
 */
export interface QuietTimes {
  from: string;
  to: string;
  days: number[];
}

/**
 * Which new mail the service worker keeps quiet about, as the synced settings say (the page
 * writes it whenever they change): mail of muted accounts, and everything during quiet hours.
 */
export interface PushFilter {
  /** JMAP account ids whose new mail is never announced. */
  mutedAccounts: string[];
  /** Null while quiet hours are off. */
  quietHours: QuietTimes | null;
}

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

function minuteOf(clock: string): number | null {
  const match = CLOCK.exec(clock);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * Whether `now` (local time) falls into the quiet hours. `from === to` is the whole of each listed
 * day; `from < to` the time in between on a listed day; `from > to` spans midnight, so it counts
 * from `from` on a listed day and until `to` on the day after a listed one.
 */
export function inQuietHours(quiet: QuietTimes | null | undefined, now: Date): boolean {
  if (!quiet || !Array.isArray(quiet.days)) return false;
  const from = minuteOf(quiet.from);
  const to = minuteOf(quiet.to);
  if (from === null || to === null) return false;
  const today = now.getDay();
  const yesterday = (today + 6) % 7;
  const minute = now.getHours() * 60 + now.getMinutes();
  const listed = (day: number) => quiet.days.includes(day);
  if (from === to) return listed(today);
  if (from < to) return listed(today) && minute >= from && minute < to;
  return (listed(today) && minute >= from) || (listed(yesterday) && minute < to);
}

/** A filter read back from storage, or null for anything that isn't one. */
export function readFilter(value: unknown): PushFilter | null {
  if (typeof value !== "object" || value === null) return null;
  const { mutedAccounts, quietHours } = value as Partial<PushFilter>;
  const quiet =
    typeof quietHours === "object" &&
    quietHours !== null &&
    typeof quietHours.from === "string" &&
    typeof quietHours.to === "string" &&
    Array.isArray(quietHours.days)
      ? { from: quietHours.from, to: quietHours.to, days: quietHours.days.filter((day) => Number.isInteger(day)) }
      : null;
  return {
    mutedAccounts: Array.isArray(mutedAccounts) ? mutedAccounts.filter((id) => typeof id === "string") : [],
    quietHours: quiet,
  };
}

/** A tiny key-value store; IndexedDB in the browser, a Map in tests. */
export interface KeyValue {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

const DB_NAME = "uwumail-push";
const STORE = "kv";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB is not available"));
  });
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const request = work(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
          db.close();
          resolve(request.result as T);
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error ?? new Error("IndexedDB failed"));
        };
      }),
  );
}

/** The key-value store both sides use: IndexedDB, which a service worker can reach (localStorage it can't). */
export const idbKeyValue: KeyValue = {
  get: <T>(key: string) => run<T | undefined>("readonly", (store) => store.get(key)),
  set: (key, value) => run<void>("readwrite", (store) => store.put(value, key)),
  delete: (key) => run<void>("readwrite", (store) => store.delete(key)),
};

export type PushPayload =
  | { kind: "verification"; subscriptionId: string; code: string }
  | { kind: "state"; changed: Record<string, Record<string, string>> }
  | { kind: "approval"; accountId: string | null; approvalId: string; summary: string }
  | { kind: "reminder"; spaceTaskId: string; alertId: string; title: string }
  | { kind: "review"; date: string; done: string[] }
  | { kind: "yearReview"; year: number }
  | { kind: "unknown" };

/** A JMAP Id (RFC 8620, 1.2), as an approval's has to be before it goes into an address. */
export const JMAP_ID = /^[A-Za-z0-9_-]{1,255}$/;

/** Reads what the server pushed: a PushVerification or a StateChange. */
export function parsePayload(data: unknown): PushPayload {
  if (typeof data !== "object" || data === null) return { kind: "unknown" };
  const object = data as Record<string, unknown>;
  if (
    object["@type"] === "PushVerification" &&
    typeof object.pushSubscriptionId === "string" &&
    typeof object.verificationCode === "string"
  ) {
    return { kind: "verification", subscriptionId: object.pushSubscriptionId, code: object.verificationCode };
  }
  if (
    object["@type"] === "McpApprovalRequest" &&
    typeof object.approvalId === "string" &&
    JMAP_ID.test(object.approvalId)
  ) {
    return {
      kind: "approval",
      accountId: typeof object.accountId === "string" ? object.accountId : null,
      approvalId: object.approvalId,
      summary: typeof object.summary === "string" ? object.summary : "",
    };
  }
  if (
    object["@type"] === "SpaceReminder" &&
    typeof object.spaceTaskId === "string" &&
    JMAP_ID.test(object.spaceTaskId)
  ) {
    return {
      kind: "reminder",
      spaceTaskId: object.spaceTaskId,
      alertId: typeof object.alertId === "string" ? object.alertId : "",
      // Left out when the push isn't encrypted.
      title: typeof object.title === "string" ? object.title : "",
    };
  }
  if (object["@type"] === "SpaceReview" && typeof object.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(object.date)) {
    // `done` is left out when the push isn't encrypted.
    const done = Array.isArray(object.done)
      ? object.done.filter((item): item is string => typeof item === "string")
      : [];
    return { kind: "review", date: object.date, done };
  }
  if (object["@type"] === "SpaceYearReview" && isYear(object.year)) return { kind: "yearReview", year: object.year };
  if (object["@type"] === "StateChange" && typeof object.changed === "object" && object.changed !== null) {
    return { kind: "state", changed: object.changed as Record<string, Record<string, string>> };
  }
  return { kind: "unknown" };
}

/** The accounts a StateChange says new mail was delivered to: the own one, or one shared with it. */
export function deliveredTo(payload: PushPayload): string[] {
  if (payload.kind !== "state") return [];
  return Object.entries(payload.changed)
    .filter(([, types]) => !!types && typeof types === "object" && "EmailDelivery" in types)
    .map(([accountId]) => accountId);
}

/** Which message a notification is about, and where it is: in the own inbox, or a shared folder. */
export interface MessageTarget {
  emailId: string;
  threadId: string;
  /** Left out for the own account, whose mail opens in the inbox. */
  accountId?: string;
  /** The shared folder the message is in. */
  mailboxId?: string;
}

/** Where a click on a notification leads when the webmail is not open: the message. */
export function openUrl(base: string, target: MessageTarget): string {
  const params = new URLSearchParams({ open: target.emailId, thread: target.threadId });
  if (target.accountId) params.set("account", target.accountId);
  if (target.mailboxId) params.set("mailbox", target.mailboxId);
  return `${base}?${params.toString()}`;
}

/** Reads a MessageTarget back from a notification's data or a message, or null. */
export function messageTarget(data: unknown): MessageTarget | null {
  if (typeof data !== "object" || data === null) return null;
  const { emailId, threadId, accountId, mailboxId } = data as Record<string, unknown>;
  if (typeof emailId !== "string" || typeof threadId !== "string") return null;
  return {
    emailId,
    threadId,
    ...(typeof accountId === "string" ? { accountId } : {}),
    ...(typeof mailboxId === "string" ? { mailboxId } : {}),
  };
}

/** A message the service worker announces. */
export interface NewMail {
  id: string;
  threadId: string;
  subject?: string | null;
  from?: { name?: string | null; email?: string | null }[] | null;
  mailboxIds?: Record<string, boolean> | null;
  receivedAt: string;
  /** For mail of a shared account: its id, its name, and the folder to open. */
  shared?: { accountId: string; name: string; mailboxId?: string };
}

export interface NotificationSpec {
  title: string;
  options: NotificationOptions & { data: Partial<MessageTarget> & { approvalId?: string; spaceTaskId?: string } };
}

/** The longest text of an approval a notification shows. */
const MAX_SUMMARY = 300;

/**
 * An AI assistant waits for a yes: the server's sentence about it ("Claude wants to send a mail
 * to …"), cleaned like a sender's name, and a click opens the approval. It stays until it is
 * clicked or closed, since nothing happens without an answer.
 */
export function approvalNotification(
  payload: Extract<PushPayload, { kind: "approval" }>,
  config: Pick<PushConfig, "showContent" | "texts">,
): NotificationSpec {
  return {
    title: config.texts.approval ?? DEFAULT_TEXTS.approval!,
    options: {
      tag: `uwumail-approval-${payload.approvalId}`,
      // With content hidden the lock screen only says that an approval waits.
      ...(config.showContent ? { body: notificationText(payload.summary, MAX_SUMMARY) } : {}),
      requireInteraction: true,
      data: { approvalId: payload.approvalId },
    },
  };
}

/** The approval a notification was for, or null. */
export function approvalTarget(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const { approvalId } = data as Record<string, unknown>;
  return typeof approvalId === "string" && JMAP_ID.test(approvalId) ? approvalId : null;
}

/** Where a click on an approval's notification leads when the webmail is not open. */
export function approvalUrl(base: string, approvalId: string): string {
  return `${base}?${new URLSearchParams({ approval: approvalId }).toString()}`;
}

/**
 * A Space task's reminder: its title (the generic "Reminder" when the push left it out), and a
 * click opens the task. One per task and alarm, so a reminder sent twice shows once.
 */
export function reminderNotification(
  payload: Extract<PushPayload, { kind: "reminder" }>,
  config: Pick<PushConfig, "showContent" | "texts">,
): NotificationSpec {
  const generic = config.texts.reminder ?? DEFAULT_TEXTS.reminder!;
  const title = config.showContent ? notificationText(payload.title, MAX_SUMMARY) : "";
  return {
    title: title || generic,
    options: {
      tag: `uwumail-reminder-${payload.spaceTaskId}-${payload.alertId}`,
      ...(title ? { body: generic } : {}),
      requireInteraction: true,
      data: { spaceTaskId: payload.spaceTaskId },
    },
  };
}

/** The task a notification was for, or null. */
export function reminderTarget(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const { spaceTaskId } = data as Record<string, unknown>;
  return typeof spaceTaskId === "string" && JMAP_ID.test(spaceTaskId) ? spaceTaskId : null;
}

/** Where a click on a reminder leads when the webmail is not open: `?task=st4`. */
export function reminderUrl(base: string, spaceTaskId: string): string {
  return `${base}?${new URLSearchParams({ task: spaceTaskId }).toString()}`;
}

/** The evening review: "What did you get done today?" with what was ticked off; a click opens the review. */
export function reviewNotification(
  payload: Extract<PushPayload, { kind: "review" }>,
  config: Pick<PushConfig, "showContent" | "texts">,
): NotificationSpec {
  const body = config.showContent ? notificationText(payload.done.join(", "), MAX_SUMMARY) : "";
  return {
    title: config.texts.review ?? DEFAULT_TEXTS.review!,
    options: { tag: `uwumail-review-${payload.date}`, ...(body ? { body } : {}), data: { reviewDate: payload.date } },
  };
}

/** The day a review notification was for, or null. */
export function reviewTarget(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const { reviewDate } = data as Record<string, unknown>;
  return typeof reviewDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(reviewDate) ? reviewDate : null;
}

/** Where a click on the review leads when the webmail is not open: `?review=2026-12-21`. */
export function reviewUrl(base: string, date: string): string {
  return `${base}?${new URLSearchParams({ review: date }).toString()}`;
}

/** A year as a push or link may name it. */
export const isYear = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1970 && value <= 9999;

/** The December offer: "Your year in review?"; a click opens the review with that year picked. */
export function yearReviewNotification(
  payload: Extract<PushPayload, { kind: "yearReview" }>,
  config: Pick<PushConfig, "texts">,
): NotificationSpec {
  return {
    title: config.texts.yearReview ?? DEFAULT_TEXTS.yearReview!,
    options: { tag: `uwumail-year-review-${payload.year}`, data: { reviewYear: payload.year } },
  };
}

/** The year a year review notification was for, or null. */
export function yearReviewTarget(data: unknown): number | null {
  if (typeof data !== "object" || data === null) return null;
  const { reviewYear } = data as Record<string, unknown>;
  return isYear(reviewYear) ? reviewYear : null;
}

/** Where a click on the year review leads when the webmail is not open: `?yearReview=2026`. */
export function yearReviewUrl(base: string, year: number): string {
  return `${base}?${new URLSearchParams({ yearReview: String(year) }).toString()}`;
}

/** How many single notifications at most; more new mail than that becomes one summary. */
export const MAX_SINGLE = 3;

/** The notifications for new messages, newest first. Content only when the person allows it. */
export function notificationsFor(
  mails: NewMail[],
  config: Pick<PushConfig, "showContent" | "texts">,
): NotificationSpec[] {
  const { texts } = config;
  if (mails.length > MAX_SINGLE) {
    const newest = mails[0]!;
    return [
      {
        title: texts.newMails.replace("{{count}}", String(mails.length)),
        options: {
          tag: "uwumail-summary",
          body: config.showContent ? mails.map((mail) => sender(mail, texts)).join(", ") : texts.hidden,
          data: target(newest),
        },
      },
    ];
  }
  return mails.map((mail) => ({
    title: inAccount(mail, config.showContent ? sender(mail, texts) : texts.newMail),
    options: {
      tag: `uwumail-mail-${mail.shared?.accountId ?? ""}${mail.id}`,
      body: config.showContent ? mail.subject?.trim() || texts.noSubject : texts.hidden,
      data: target(mail),
    },
  }));
}

/**
 * For a push that said new mail came but where nothing new could be found (read elsewhere in the
 * meantime, the server away): a browser has to show something for every push, and says something
 * vaguer and stranger itself otherwise.
 */
export function genericNotification(config: Pick<PushConfig, "texts">): NotificationSpec {
  return { title: config.texts.newMail, options: { tag: "uwumail-new", body: config.texts.hidden, data: {} } };
}

/**
 * For a push whose mail all stays quiet (muted mailboxes, quiet hours): browsers want a
 * notification for every push, so this one is shown without a sound and taken away at once.
 */
export function quietNotification(config: Pick<PushConfig, "texts">): NotificationSpec {
  return { title: config.texts.newMail, options: { tag: QUIET_TAG, silent: true, data: {} } };
}

function target(mail: NewMail): MessageTarget {
  return {
    emailId: mail.id,
    threadId: mail.threadId,
    ...(mail.shared ? { accountId: mail.shared.accountId } : {}),
    ...(mail.shared?.mailboxId ? { mailboxId: mail.shared.mailboxId } : {}),
  };
}

/** Mail of a shared mailbox says which one: "support@example.org · Nyu". */
function inAccount(mail: NewMail, title: string): string {
  return mail.shared ? `${mail.shared.name} · ${title}` : title;
}

/** The longest sender name a notification shows. */
const MAX_SENDER = 80;

/**
 * A sender's name as a notification shows it: without direction marks, invisible spaces and control
 * characters (which could turn the name around or push text out of view, like W-21 in the reader),
 * and cut to a sane length.
 */
export function notificationName(name: string): string {
  return notificationText(name, MAX_SENDER);
}

/** Text for a notification, cleaned like `notificationName`, at most `max` characters. */
export function notificationText(text: string, max: number): string {
  const plain = text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    // Direction marks, isolates and invisible spaces; the joiner stays, emoji need it.
    .replace(/[\u061c\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...plain];
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : plain;
}

function sender(mail: NewMail, texts: PushTexts): string {
  const first = mail.from?.[0];
  return notificationName(first?.name ?? "") || notificationName(first?.email ?? "") || texts.newMail;
}
