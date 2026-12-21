import { NyuScene } from "@/components/nyu/scenes";
import { InSpace } from "../space/Links";
import { Button, EmptyState, Icon, IconButton, ICONS } from "@uwusuite/design";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { ContactRecord } from "@/backend/types";
import { useT } from "@/i18n";
import { useUi } from "@/state/ui";
import { ContactAvatar } from "./ContactAvatar";
import { describeDay, reminderLabel } from "./DateFields";
import { addressLines, formatBirthday } from "./format";
import { useContactsUi } from "./state";
import { PrmDetail } from "./PrmDetail";
import { useAddressBooks, useContacts } from "./useContactsData";
import { usePrmMode } from "./usePrm2";

/** Writes to an address of a contact. */
export function writeTo(contact: ContactRecord, email: string) {
  useUi.getState().openCompose({ mode: "new", to: [{ name: contact.displayName || undefined, email }] });
}

function Row({
  icon: Glyph,
  label,
  kind,
  children,
}: {
  icon: LucideIcon;
  label: string;
  kind?: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3 rounded-2xl px-3 py-2.5 hover:bg-canvas">
      <Icon icon={Glyph} size="md" className="mt-0.5 shrink-0 text-muted" aria-label={label} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="selectable min-w-0 text-body break-words">{children}</div>
        {kind && <span className="text-caption text-muted">{kind}</span>}
      </div>
    </li>
  );
}

/** Only web links open; anything else on a card stays text. */
export const safeLink = (url: string) => /^https?:\/\//i.test(url);

/** What a card says about reaching the person: addresses, numbers, days, the note. */
export function ContactInfo({
  contact,
  className,
  only,
}: {
  contact: ContactRecord;
  className?: string;
  only?: "reach" | "places";
}) {
  const { t, i18n } = useT();
  const { data: books = [] } = useAddressBooks();
  const book = books.find((entry) => entry.id === contact.addressBookId);
  const reach = only !== "places";
  const places = only !== "reach";
  return (
    <ul className={clsx("flex flex-col gap-0.5", className)}>
      {reach &&
        contact.emails.map((email) => (
          <Row
            key={`e-${email.id}`}
            icon={ICONS.mail}
            label={t("contacts.email")}
            kind={t(`contacts.kinds.${email.kind}`)}
          >
            <button
              type="button"
              onClick={() => writeTo(contact, email.address)}
              className="text-left break-all text-accent-ink hover:underline"
            >
              {email.address}
            </button>
          </Row>
        ))}
      {reach &&
        contact.phones.map((phone) => (
          <Row
            key={`p-${phone.id}`}
            icon={ICONS.phone}
            label={t("contacts.phone")}
            kind={t(`contacts.kinds.${phone.kind}`)}
          >
            <a href={`tel:${phone.number.replace(/[^\d+]/g, "")}`} className="text-accent-ink hover:underline">
              {phone.number}
            </a>
          </Row>
        ))}
      {reach &&
        contact.profile?.socialProfiles.map((social, index) => (
          <Row key={`s-${index}`} icon={ICONS.people} label={t("prm.social")} kind={social.service}>
            {safeLink(social.uri) ? (
              <a
                href={social.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-accent-ink hover:underline"
              >
                {social.user || social.uri}
              </a>
            ) : (
              social.user || social.uri
            )}
          </Row>
        ))}
      {reach &&
        contact.profile?.websites.map((site, index) => (
          <Row key={`w-${index}`} icon={ICONS.website} label={t("prm.website")}>
            {safeLink(site) ? (
              <a
                href={site}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-accent-ink hover:underline"
              >
                {site}
              </a>
            ) : (
              site
            )}
          </Row>
        ))}
      {places &&
        contact.addresses.map((postal) => (
          <Row
            key={`a-${postal.id}`}
            icon={ICONS.location}
            label={t("contacts.address")}
            kind={t(`contacts.kinds.${postal.kind}`)}
          >
            {addressLines(postal).map((line, index) => (
              <span key={index} className="block">
                {line}
              </span>
            ))}
          </Row>
        ))}
      {reach && contact.birthday && (
        <Row icon={ICONS.birthday} label={t("contacts.birthday")} kind={t("contacts.birthday")}>
          {formatBirthday(contact.birthday, i18n.language)}
          <span className="block text-meta text-muted">{describeDay(contact.birthday, "birth", i18n.language, t)}</span>
        </Row>
      )}
      {reach && contact.anniversary && (
        <Row icon={ICONS.anniversary} label={t("contacts.anniversary")} kind={t("contacts.anniversary")}>
          {formatBirthday(contact.anniversary, i18n.language)}
          <span className="block text-meta text-muted">
            {describeDay(contact.anniversary, "wedding", i18n.language, t)}
          </span>
        </Row>
      )}
      {reach && (contact.reminders?.length ?? 0) > 0 && (contact.birthday || contact.anniversary) && (
        <Row icon={ICONS.notifications} label={t("contacts.reminders")} kind={t("contacts.reminders")}>
          {contact.reminders!.map((reminder) => reminderLabel(reminder, t)).join(", ")}
        </Row>
      )}
      {reach && contact.note && (
        <Row icon={ICONS.drafts} label={t("contacts.note")}>
          <span className="whitespace-pre-wrap">{contact.note}</span>
        </Row>
      )}
      {reach && book && books.length > 1 && (
        <Row icon={ICONS.contacts} label={t("contacts.addressBook")} kind={t("contacts.addressBook")}>
          {book.name}
        </Row>
      )}
    </ul>
  );
}

/** One contact. `backWide` keeps the back button where the list is beside it too (phones). */
export function ContactDetail({
  className,
  onBack,
  backWide = false,
}: {
  className?: string;
  onBack?: () => void;
  backWide?: boolean;
}) {
  const { t } = useT();
  const selectedId = useContactsUi((s) => s.selectedId);
  const { data: contacts = [] } = useContacts();
  const prmOn = usePrmMode().on;
  const contact = contacts.find((entry) => entry.id === selectedId) ?? null;

  if (!contact) {
    return (
      <section className={clsx("flex items-center justify-center bg-surface", className)}>
        <EmptyState art={<NyuScene name="pick" />} title={t("contacts.pick")} />
      </section>
    );
  }

  if (contact.prm && prmOn && !contact.isGroup) {
    return <PrmDetail key={contact.id} contact={contact} className={className} onBack={onBack} backWide={backWide} />;
  }

  const subtitle = [contact.title, contact.organization !== contact.displayName ? contact.organization : ""]
    .filter(Boolean)
    .join(" · ");
  const firstEmail = contact.emails[0]?.address;
  const { openEditor, askDelete } = useContactsUi.getState();

  return (
    <section
      className={clsx("flex min-h-0 flex-col overflow-hidden bg-surface", className)}
      aria-label={contact.displayName}
    >
      <header className="flex items-center gap-1 px-3 pt-3">
        {onBack && (
          <IconButton
            icon={ICONS.previous}
            label={t("contacts.back")}
            onClick={onBack}
            className={backWide ? undefined : "lg:hidden"}
          />
        )}
        <span className="flex-1" />
        {!contact.isGroup && (
          <IconButton icon={ICONS.edit} label={t("contacts.edit")} onClick={() => openEditor({ contact })} />
        )}
        <IconButton icon={ICONS.delete} label={t("contacts.delete")} onClick={() => askDelete(contact)} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 sm:px-8">
        <div className="flex flex-col items-center gap-3 pt-2 pb-5 text-center">
          <ContactAvatar contact={contact} size="lg" />
          <div className="min-w-0">
            <h1 className="selectable text-title leading-tight font-extrabold break-words">
              {contact.displayName || t("contacts.nameless")}
            </h1>
            {subtitle && <p className="selectable text-body text-muted">{subtitle}</p>}
          </div>
          {firstEmail && (
            <Button variant="primary" size="sm" icon={ICONS.mail} onClick={() => writeTo(contact, firstEmail)}>
              {t("contacts.writeMail")}
            </Button>
          )}
        </div>

        <ContactInfo contact={contact} className="mx-auto max-w-[560px]" />
        <div className="mx-auto mt-5 max-w-[560px]">
          <InSpace link={{ type: "contact", id: contact.id }} />
        </div>
        {contact.isGroup && <p className="mt-4 text-center text-meta text-muted">{t("contacts.groupReadOnly")}</p>}
      </div>
    </section>
  );
}
