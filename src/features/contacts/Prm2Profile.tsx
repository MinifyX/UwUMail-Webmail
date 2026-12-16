import { BUTTON_SIZES, BUTTON_VARIANTS, Button, channelIcon, Icon, ICONS, Tag } from "@uwusuite/design";
import clsx from "clsx";
import type { ContactRecord, PrmChannel } from "@/backend/types";
import { useT } from "@/i18n";
import { writeTo } from "./ContactDetail";
import { channelName, channelUse, useCheatSheet, useMainChannel, usePrm2Actions } from "./usePrm2";

/** A channel's neutral symbol in its own colour (the person picked both). */
export function ChannelGlyph({
  channel,
  size = "md",
  className,
}: {
  channel: Pick<PrmChannel, "icon" | "color">;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  return (
    <Icon
      icon={channelIcon(channel.icon)}
      size={size}
      className={clsx("shrink-0", className)}
      style={channel.color ? { color: channel.color } : undefined}
    />
  );
}

const linkButton = (variant: "primary" | "secondary", size: "sm" | "md" = "sm") =>
  clsx(
    "inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap transition-colors",
    BUTTON_VARIANTS[variant],
    BUTTON_SIZES[size],
  );

/**
 * The way to reach someone: the most used channel (opens the real app through its link), else the
 * phone, else mail. Nothing is sent from here.
 */
export function ChannelButton({
  contact,
  variant = "primary",
}: {
  contact: ContactRecord;
  variant?: "primary" | "secondary";
}) {
  const { t } = useT();
  const { main } = useMainChannel(contact);
  if (main?.href) {
    return (
      <a href={main.href} target="_blank" rel="noopener noreferrer" className={linkButton(variant)}>
        <ChannelGlyph channel={main.channel} size="sm" />
        {t("prm2.openIn", { channel: channelName(main.channel) })}
      </a>
    );
  }
  const phone = contact.phones[0]?.number;
  if (phone) {
    return (
      <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={linkButton(variant)}>
        <Icon icon={ICONS.phone} size="sm" />
        {t("prm2.call")}
      </a>
    );
  }
  const email = contact.emails[0]?.address;
  return email ? (
    <Button variant={variant} size="sm" icon={ICONS.mail} onClick={() => writeTo(contact, email)}>
      {t("contacts.writeMail")}
    </Button>
  ) : null;
}

/** "Hab mich gemeldet": contact today, without saying where. */
export function CheckInButton({ contact, compact = false }: { contact: ContactRecord; compact?: boolean }) {
  const { t } = useT();
  const { checkIn } = usePrm2Actions();
  return (
    <Button size="sm" variant="secondary" icon={ICONS.done} onClick={() => void checkIn(contact)}>
      {compact ? t("prm2.checkInShort") : t("prm2.checkIn")}
    </Button>
  );
}

/** The header's buttons: the main channel, "Hab mich gemeldet", and mail when that isn't the main one. */
export function ReachButtons({ contact }: { contact: ContactRecord }) {
  const { t } = useT();
  const { main } = useMainChannel(contact);
  const email = contact.emails[0]?.address;
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <ChannelButton contact={contact} />
      <CheckInButton contact={contact} />
      {main?.href && email && (
        <Button variant="secondary" size="sm" icon={ICONS.mail} onClick={() => writeTo(contact, email)}>
          {t("contacts.writeMail")}
        </Button>
      )}
    </div>
  );
}

/** "Meist Messenger, manchmal Spiele-Chat": the channels this person is reached on, from the signals. */
export function UsuallyTag({ contact }: { contact: ContactRecord }) {
  const { t } = useT();
  const { signals, channels } = useMainChannel(contact);
  const used = channelUse(signals)
    .map(({ channelId }) => channels.find((c) => c.id === channelId))
    .filter((c): c is PrmChannel => c !== undefined && c.kind === "custom");
  const [first, second] = used;
  if (!first) return null;
  return (
    <Tag tone="neutral" className="inline-flex items-center gap-1.5">
      <ChannelGlyph channel={first} size="xs" />
      {second
        ? t("prm2.usuallyTwo", { first: channelName(first), second: channelName(second) })
        : t("prm2.usually", { channel: channelName(first) })}
    </Tag>
  );
}

/** The cheat sheet before a meeting, while the server keeps one. */
export function CheatSheet({ contact }: { contact: ContactRecord }) {
  const { t } = useT();
  const { data: sheet } = useCheatSheet(contact.id);
  if (!sheet) return null;
  return (
    <section className="rounded-card bg-accent-tint px-4 py-3" aria-labelledby={`cheat-${contact.id}`}>
      <h2 id={`cheat-${contact.id}`} className="flex items-center gap-2 text-body font-bold">
        <Icon icon={ICONS.ai} size="sm" className="text-accent-ink" />
        {t("prm2.cheatSheet")}
      </h2>
      <p className="selectable mt-1 text-body whitespace-pre-wrap">{sheet}</p>
    </section>
  );
}
