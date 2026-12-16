import { Tag } from "@uwusuite/design";
import clsx from "clsx";
import type { ReactNode } from "react";
import type { ContactRecord } from "@/backend/types";
import { useT } from "@/i18n";
import { nextTime, parseDay } from "@/lib/birthdays";
import { todayKey } from "@/lib/calendarDates";
import { ContactAvatar } from "./ContactAvatar";
import { useVisibleContacts } from "./ContactList";
import { PrmFilters } from "./PrmFilters";
import { daysOverdue, relativeDay, STAY_IN_TOUCH } from "./prm";
import { useContactsUi } from "./state";

/** "Alle Kontakte" with the PRM columns: rhythm, last contact, what's next. Alphabetical like the list. */
export function ContactTable({ className, header }: { className?: string; header: ReactNode }) {
  const { t, i18n } = useT();
  const today = todayKey();
  const { contacts } = useVisibleContacts();
  const select = useContactsUi((s) => s.select);
  const rhythm = (days: number | null) =>
    days === null
      ? "–"
      : STAY_IN_TOUCH.includes(days as (typeof STAY_IN_TOUCH)[number])
        ? t(`prm.every.d${days}`)
        : t("prm2.table.everyDays", { count: days });
  const next = (contact: ContactRecord) => {
    const due = contact.prm?.stayInTouchDue;
    if (due && due <= today) {
      return <Tag tone="warning">{t("prm.dueSince", { count: daysOverdue(due, today) })}</Tag>;
    }
    const born = parseDay(contact.birthday);
    const birthday = born ? nextTime(born, today) : null;
    if (birthday && birthday.inDays <= 30) {
      return <Tag tone="success">{t("prm2.table.birthdayIn", { count: birthday.inDays })}</Tag>;
    }
    return "–";
  };
  return (
    <section
      className={clsx(
        "flex min-h-0 flex-col overflow-hidden rounded-card border border-hairline bg-surface",
        className,
      )}
      aria-label={t("contacts.title")}
    >
      <div className="flex flex-col gap-3 px-4 pt-3 pb-3">
        {header}
        <PrmFilters />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-3">
        <table className="w-full border-separate border-spacing-0 text-left">
          <thead className="sticky top-0 z-[1] bg-surface">
            <tr className="text-caption font-bold tracking-wide text-muted uppercase">
              <th scope="col" className="px-3 py-2">
                {t("prm2.table.name")}
              </th>
              <th scope="col" className="px-3 py-2">
                {t("prm2.table.rhythm")}
              </th>
              <th scope="col" className="px-3 py-2">
                {t("prm2.table.last")}
              </th>
              <th scope="col" className="px-3 py-2">
                {t("prm2.table.next")}
              </th>
            </tr>
          </thead>
          <tbody>
            {contacts.map((contact) => (
              <tr key={contact.id} className="hover:bg-canvas">
                <th scope="row" className="rounded-l-2xl px-3 py-2 font-normal">
                  <button
                    type="button"
                    onClick={() => select(contact.id)}
                    className="flex min-w-0 items-center gap-3 text-left"
                  >
                    <ContactAvatar contact={contact} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-body font-semibold">
                        {contact.displayName || t("contacts.nameless")}
                      </span>
                      {(contact.prm?.tags.length ?? 0) > 0 && (
                        <span className="truncate text-meta text-muted">
                          {contact.prm!.tags.map((tag) => `#${tag}`).join(" · ")}
                        </span>
                      )}
                    </span>
                  </button>
                </th>
                <td className="px-3 py-2 text-body text-muted">{rhythm(contact.prm?.stayInTouchDays ?? null)}</td>
                <td className="px-3 py-2 text-body">
                  {contact.prm?.lastContact ? relativeDay(contact.prm.lastContact.date, today, i18n.language) : "–"}
                </td>
                <td className="rounded-r-2xl px-3 py-2 text-body">{next(contact)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
