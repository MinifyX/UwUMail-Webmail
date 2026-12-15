import { create } from "zustand";
import { ACCENTS, type Accent } from "@uwusuite/design";
import { persist } from "zustand/middleware";
import { savePreferences, type Preferences } from "@/backend/server";
import type { BlockTrackers } from "@/features/mail/trackers";
import { isFontChoice, isSenderFonts, type FontChoice, type SenderFonts } from "@/lib/fonts";

/** Mail list rows: roomy cards with three lines, or two lines with a small picture. */
export type ListDensity = "relaxed" | "compact";
export type Tone = "playful" | "neutral";
export type ThemeSetting = "system" | "light" | "dark";
/** Animations: follow the system's reduced-motion setting, or override it. */
export type MotionSetting = "system" | "on" | "off";
/** Nyu's little scenes (sending, archiving, occasions, the AI thinking): see components/nyu/level. */
export const NYU_ANIMATIONS = ["on", "reduced", "off"] as const;
export type NyuAnimations = (typeof NYU_ANIMATIONS)[number];
/** "system" follows the browser's languages; the others are the languages the webmail speaks. */
export const LANGUAGE_SETTINGS = ["system", "de", "en", "fr", "nl", "ja", "zh"] as const;
export type LanguageSetting = (typeof LANGUAGE_SETTINGS)[number];
export type RemoteImages = "ask" | "always";
/** How HTML mail looks while the webmail is dark. */
export type MailAppearance = "auto" | "light" | "dark";
/** What swiping a mail in the phone list does. */
export type SwipeAction = "read" | "archive" | "spam" | "trash" | "flag" | "snooze" | "none";
/** Seconds a sent mail waits before it goes out, so it can still be taken back. 0 sends at once. */
export const UNDO_SEND_CHOICES = [0, 5, 10, 20, 30] as const;
export type UndoSendSeconds = (typeof UNDO_SEND_CHOICES)[number];
/** The money AI costs are shown in where the person may choose (English): euros or dollars. */
export const CURRENCY_CHOICES = ["EUR", "USD"] as const;
export type CurrencyChoice = (typeof CURRENCY_CHOICES)[number];

/**
 * Times of the week without new-mail notifications, local time: from `from` to `to` ("HH:MM") on
 * `days` (0 = Sunday). Past midnight belongs to the day it starts on; `from === to` is the whole
 * day. Follows the account as `notify.quietHours` while enabled.
 */
export interface QuietHours {
  enabled: boolean;
  from: string;
  to: string;
  days: number[];
}

/** A snoozed mail, as `snooze:<id>` keeps it on the server. */
export interface SnoozeEntry {
  /** The mailbox, by its lower-case address. */
  account: string;
  /** The Message-ID header without angle brackets. */
  messageId: string;
  /** Where it came from: the JMAP mailbox names joined by "/" (the app may have an IMAP path). */
  folder: string;
  /** When it comes back, RFC 3339 in UTC (`2026-10-21T07:00:00Z`). */
  until: string;
}

/**
 * A folder as every device knows it: its mailbox's address (lower case) and its path, levels
 * joined by "/" (see lib/arrangement).
 */
export interface FolderRef {
  account: string;
  folder: string;
}

/** A text snippet the composer inserts, see lib/templates. Follows the account as `template:<id>`. */
export interface MailTemplate {
  name: string;
  /** Put in when the mail has no subject yet; may be empty. */
  subject: string;
  html: string;
}

export interface Settings {
  listDensity: ListDensity;
  tone: Tone;
  theme: ThemeSetting;
  /** The accent colour of buttons, selection and focus; Nyu and the logo stay pink. */
  accent: Accent;
  motion: MotionSetting;
  /** Capped at "reduced" while motion is reduced (setting or operating system). Follows the account as `nyu.animations`. */
  nyuAnimations: NyuAnimations;
  language: LanguageSetting;
  conversations: boolean;
  remoteImages: RemoteImages;
  /** Whether tracking pixels stay unfetched; "server" follows the admin. See features/mail/trackers. */
  blockTrackers: BlockTrackers;
  /** Addresses and `@domains` whose remote images are always allowed, see lib/trustedSenders. */
  trustedSenders: string[];
  /** Ask before a link from a mail opens. Disguised links ask anyway. */
  linkConfirm: boolean;
  /** Registrable domains (lower-case, punycode) whose links open without asking, see lib/links. */
  linkDomains: string[];
  /** The message header shows every address in full. Kept on this device only. */
  showAddressDetails: boolean;
  mailAppearance: MailAppearance;
  /** Light images in mails shown dark are recolored too, see features/mail/darkImages. */
  darkImages: boolean;
  /** Light/dark choices remembered per sender address (lowercase). */
  senderAppearance: Record<string, "light" | "dark">;
  /** Folder ids whose subfolders are hidden in the sidebar. */
  collapsedFolders: string[];
  /** Brand logos and website icons for company senders. */
  senderPictures: boolean;
  /** Phone list: swiping right and left. */
  swipeRight: SwipeAction;
  swipeLeft: SwipeAction;
  /** "Undo send": how long a sent mail waits in this page before it goes out. */
  undoSendSeconds: UndoSendSeconds;
  /** Notifications about new mail while the webmail is closed (Web Push). This browser only. */
  pushNotifications: boolean;
  /** Notifications show sender and subject, or only that something came. */
  pushShowContent: boolean;
  /**
   * The AI assistant reads appointments out of every opened mail by itself (costs tokens per
   * mail). Follows the account as `assist.refineEvents`.
   */
  assistRefineEvents: boolean;
  /** Dates in mails are offered for the calendar, see lib/dates. Follows the account as `mail.detectEvents`. */
  detectEvents: boolean;
  /** AI costs in English: euros or dollars (other languages have their own currency). This browser only. */
  assistCurrency: CurrencyChoice;
  /** The mail list in sections, one per label. This browser only. */
  groupByLabel: boolean;
  /** The font of the webmail and of mails, see lib/fonts. This browser only. */
  font: FontChoice;
  /** Serif fonts in HTML mails become `font`, or stay as the sender wrote them. This browser only. */
  senderFonts: SenderFonts;
  /** Mailboxes (lower-case addresses) whose new mail doesn't notify. Follows the account as `notify.muted:<addr>`. */
  notifyMuted: string[];
  quietHours: QuietHours;
  /** Snoozed mail by its random id. Follows the account as `snooze:<id>`. */
  snoozes: Record<string, SnoozeEntry>;
  /**
   * Mailboxes (addresses, lower case) left out of the unified views and their counts; they stay
   * in the sidebar. Follows the account as `unified.hidden:<address>`.
   */
  unifiedHidden: string[];
  /** Folders the unified inbox shows besides the inbox. Follows the account as `unified.folders:<id>`. */
  unifiedFolders: FolderRef[];
  /** Mailbox addresses in the sidebar's order; empty keeps the usual order. Follows the account as `accounts.order`. */
  accountsOrder: string[];
  /** Folders pinned to "Favorites" atop the sidebar. Follows the account as `folders.favorite:<id>`. */
  favoriteFolders: FolderRef[];
  /** Folders the sidebar leaves out. Follows the account as `folders.hidden:<id>`. */
  hiddenFolders: FolderRef[];
  /** The sidebar shows hidden folders anyway (dimmed). This browser only. */
  showHiddenFolders: boolean;
  /**
   * Sending asks first when the text mentions an attachment and none is there. Follows the account
   * as `compose.attachmentReminder`.
   */
  attachmentReminder: boolean;
  /** Text snippets by id (16 random characters), see lib/templates. Follows the account as `template:<id>`. */
  templates: Record<string, MailTemplate>;
}

interface SettingsActions {
  update: (patch: Partial<Settings>) => void;
  /** An address or an `@domain`. */
  trustSender: (entry: string) => void;
  untrustSenders: (entries: string[]) => void;
  rememberLinkDomain: (domain: string) => void;
  forgetLinkDomains: (domains: string[]) => void;
  rememberAppearance: (email: string, appearance: "light" | "dark") => void;
  forgetAppearances: () => void;
  toggleFolder: (folderId: string) => void;
  saveTemplate: (id: string, template: MailTemplate) => void;
  deleteTemplate: (id: string) => void;
}

export const DEFAULT_SETTINGS: Settings = {
  listDensity: "relaxed",
  tone: "playful",
  theme: "system",
  accent: "pink",
  motion: "system",
  nyuAnimations: "on",
  language: "system",
  conversations: true,
  remoteImages: "ask",
  blockTrackers: "server",
  trustedSenders: [],
  linkConfirm: true,
  linkDomains: [],
  showAddressDetails: false,
  mailAppearance: "auto",
  darkImages: true,
  senderAppearance: {},
  collapsedFolders: [],
  senderPictures: true,
  swipeRight: "read",
  swipeLeft: "archive",
  undoSendSeconds: 10,
  pushNotifications: false,
  pushShowContent: true,
  assistRefineEvents: false,
  detectEvents: true,
  assistCurrency: "EUR",
  groupByLabel: false,
  font: "uwu",
  senderFonts: "replace",
  notifyMuted: [],
  quietHours: { enabled: false, from: "22:00", to: "07:00", days: [0, 1, 2, 3, 4, 5, 6] },
  snoozes: {},
  unifiedHidden: [],
  unifiedFolders: [],
  accountsOrder: [],
  favoriteFolders: [],
  hiddenFolders: [],
  showHiddenFolders: false,
  attachmentReminder: true,
  templates: {},
};

/**
 * Settings the portal keeps as the account's preferences although they are about the device:
 * how the list looks and moves. They follow the login from browser to browser, but not into
 * the app. What follows the account everywhere (theme, tone, language, trusted senders, …)
 * goes through the server's settings extension instead, see state/accountSync.
 */
const ON_SERVER = {
  motion: "motion",
  listDensity: "mailDensity",
  swipeRight: "mailSwipeRight",
  swipeLeft: "mailSwipeLeft",
} as const satisfies Partial<Record<keyof Settings, keyof Preferences>>;

type ServerKey = keyof typeof ON_SERVER;

const ALLOWED: { [K in ServerKey]: readonly string[] } = {
  motion: ["system", "on", "off"],
  listDensity: ["relaxed", "compact"],
  swipeRight: ["read", "archive", "trash", "flag", "spam", "snooze", "none"],
  swipeLeft: ["read", "archive", "trash", "flag", "spam", "snooze", "none"],
};

function toServerValue(key: ServerKey, value: unknown): string | null {
  return typeof value === "string" && ALLOWED[key].includes(value) ? value : null;
}

function fromServerValue(key: ServerKey, value: string): Partial<Settings> | null {
  if (!ALLOWED[key].includes(value)) return null;
  return { [key]: value } as Partial<Settings>;
}

/** Applies what the server sent at sign-in; does not write anything back. */
export function applyServerPreferences(preferences: Preferences): void {
  const patch: Partial<Settings> = {};
  for (const [local, remote] of Object.entries(ON_SERVER) as [ServerKey, keyof Preferences][]) {
    const value = preferences[remote];
    if (typeof value !== "string") continue;
    Object.assign(patch, fromServerValue(local, value) ?? {});
  }
  if (Object.keys(patch).length > 0) useSettings.setState(patch);
}

function sendToServer(patch: Partial<Settings>): void {
  const changes: Preferences = {};
  for (const [local, remote] of Object.entries(ON_SERVER) as [ServerKey, keyof Preferences][]) {
    if (!(local in patch)) continue;
    const value = toServerValue(local, patch[local]);
    if (value !== null) changes[remote] = value;
  }
  if (Object.keys(changes).length === 0) return;
  // A setting that can't reach the server still holds for this browser.
  void savePreferences(changes).catch(() => undefined);
}

export const useSettings = create<Settings & SettingsActions>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      update: (patch) => {
        set(patch);
        sendToServer(patch);
      },
      trustSender: (entry) =>
        set((state) => ({
          trustedSenders: [...new Set([...state.trustedSenders, entry.toLowerCase()])],
        })),
      untrustSenders: (entries) =>
        set((state) => ({ trustedSenders: state.trustedSenders.filter((entry) => !entries.includes(entry)) })),
      rememberLinkDomain: (domain) =>
        set((state) => ({ linkDomains: [...new Set([...state.linkDomains, domain.toLowerCase()])] })),
      forgetLinkDomains: (domains) =>
        set((state) => ({ linkDomains: state.linkDomains.filter((domain) => !domains.includes(domain)) })),
      rememberAppearance: (email, appearance) =>
        set((state) => ({ senderAppearance: { ...state.senderAppearance, [email.toLowerCase()]: appearance } })),
      forgetAppearances: () => set({ senderAppearance: {} }),
      toggleFolder: (folderId) =>
        set((state) => ({
          collapsedFolders: state.collapsedFolders.includes(folderId)
            ? state.collapsedFolders.filter((id) => id !== folderId)
            : [...state.collapsedFolders, folderId],
        })),
      saveTemplate: (id, template) => set((state) => ({ templates: { ...state.templates, [id]: template } })),
      deleteTemplate: (id) =>
        set((state) => {
          const rest = { ...state.templates };
          delete rest[id];
          return { templates: rest };
        }),
    }),
    // Kept per browser so the first paint is right; the server has the say once it answers.
    {
      name: "uwumail.webmail",
      version: 1,
      // A language this version doesn't speak (left by a newer one) falls back to the browser's.
      // Only the settings this version knows, each of the type it has here: a stored key can't
      // shadow an action (`update`) or bring a value the app can't read.
      merge: (persisted, current) => {
        const state = { ...current };
        const stored = persisted && typeof persisted === "object" ? (persisted as Record<string, unknown>) : {};
        const target = state as unknown as Record<string, unknown>;
        for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
          if (!Object.hasOwn(stored, key)) continue;
          const value = stored[key];
          const fits =
            fallback === null
              ? true
              : Array.isArray(fallback)
                ? Array.isArray(value)
                : typeof fallback === "object"
                  ? typeof value === "object" && value !== null && !Array.isArray(value)
                  : typeof value === typeof fallback;
          if (fits) target[key] = value;
        }
        if (!(LANGUAGE_SETTINGS as readonly unknown[]).includes(state.language)) {
          state.language = DEFAULT_SETTINGS.language;
        }
        if (!(CURRENCY_CHOICES as readonly unknown[]).includes(state.assistCurrency)) {
          state.assistCurrency = DEFAULT_SETTINGS.assistCurrency;
        }
        if (!(NYU_ANIMATIONS as readonly unknown[]).includes(state.nyuAnimations)) {
          state.nyuAnimations = DEFAULT_SETTINGS.nyuAnimations;
        }
        if (!["server", "on", "off"].includes(state.blockTrackers))
          state.blockTrackers = DEFAULT_SETTINGS.blockTrackers;
        if (!(ACCENTS as readonly unknown[]).includes(state.accent)) state.accent = DEFAULT_SETTINGS.accent;
        if (!isFontChoice(state.font)) state.font = DEFAULT_SETTINGS.font;
        if (!isSenderFonts(state.senderFonts)) state.senderFonts = DEFAULT_SETTINGS.senderFonts;
        const isText = (value: unknown) => typeof value === "string";
        state.unifiedHidden = state.unifiedHidden.filter(isText);
        state.accountsOrder = state.accountsOrder.filter(isText);
        state.notifyMuted = state.notifyMuted.filter(isText);
        for (const field of ["unifiedFolders", "favoriteFolders", "hiddenFolders"] as const) {
          state[field] = state[field].filter((ref) => isText(ref?.account) && isText(ref?.folder));
        }
        state.templates = Object.fromEntries(
          Object.entries(state.templates).filter(([, template]) => isTemplateShape(template)),
        );
        state.snoozes = Object.fromEntries(Object.entries(state.snoozes).filter(([, entry]) => isSnoozeShape(entry)));
        const quiet = state.quietHours as Partial<QuietHours>;
        if (
          typeof quiet.enabled !== "boolean" ||
          typeof quiet.from !== "string" ||
          typeof quiet.to !== "string" ||
          !Array.isArray(quiet.days)
        ) {
          state.quietHours = DEFAULT_SETTINGS.quietHours;
        } else {
          const days = quiet.days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
          state.quietHours = { ...(quiet as QuietHours), days };
        }
        return state;
      },
    },
  ),
);

function isTemplateShape(value: unknown): value is MailTemplate {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return typeof entry.name === "string" && typeof entry.subject === "string" && typeof entry.html === "string";
}

function isSnoozeShape(value: unknown): value is SnoozeEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return ["account", "messageId", "folder", "until"].every((key) => typeof entry[key] === "string");
}
