import { Button, Icon, IconButton, ICONS, Menu, Tooltip, type MenuEntry } from "@uwusuite/design";
import type { LucideIcon } from "lucide-react";
import { InSpace } from "../space/Links";
import clsx from "clsx";
import { createContext, Fragment, useContext, useEffect, useId, useMemo, useState } from "react";
import type { Account, Message } from "@/backend/types";
import { Avatar } from "@/components/ui/Avatar";
import { translate, useT } from "@/i18n";
import { addressRows, fullAddress, type AddressRole } from "@/lib/addresses";
import { displayName, formatFullDate, formatListDate, formatLongDate } from "@/lib/format";
import type { ImageProxy } from "@/lib/remoteImages";
import { useQueryClient } from "@tanstack/react-query";
import { useCompanyDomain, useFolders, useTrackerPolicy } from "@/lib/queries";
import { useUi } from "@/state/ui";
import { useResolvedTheme } from "@/lib/theme";
import { domainEntry, isDomainEntry, matchingEntries } from "@/lib/trustedSenders";
import { useSettings } from "@/state/settings";
import { toast } from "@/state/toasts";
import { AttachmentTiles } from "../attachments/AttachmentTiles";
import { fileInUwuDocs, useUwuDocs } from "../uwudocs/useUwuDocs";
import { MailInvitationCard } from "../calendar/Invitation";
import { contactWithEmail, draftFromSender } from "../contacts/format";
import { startNewContact, useContactsUi } from "../contacts/state";
import { useContacts, useContactsAvailable } from "../contacts/useContactsData";
import { openDraftMessage } from "../compose/openDraft";
import { useInlineImages } from "./useInlineImages";
import { blocksTrackers, stripTrackers } from "./trackers";
import { MessageLabels } from "../assist/LabelChips";
import { MessageAssistCards, useMessageAssistItems } from "../assist/ReaderAssist";
import { mailRights } from "./rights";
import { nativeAndroid } from "@/backend/mobile";
import { backend } from "@/backend/backend";
import { blockSender } from "./selection";
import { UnsubscribeButton } from "./Unsubscribe";
import {
  buildPrintDocument,
  MAIL_FRAME_SANDBOX,
  MessageBody,
  readableBody,
  resolveAppearance,
  type Appearance,
} from "./MessageBody";
import { teamsMeetingLink } from "@/lib/outlook";
import { requestOpenLink } from "@/state/links";
import type { Anchor } from "../calendar/state";
import { openInCalendar } from "../dates/addToCalendar";
import { DatePopover, EventsBar } from "../dates/EventsBar";
import { useMailEvents } from "../dates/useMailEvents";
import { ShipmentChip } from "../shipments/ShipmentChip";
import { recognizeParcel, useCanRecognizeParcel } from "../shipments/RecognizeParcel";
import { ReceiptMailCard } from "../receipts/ReceiptMailCard";
import { useNewsAvailable } from "../news/useNews";
import { useNewsUi } from "../news/state";
import type { DetectedEvent } from "@/lib/dates";

interface AppearanceToggleProps {
  message: Message;
  appearance: Appearance;
  autoDark: boolean | undefined;
}

/** "☀ Hell" / "☾ Dunkel" in the message header. Only rendered in the dark app theme. */
/** Whether the mail shows dark now; undefined while the automatic decision is still out. */
function shownDark(appearance: Appearance, autoDark: boolean | undefined): boolean | undefined {
  if (appearance.kind === "auto") return autoDark;
  return appearance.kind === "dark" || appearance.kind === "darken";
}

/** Remembers the other look for this sender and says so. */
function switchAppearance(message: Message, isDark: boolean) {
  useSettings.getState().rememberAppearance(message.from.email, isDark ? "light" : "dark");
  toast(translate("reader.appearanceRemembered", { email: message.from.email }), "info");
}

function AppearanceToggle({ message, appearance, autoDark }: AppearanceToggleProps) {
  const { t } = useT();
  const isDark = shownDark(appearance, autoDark);
  // Wait for the automatic decision so the label doesn't flip.
  if (isDark === undefined) return null;

  const why =
    appearance.kind === "auto"
      ? autoDark
        ? t("reader.appearanceAutoDark")
        : t("reader.appearanceAutoLight")
      : appearance.kind === "dark" && appearance.why === "native"
        ? t("reader.appearanceNative")
        : undefined;
  const action = isDark ? t("reader.appearanceShowLight") : t("reader.appearanceShowDark");
  const Glyph = isDark ? ICONS.lightTheme : ICONS.darkTheme;

  return (
    <button
      type="button"
      title={why ? `${why} ${action}` : action}
      aria-label={action}
      onClick={() => switchAppearance(message, isDark)}
      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-line px-2.5 text-caption font-semibold text-muted transition-colors hover:border-accent hover:bg-accent-tint hover:text-accent-ink"
    >
      <Icon icon={Glyph} size="xs" />
      {isDark ? t("reader.appearanceLight") : t("reader.appearanceDark")}
    </button>
  );
}

/** "Load images" for this mail, or always for the address or its whole company. */
function RemoteImagesBanner({ email, onLoad, trackers }: { email: string; onLoad: () => void; trackers: number }) {
  const { t } = useT();
  const trustSender = useSettings((s) => s.trustSender);
  const domain = useCompanyDomain(email);
  const trust = (entry: string) => {
    trustSender(entry);
    toast(
      isDomainEntry(entry)
        ? t("reader.remoteTrustedDomain", { domain: entry.slice(1) })
        : t("reader.remoteTrustedAddress", { email: entry }),
      "success",
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-accent-tint/70 px-4 py-2.5 text-meta text-accent-ink">
      <Icon icon={ICONS.imagesBlocked} className="shrink-0" />
      <span className="min-w-[min(100%,14rem)] flex-1">
        {t("reader.remoteBlocked")}
        {trackers > 0 && <span className="text-muted"> · {t("reader.trackersBlocked", { count: trackers })}</span>}
      </span>
      <span className="ml-auto flex items-center gap-2">
        <Button size="sm" variant="secondary" onClick={onLoad}>
          {t("reader.remoteLoad")}
        </Button>
        {domain ? (
          <Menu
            align="end"
            items={[
              { label: t("reader.remoteTrustAddress", { email }), onSelect: () => trust(email) },
              { label: t("reader.remoteTrustDomain", { domain }), onSelect: () => trust(domainEntry(domain)) },
            ]}
            trigger={({ open, toggle, ...menu }) => (
              <Button size="sm" variant="ghost" onClick={toggle} {...menu}>
                {t("reader.remoteTrust")}
                <Icon icon={ICONS.expand} className={clsx("size-3.5 transition-transform", open && "rotate-180")} />
              </Button>
            )}
          />
        ) : (
          <Button size="sm" variant="ghost" onClick={() => trust(email)}>
            {t("reader.remoteTrustOnly", { email })}
          </Button>
        )}
      </span>
    </div>
  );
}

/** Quiet note in a mail whose images load because the sender is on the list. */
function TrustedImagesNote({
  entries,
  onUntrust,
  trackers,
}: {
  entries: string[];
  onUntrust: () => void;
  trackers: number;
}) {
  const { t } = useT();
  const untrustSenders = useSettings((s) => s.untrustSenders);
  // A whole company says more than one of its addresses.
  const entry = entries.find(isDomainEntry) ?? entries[0]!;
  const who = isDomainEntry(entry) ? { domain: entry.slice(1) } : { email: entry };
  const key = isDomainEntry(entry) ? "Domain" : "Address";

  return (
    <p className="-mt-1 flex flex-wrap items-center gap-x-1.5 px-1 text-caption text-muted">
      <Icon icon={ICONS.image} size="xs" className="shrink-0" />
      <span className="min-w-0 break-words">{t(`reader.remoteLoading${key}`, who)}</span>
      <span aria-hidden>·</span>
      <button
        type="button"
        onClick={() => {
          untrustSenders(entries);
          onUntrust();
          toast(t(`reader.remoteUntrusted${key}`, who), "info");
        }}
        className="rounded font-semibold text-accent-ink hover:underline focus-visible:shadow-focus focus-visible:outline-none"
      >
        {t("reader.remoteUntrust")}
      </button>
      {trackers > 0 && <span> · {t("reader.trackersBlocked", { count: trackers })}</span>}
    </p>
  );
}

/** A Teams meeting link in the mail: one button to join, asked about like every link from a mail. */
function TeamsMeetingBar({ message }: { message: Message }) {
  const { t } = useT();
  const link = useMemo(() => teamsMeetingLink(readableBody(message)), [message]);
  if (!link) return null;
  return (
    <section
      aria-label={t("reader.teamsMeeting")}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-hairline bg-canvas px-4 py-2.5 text-meta"
    >
      <Icon icon={ICONS.videoCall} className="shrink-0 text-accent" />
      <p className="min-w-0 flex-1 font-semibold">{t("reader.teamsMeeting")}</p>
      <Button size="sm" icon={ICONS.videoCall} onClick={() => requestOpenLink(link, link)}>
        {t("reader.teamsJoin")}
      </Button>
    </section>
  );
}

interface MessageViewProps {
  message: Message;
  accounts: Account[];
  collapsed: boolean;
  onExpand: () => void;
}

const loadMailImage = (url: string) => backend().fetchMailImage(url);

export function MessageView({ message, accounts, collapsed, onExpand }: MessageViewProps) {
  const { t, i18n } = useT();
  const theme = useResolvedTheme();
  const remoteSetting = useSettings((s) => s.remoteImages);
  const trustedSenders = useSettings((s) => s.trustedSenders);
  // The same function for the whole life of the view, so the body isn't rebuilt on every render.
  const imageProxy = useMemo(() => backend().imageProxy(), []);
  const imageSizes = useMemo(() => backend().imageSizes(), []);
  const mailAppearance = useSettings((s) => s.mailAppearance);
  const senderChoice = useSettings((s) => s.senderAppearance[message.from.email.toLowerCase()]);
  const darkImages = useSettings((s) => s.darkImages);
  const [loadRemote, setLoadRemote] = useState(false);
  const blockChoice = useSettings((s) => s.blockTrackers);
  const trackerPolicy = useTrackerPolicy(message.accountId).data ?? null;
  const block = blocksTrackers(trackerPolicy, blockChoice);
  // Before the body, the proxy and the size probe see the mail, so nobody ever asks for a tracker.
  const shown = useMemo(() => {
    if (!block || message.bodyHtml === null) return { message, count: 0 };
    const { html, count } = stripTrackers(message.bodyHtml, trackerPolicy?.extra ?? []);
    return { message: count ? { ...message, bodyHtml: html } : message, count };
  }, [message, block, trackerPolicy]);
  const inlineImages = useInlineImages(message);
  const [autoDecision, setAutoDecision] = useState<{ key: string; dark: boolean } | null>(null);

  const myAddresses = new Set(accounts.map((a) => a.email.toLowerCase()));
  const showDetails = useSettings((s) => s.showAddressDetails);
  const toggleDetails = () => useSettings.getState().update({ showAddressDetails: !showDetails });
  const detailsId = useId();
  const { data: folders = [] } = useFolders();
  // Mail the server filed in Junk was found suspicious; do not auto-load its remote content on the
  // strength of the From address alone, which an attacker controls (security-audit W-4). An explicit
  // "load images" click still works.
  const folder = folders.find((entry) => entry.id === message.folderId);
  const inJunk = folder?.role === "junk";
  const labelRights = mailRights([message.folderId], folders);
  const trustedBy = matchingEntries(message.from.email, trustedSenders);
  const allowRemote = loadRemote || (!inJunk && (remoteSetting === "always" || trustedBy.length > 0));
  const remoteBanner = message.hasRemoteContent && !allowRemote;
  const trustedNote = message.hasRemoteContent && remoteSetting !== "always" && trustedBy.length > 0 && !inJunk;

  // A remembered choice for this sender wins; plain text otherwise follows the app.
  const preference = senderChoice ?? (message.bodyHtml !== null ? mailAppearance : "auto");
  // Looks through the whole body, so once per mail and look rather than on every render.
  const appearance = useMemo(
    () => resolveAppearance(message, theme === "dark", preference),
    [message, theme, preference],
  );
  const decisionKey = `${message.id}|${allowRemote}`;
  const autoDark = autoDecision?.key === decisionKey ? autoDecision.dark : undefined;

  const found = useMailEvents(message, { open: !collapsed, allowRemote, inJunk, own: folder?.shared !== true });
  const [dateShown, setDateShown] = useState<{ index: number; anchor: Anchor } | null>(null);
  // The underlined hit, with whatever the picture or the assistant added to it.
  const shownHit = dateShown ? found.textEvents[dateShown.index] : undefined;
  const shownEvent = shownHit
    ? (found.events.find((event) => event.source === "text" && event.from === shownHit.from) ?? shownHit)
    : undefined;
  const addToCalendar = (event: DetectedEvent) => {
    setDateShown(null);
    openInCalendar(
      event,
      { subject: message.subject, from: message.from, threadId: useUi.getState().selectedThreadId ?? message.threadId },
      t,
    );
  };

  const readerMenu = useContext(ReaderMenuContext);
  const phone = readerMenu?.ownMenus === false;
  // On the phone an HTML mail gets the whole width, like in Apple Mail; its header keeps the page's margin.
  const edge = phone && shown.message.bodyHtml !== null;
  const date = (
    <time dateTime={message.date} className="text-meta text-muted">
      {formatFullDate(message.date, i18n.language)}
    </time>
  );
  const onPrint = () => printMessage(shown.message, allowRemote, inlineImages.urls, imageProxy);

  // A folded mail still puts its actions in, so "Als Paket erkennen" reaches it from the reader's "…".
  const published = readerMenu && !message.flags.draft && (
    <PublishMessageMenu
      registry={readerMenu.menus}
      message={message}
      accounts={accounts}
      onPrint={onPrint}
      dark={undefined}
    />
  );

  if (collapsed) {
    return (
      <>
        {published}
        <button
          type="button"
          // A draft is continued in the composer rather than read.
          onClick={message.flags.draft ? () => void openDraftMessage(message.id) : onExpand}
          className="flex w-full items-center gap-3 rounded-2xl border border-hairline bg-surface px-4 py-3 text-left hover:bg-elevated"
        >
          <Avatar
            address={message.from}
            pictureAddress={message.pictureAddress}
            messageId={message.id}
            system={message.systemNotice}
            size="sm"
          />
          <span
            className={clsx("w-36 shrink-0 truncate text-body", message.flags.seen ? "font-semibold" : "font-bold")}
          >
            {message.flags.draft ? (
              <span className="text-danger-ink">{t("reader.draft")}</span>
            ) : (
              displayName(message.from)
            )}
          </span>
          <span className="min-w-0 flex-1 truncate text-meta text-muted">{message.snippet}</span>
          {message.flags.draft && message.aiDraft && <AiDraftNote draft={message.aiDraft} />}
          {message.flags.draft && <Icon icon={ICONS.drafts} className="shrink-0 text-muted" />}
          <span className="shrink-0 text-caption text-muted">
            {formatListDate(message.date, i18n.language, t("common.yesterday"))}
          </span>
        </button>
      </>
    );
  }

  return (
    <article
      className={clsx(
        "flex animate-fade flex-col gap-4 overflow-x-clip rounded-2xl border border-hairline bg-surface p-5",
        edge && "-mx-2.5 rounded-none border-x-0 px-4",
      )}
    >
      <header className="flex items-start gap-3">
        <Avatar
          address={message.from}
          pictureAddress={message.pictureAddress}
          messageId={message.id}
          system={message.systemNotice}
        />
        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-3 gap-y-1">
          <div className="min-w-[min(100%,12rem)] flex-1">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <Tooltip
                content={fullAddress(message.from)}
                onActivate={toggleDetails}
                className="min-w-0 text-reading font-bold break-words"
              >
                {displayName(message.from)}
              </Tooltip>
              <span className="selectable min-w-0 truncate text-meta text-muted">{message.from.email}</span>
            </p>
            <p className="flex min-w-0 items-center gap-0.5 text-meta text-muted">
              <span className="min-w-0 truncate">
                <RecipientNames recipients={message.to} mine={myAddresses} onActivate={toggleDetails} />
              </span>
              <button
                type="button"
                aria-expanded={showDetails}
                aria-controls={detailsId}
                aria-label={showDetails ? t("reader.hideAddresses") : t("reader.showAddresses")}
                title={showDetails ? t("reader.hideAddresses") : t("reader.showAddresses")}
                onClick={toggleDetails}
                className="relative grid size-6 shrink-0 place-items-center rounded-full text-muted hover:bg-accent-tint hover:text-accent-ink focus-visible:shadow-focus focus-visible:outline-none phone:after:absolute phone:after:-inset-2.5"
              >
                <Icon
                  icon={ICONS.expand}
                  className={clsx("size-3.5 transition-transform", showDetails && "rotate-180")}
                />
              </button>
            </p>
            {/* On the phone under the sender, where the chips beside it can't push it out. */}
            {phone && date}
          </div>
          <div className={clsx("ml-auto flex items-center gap-3", phone ? "min-w-0 flex-wrap" : "shrink-0")}>
            {message.flags.draft && (
              <>
                <span className="rounded-full bg-danger-tint px-2 py-0.5 text-caption font-bold text-danger-ink">
                  {t("reader.draft")}
                </span>
                {message.aiDraft && <AiDraftNote draft={message.aiDraft} />}
                <Button size="sm" icon={ICONS.compose} onClick={() => void openDraftMessage(message.id)}>
                  {t("reader.continueDraft")}
                </Button>
              </>
            )}
            {!message.flags.draft && !myAddresses.has(message.from.email.toLowerCase()) && (
              <UnsubscribeButton message={message} />
            )}
            {theme === "dark" && <AppearanceToggle message={message} appearance={appearance} autoDark={autoDark} />}
            {readerMenu && !message.flags.draft && (
              <PublishMessageMenu
                registry={readerMenu.menus}
                message={message}
                accounts={accounts}
                onPrint={onPrint}
                dark={theme === "dark" ? shownDark(appearance, autoDark) : undefined}
              />
            )}
            {!message.flags.draft && readerMenu?.ownMenus !== false && (
              <MessageMenu message={message} accounts={accounts} onPrint={onPrint} />
            )}
            {!phone && date}
          </div>
        </div>
      </header>

      {showDetails && <AddressDetails id={detailsId} message={message} />}

      {!message.flags.draft && <MessageLabels message={message} canEdit={labelRights.flag} />}
      <MessageAssistCards message={message} inJunk={inJunk} />

      {remoteBanner && (
        <RemoteImagesBanner email={message.from.email} onLoad={() => setLoadRemote(true)} trackers={shown.count} />
      )}
      {trustedNote && (
        <TrustedImagesNote entries={trustedBy} onUntrust={() => setLoadRemote(false)} trackers={shown.count} />
      )}
      {!remoteBanner && !trustedNote && shown.count > 0 && (
        <p className="-mt-1 px-1 text-caption text-muted">{t("reader.trackersBlocked", { count: shown.count })}</p>
      )}

      <ShipmentChip emailId={message.id} />
      <ReceiptMailCard emailId={message.id} />
      <EventsBar messageId={message.id} found={found} onAdd={addToCalendar} />
      {/* Space links only the own account's mail. */}
      {!message.flags.draft && folder?.shared !== true && <InSpace link={{ type: "email", id: message.id }} />}
      {!message.flags.draft && <TeamsMeetingBar message={message} />}

      <div className={clsx("selectable", edge && "-mx-4")}>
        <MessageBody
          phone={phone}
          message={shown.message}
          allowRemote={allowRemote}
          appearance={appearance}
          onAutoDecision={(dark) => setAutoDecision({ key: decisionKey, dark })}
          inlineImages={inlineImages.urls}
          darkImages={darkImages}
          loadRemoteImage={loadMailImage}
          imageProxy={imageProxy}
          imageSizes={imageSizes}
          dateMarks={found.marks}
          onDate={(index, anchor) => setDateShown(index === null ? null : { index, anchor })}
        />
      </div>
      {dateShown && shownEvent && (
        <DatePopover
          event={shownEvent}
          anchor={dateShown.anchor}
          onAdd={addToCalendar}
          onClose={() => setDateShown(null)}
        />
      )}

      <MailInvitationCard message={message} />

      <AttachmentTiles
        attachments={message.attachments.filter((attachment) => !inlineImages.shown.has(attachment.id))}
        sender={message.from}
        ownMail={folder?.shared !== true}
      />
    </article>
  );
}

/** "to Mini, Leni": every name shows its full address on hover and keyboard focus. */
function RecipientNames({
  recipients,
  mine,
  onActivate,
}: {
  recipients: Message["to"];
  mine: Set<string>;
  onActivate: () => void;
}) {
  const { t } = useT();
  const marker = "@@names@@";
  const [before = "", after = ""] = t("reader.to", { names: marker }).split(marker);
  return (
    <>
      {before}
      {recipients.map((address, index) => (
        <Fragment key={`${address.email}-${index}`}>
          {index > 0 && ", "}
          <Tooltip content={fullAddress(address)} onActivate={onActivate}>
            {mine.has(address.email.toLowerCase()) ? t("reader.me") : displayName(address)}
          </Tooltip>
        </Fragment>
      ))}
      {after}
    </>
  );
}

/** Every address of a message in full, each with a button to copy it, and the exact date. */
function AddressDetails({ id, message }: { id: string; message: Message }) {
  const { t, i18n } = useT();
  const labels: Record<AddressRole, string> = {
    from: t("compose.from"),
    replyTo: t("reader.replyTo"),
    to: t("compose.to"),
    cc: t("compose.cc"),
    bcc: t("compose.bcc"),
  };
  const copy = (email: string) =>
    void navigator.clipboard
      .writeText(email)
      .then(() => toast(t("reader.addressCopied"), "success"))
      .catch(() => undefined);
  return (
    <dl
      id={id}
      className="-mt-1 grid animate-fade grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-2xl bg-canvas px-4 py-3 text-meta"
    >
      {addressRows(message).map((row) => (
        <Fragment key={row.role}>
          <dt className="pt-1 text-muted">{labels[row.role]}</dt>
          <dd className="flex min-w-0 flex-col">
            {row.addresses.map((address, index) => (
              <span key={`${address.email}-${index}`} className="flex min-w-0 items-center gap-1">
                <span className="selectable min-w-0 break-all">{fullAddress(address)}</span>
                <button
                  type="button"
                  aria-label={t("reader.copyAddress", { email: address.email })}
                  title={t("reader.copyAddress", { email: address.email })}
                  onClick={() => copy(address.email)}
                  className="relative grid size-6 shrink-0 place-items-center rounded-full text-faint hover:bg-accent-tint hover:text-accent-ink focus-visible:shadow-focus focus-visible:outline-none phone:after:absolute phone:after:-inset-2.5"
                >
                  <Icon icon={ICONS.copy} size="xs" />
                </button>
              </span>
            ))}
          </dd>
        </Fragment>
      ))}
      <dt className="text-muted">{t("reader.date")}</dt>
      <dd className="selectable">{formatLongDate(message.date, i18n.language)}</dd>
    </dl>
  );
}

/** One action of a mail's menu, plain enough for the phone's menus too. */
export interface ReaderAction {
  id: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
}

/** What a mail's own menu adds, for the phone reader's one "…" menu: by its group. */
export interface MessageMenuGroups {
  parcel: ReaderAction[];
  more: ReaderAction[];
}

/**
 * The reader's one "…" lists every action of the page; each mail puts its own actions into `menus`
 * for it. On the phone (`ownMenus: false`) the mails show no second "…"; on the desktop the "…"
 * beside the date stays, with only that mail's actions.
 */
export const ReaderMenuContext = createContext<{ menus: Map<string, MessageMenuGroups>; ownMenus: boolean } | null>(
  null,
);

/** Less common actions for one message: print, save, contacts, blocking, "Als Paket erkennen". */
function useMessageMenu(message: Message, accounts: Account[], onPrint: () => void): MessageMenuGroups {
  const { t } = useT();
  const client = useQueryClient();
  const email = message.from.email;
  const domain = useCompanyDomain(email);
  const own = accounts.some((account) => account.email.toLowerCase() === email.toLowerCase());
  const { data: contactsAvailable = false } = useContactsAvailable();
  const { data: contacts = [] } = useContacts();
  const known = contactsAvailable ? contactWithEmail(contacts, email) : undefined;
  const refresh = () => client.invalidateQueries();
  const { data: folders = [] } = useFolders();
  const ownMail = folders.find((folder) => folder.id === message.folderId)?.shared !== true;
  const { data: newsAvailable = false } = useNewsAvailable();
  const { data: uwudocs } = useUwuDocs();
  const canRecognize = useCanRecognizeParcel();
  const block = (entry: string) => {
    useUi.getState().selectThread(null);
    void blockSender(entry, message.accountId, [message.id], refresh);
  };
  const more: ReaderAction[] = [
    // Android's web view can't print; the system share sheet will do that later.
    ...(nativeAndroid ? [] : [{ id: "print", icon: ICONS.print, label: t("reader.print"), onSelect: onPrint }]),
    {
      id: "save",
      icon: ICONS.download,
      label: t("reader.saveMessage"),
      onSelect: () =>
        void backend()
          .saveMessage(message.id)
          .then((saved) => saved && toast(t("toast.messageSaved"), "success"))
          .catch((error: unknown) => toast(error instanceof Error ? error.message : String(error), "error")),
    },
    // The link to UwUDocs is the own account's, so mail of shared folders stays out.
    ...(uwudocs?.connected && ownMail
      ? [
          {
            id: "uwudocs",
            icon: ICONS.files,
            label: t("uwudocs.file"),
            onSelect: () => void fileInUwuDocs({ messageId: message.id }),
          },
        ]
      : []),
    ...(own
      ? []
      : [
          ...(known
            ? [
                {
                  id: "contact",
                  icon: ICONS.contact,
                  label: t("contacts.showContact"),
                  onSelect: () => {
                    useUi.getState().setSection("contacts");
                    useContactsUi.getState().select(known.id);
                  },
                },
              ]
            : contactsAvailable && email
              ? [
                  {
                    id: "contact",
                    icon: ICONS.addContact,
                    label: t("contacts.addSender"),
                    onSelect: () => startNewContact(draftFromSender(message.from.name, email)),
                  },
                ]
              : []),
          // A newsletter as a News source: its mail goes to News instead of the inbox from now on.
          ...(newsAvailable && ownMail && email
            ? [
                {
                  id: "news",
                  icon: ICONS.feed,
                  label: t("news.fromMail.action"),
                  onSelect: () => useNewsUi.setState({ fromMail: message.id }),
                },
              ]
            : []),
          { id: "block", icon: ICONS.block, label: t("reader.blockSender", { email }), onSelect: () => block(email) },
          ...(domain
            ? [
                {
                  id: "blockDomain",
                  icon: ICONS.block,
                  label: t("reader.blockDomain", { domain }),
                  onSelect: () => block(`@${domain}`),
                },
              ]
            : []),
        ]),
  ];
  // Parcels are the own account's; the server reads only its mail.
  const parcel: ReaderAction[] =
    canRecognize && ownMail && !own
      ? [
          {
            id: "parcel",
            icon: ICONS.parcel,
            label: t("shipments.recognize.action"),
            onSelect: () => recognizeParcel(message),
          },
        ]
      : [];
  return { parcel, more };
}

/** The desktop's "…" beside the date. */
function MessageMenu({ message, accounts, onPrint }: { message: Message; accounts: Account[]; onPrint: () => void }) {
  const { t } = useT();
  const { data: folders = [] } = useFolders();
  const ownMail = folders.find((folder) => folder.id === message.folderId)?.shared !== true;
  const own = accounts.some((account) => account.email.toLowerCase() === message.from.email.toLowerCase());
  const assistItems = useMessageAssistItems(message, ownMail, own);
  const { parcel, more } = useMessageMenu(message, accounts, onPrint);
  const items: MenuEntry[] = [
    ...[...more, ...parcel].map(({ label, icon, onSelect }) => ({
      label: <MenuLabel icon={icon} text={label} />,
      onSelect,
    })),
    ...assistItems,
  ];
  return (
    <Menu
      align="end"
      items={items}
      trigger={(menu) => (
        <IconButton
          icon={ICONS.more}
          size="sm"
          label={t("reader.more")}
          onClick={menu.toggle}
          aria-haspopup={menu["aria-haspopup"]}
          aria-expanded={menu["aria-expanded"]}
          aria-controls={menu["aria-controls"]}
        />
      )}
    />
  );
}

/** Puts this mail's actions into the reader's one "…" (see ReaderMenuContext); renders nothing. */
function PublishMessageMenu({
  registry,
  message,
  accounts,
  onPrint,
  dark,
}: {
  registry: Map<string, MessageMenuGroups>;
  message: Message;
  accounts: Account[];
  onPrint: () => void;
  /** The app is dark and the mail shows dark (true) or light (false). */
  dark: boolean | undefined;
}) {
  const { t } = useT();
  const groups = useMessageMenu(message, accounts, onPrint);
  const look: ReaderAction[] =
    dark === undefined
      ? []
      : [
          {
            id: "appearance",
            icon: dark ? ICONS.lightTheme : ICONS.darkTheme,
            label: dark ? t("mobile.reader.showLight") : t("mobile.reader.showDark"),
            onSelect: () => switchAppearance(message, dark),
          },
        ];
  const published = { parcel: groups.parcel, more: [...look, ...groups.more] };
  useEffect(() => {
    registry.set(message.id, published);
  });
  useEffect(() => () => void registry.delete(message.id), [registry, message.id]);
  return null;
}

function MenuLabel({ icon: Glyph, text }: { icon: LucideIcon; text: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <Icon icon={Glyph} className="shrink-0 text-muted" />
      {text}
    </span>
  );
}

/** Prints one mail from a hidden frame that can't run scripts. */
function printMessage(
  message: Message,
  allowRemote: boolean,
  inlineImages: ReadonlyMap<string, string>,
  imageProxy: ImageProxy | null,
) {
  const labels = {
    from: translate("compose.from"),
    to: translate("compose.to"),
    cc: translate("compose.cc"),
    date: translate("reader.date"),
  };
  const frame = document.createElement("iframe");
  // allow-modals lets the print dialog open. In WebKit the sandbox also has allow-scripts, only so
  // Safari calls the webmail's afterprint listener (see MAIL_FRAME_SANDBOX); the mail runs nothing
  // under the document's policy.
  frame.setAttribute("sandbox", `${MAIL_FRAME_SANDBOX} allow-modals`);
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none";
  frame.srcdoc = buildPrintDocument(
    message,
    allowRemote,
    inlineImages,
    labels,
    formatFullDate(message.date, document.documentElement.lang || "de"),
    imageProxy,
  );
  frame.onload = () => {
    const view = frame.contentWindow;
    if (!view) return;
    view.addEventListener("afterprint", () => frame.remove());
    // Give pictures a moment; then print.
    setTimeout(() => view.print(), 250);
    setTimeout(() => frame.remove(), 10 * 60 * 1000);
  };
  document.body.append(frame);
}

/** "Written by Claude": a draft an AI assistant wrote and nobody changed since. */
function AiDraftNote({ draft }: { draft: { connectionName: string } }) {
  const { t } = useT();
  const text = draft.connectionName ? t("reader.aiDraft", { name: draft.connectionName }) : t("reader.aiDraftUnnamed");
  return (
    <span
      dir="auto"
      title={text}
      className="inline-flex max-w-48 shrink-0 items-center gap-1 rounded-full bg-accent-tint px-2 py-0.5 text-caption font-semibold text-accent-ink"
    >
      <Icon icon={ICONS.bot} size="xs" className="shrink-0" />
      <span className="truncate">{text}</span>
    </span>
  );
}
