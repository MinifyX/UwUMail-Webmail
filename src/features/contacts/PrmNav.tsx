import { Icon, ICONS } from "@uwusuite/design";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n";
import { todayKey } from "@/lib/calendarDates";
import { ChannelGlyph } from "./Prm2Profile";
import { overdueContacts } from "./prm";
import { useContactsUi, type ContactsPage } from "./state";
import { useContacts } from "./useContactsData";
import { channelName, useChannels, useHandles } from "./usePrm2";

function NavRow({
  current,
  onClick,
  icon,
  glyph,
  label,
  count,
  badge = false,
}: {
  current: boolean;
  onClick: () => void;
  icon?: LucideIcon;
  glyph?: ReactNode;
  label: string;
  count?: number;
  badge?: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={current ? "page" : undefined}
        onClick={onClick}
        className={clsx(
          "flex h-9 w-full items-center gap-3 rounded-xl px-3 text-left text-body",
          current ? "bg-accent-tint font-semibold text-accent-ink" : "hover:bg-accent-tint/50",
        )}
      >
        {glyph ?? (icon && <Icon icon={icon} size="md" className="shrink-0 opacity-80" />)}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count !== undefined && count > 0 && (
          <span
            className={clsx(
              "shrink-0 text-caption tabular-nums",
              badge ? "rounded-full bg-accent-solid px-1.5 font-bold text-on-accent" : "text-muted",
            )}
          >
            {count}
          </span>
        )}
      </button>
    </li>
  );
}

/** Heute, Alle Kontakte, the channels and "Kanäle & Zuordnen" (PRM 2). */
export function PrmNav({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useT();
  const page = useContactsUi((s) => s.page);
  const bookId = useContactsUi((s) => s.bookId);
  const { data: contacts = [] } = useContacts();
  const { data: channels = [] } = useChannels();
  const { data: unassigned = [] } = useHandles({ unassigned: true });
  const due = overdueContacts(contacts, todayKey()).length;
  const go = (to: ContactsPage, extra: Partial<ReturnType<typeof useContactsUi.getState>> = {}) => {
    useContactsUi.setState({ page: to, selectedId: null, ...extra });
    onNavigate?.();
  };
  const custom = channels.filter((c) => c.kind === "custom");
  return (
    <div className="flex flex-col gap-0.5">
      <ul className="flex flex-col gap-0.5">
        <NavRow
          current={page === "today"}
          onClick={() => go("today")}
          icon={ICONS.lightTheme}
          label={t("prm2.nav.today")}
          count={due}
          badge
        />
        <NavRow
          current={page === "list" && bookId === null}
          onClick={() => go("list", { bookId: null, view: "all", archive: false })}
          icon={ICONS.contacts}
          label={t("contacts.all")}
          count={contacts.length}
        />
      </ul>
      {custom.length > 0 && (
        <h2 className="px-3 pt-3 pb-0.5 text-caption font-bold tracking-wide text-muted uppercase">
          {t("prm2.nav.channels")}
        </h2>
      )}
      <ul className="flex flex-col gap-0.5">
        {custom.map((channel) => (
          <NavRow
            key={channel.id}
            current={false}
            onClick={() => go("channels")}
            glyph={<ChannelGlyph channel={channel} />}
            label={channelName(channel)}
          />
        ))}
        <NavRow
          current={page === "channels"}
          onClick={() => go("channels")}
          icon={ICONS.link}
          label={t("prm2.nav.manage")}
          count={unassigned.length}
          badge
        />
      </ul>
    </div>
  );
}
