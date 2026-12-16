import { Button, Icon, ICONS } from "@uwusuite/design";
import type { LucideIcon } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import type { ContactEntry, ContactRecord } from "@/backend/types";
import { useT } from "@/i18n";
import { nextTime, parseDay } from "@/lib/birthdays";
import { todayKey } from "@/lib/calendarDates";
import { AssignList } from "./Assign";
import { CaptureBar } from "./Capture";
import { ContactAvatar } from "./ContactAvatar";
import { ChannelButton, CheckInButton } from "./Prm2Profile";
import { daysOverdue, formatDayKey, formatMoney, overdueContacts, relativeDay } from "./prm";
import { openEntry, startNewContact, useContactsUi } from "./state";
import { SuggestionList } from "./Suggestions";
import { useContacts } from "./useContactsData";
import { useHandles, useOpenEntries } from "./usePrm2";
import { usePrmActions } from "./usePrmData";

const DUE_SHOWN = 6;

/** A card on Heute: a title with its icon, an optional link on the right. */
function Panel({
  icon,
  title,
  aside,
  children,
}: {
  icon: LucideIcon;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const id = `today-${title.replace(/\W+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-card border border-hairline bg-surface p-4">
      <div className="flex items-center gap-2">
        <Icon icon={icon} className="text-accent-ink" />
        <h2 id={id} className="flex-1 text-section font-bold">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** What is up with whom today: who to get in touch with, what's coming, what's open, what the server suggests. */
export function TodayPage() {
  const { t, i18n } = useT();
  const today = todayKey();
  const { data: contacts = [] } = useContacts();
  const due = useMemo(() => overdueContacts(contacts, today), [contacts, today]);
  const week = useMemo(() => thisWeek(contacts, today), [contacts, today]);
  const { data: unassigned = [] } = useHandles({ unassigned: true });
  const birthdays = week.filter((item) => item.kind === "birthday");
  const date = new Date().toLocaleDateString(i18n.language, { weekday: "long", day: "numeric", month: "long" });
  const summary = [
    due.length > 0 ? t("prm2.today.due", { count: due.length }) : t("prm2.today.noneDue"),
    birthdays[0]
      ? t("prm2.today.birthdaySoon", { name: birthdays[0].contact.given || birthdays[0].contact.displayName })
      : "",
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-6">
      <header className="flex flex-wrap items-end gap-3 pt-2 pb-4">
        <div className="min-w-0 flex-1">
          <p className="text-meta font-semibold text-muted">{date}</p>
          <h1 className="text-title leading-tight font-extrabold tracking-[-0.01em]">{t("prm2.today.title")}</h1>
          <p className="text-body text-muted">{summary}</p>
        </div>
        <Button variant="secondary" icon={ICONS.addContact} onClick={() => startNewContact()}>
          {t("contacts.newContact")}
        </Button>
      </header>
      <CaptureBar className="mb-4" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel
            icon={ICONS.contact}
            title={t("prm2.today.reachOut")}
            aside={
              due.length > DUE_SHOWN && (
                <button
                  type="button"
                  className="text-meta font-semibold text-accent-ink hover:underline"
                  onClick={() => useContactsUi.setState({ page: "list", view: "overdue", selectedId: null })}
                >
                  {t("prm2.today.all", { count: due.length })}
                </button>
              )
            }
          >
            {due.length === 0 ? (
              <p className="px-2 text-meta text-muted">{t("prm.noneOverdue")}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {due.slice(0, DUE_SHOWN).map((contact) => (
                  <DueRow key={contact.id} contact={contact} today={today} />
                ))}
              </ul>
            )}
          </Panel>
          <Panel icon={ICONS.calendar} title={t("prm2.today.week")}>
            {week.length === 0 ? (
              <p className="px-2 text-meta text-muted">{t("prm2.today.weekEmpty")}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {week.map((item) => (
                  <li key={`${item.kind}-${item.contact.id}`} className="flex items-center gap-3 rounded-2xl px-2 py-2">
                    <span className="flex w-12 shrink-0 flex-col items-center text-center">
                      <span className="text-caption font-bold text-muted uppercase">
                        {new Date(`${item.date}T12:00:00`).toLocaleDateString(i18n.language, { weekday: "short" })}
                      </span>
                      <span className="text-section font-extrabold tabular-nums">{Number(item.date.slice(8, 10))}</span>
                    </span>
                    <Icon
                      icon={item.kind === "birthday" ? ICONS.birthday : ICONS.anniversary}
                      className="text-accent-ink"
                    />
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 flex-col text-left"
                      onClick={() => useContactsUi.setState({ page: "list", selectedId: item.contact.id })}
                    >
                      <span className="truncate text-body font-semibold">
                        {item.age !== null
                          ? t(`prm2.today.${item.kind}Age`, { name: item.contact.displayName, count: item.age })
                          : t(`prm2.today.${item.kind}`, { name: item.contact.displayName })}
                      </span>
                      <span className="text-meta text-muted">{formatDayKey(item.date, i18n.language, false)}</span>
                    </button>
                    {item.kind === "birthday" && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={ICONS.celebration}
                        onClick={() => openEntry({ kind: "gift", contactId: item.contact.id })}
                      >
                        {t("prm2.today.planGift")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Panel icon={ICONS.pending} title={t("prm2.today.open")}>
            <OpenList contacts={contacts} />
          </Panel>
          <Panel icon={ICONS.tip} title={t("prm2.today.suggestions")}>
            <SuggestionList limit={5} />
          </Panel>
          {unassigned.length > 0 && (
            <Panel
              icon={ICONS.link}
              title={t("prm2.assign.title")}
              aside={
                <button
                  type="button"
                  className="text-meta font-semibold text-accent-ink hover:underline"
                  onClick={() => useContactsUi.getState().setPage("channels")}
                >
                  {t("prm2.assign.open", { count: unassigned.length })}
                </button>
              }
            >
              <AssignList limit={2} />
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function DueRow({ contact, today }: { contact: ContactRecord; today: string }) {
  const { t, i18n } = useT();
  const prm = contact.prm!;
  const overdue = daysOverdue(prm.stayInTouchDue!, today);
  const last = prm.lastContact ? relativeDay(prm.lastContact.date, today, i18n.language) : t("prm.noContact");
  return (
    <li className="flex gap-3 rounded-2xl px-2 py-2 hover:bg-canvas">
      <ContactAvatar contact={contact} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <button
          type="button"
          className="flex min-w-0 flex-col text-left"
          onClick={() => useContactsUi.setState({ page: "list", selectedId: contact.id })}
        >
          <span className="truncate text-body font-semibold">{contact.displayName}</span>
          <span className="truncate text-meta text-muted">
            <span className="font-semibold text-danger-ink">{t("prm.dueSince", { count: overdue })}</span>
            {" · "}
            {t("prm2.today.lastContact", { when: last })}
          </span>
        </button>
        <div className="flex flex-wrap gap-2">
          <ChannelButton contact={contact} variant="secondary" />
          <CheckInButton contact={contact} />
        </div>
      </div>
    </li>
  );
}

type WeekItem = { kind: "birthday" | "anniversary"; contact: ContactRecord; date: string; age: number | null };

/** Birthdays and anniversaries in the next seven days. */
function thisWeek(contacts: ContactRecord[], today: string): WeekItem[] {
  const items: WeekItem[] = [];
  for (const contact of contacts) {
    if (contact.prm?.archived) continue;
    for (const kind of ["birthday", "anniversary"] as const) {
      const day = parseDay(contact[kind]);
      if (!day) continue;
      const next = nextTime(day, today);
      if (next.inDays <= 6) items.push({ kind, contact, date: next.date, age: next.age });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

/** Open tasks and debts of everyone, a task ticked off right here. */
function OpenList({ contacts }: { contacts: ContactRecord[] }) {
  const { t, i18n } = useT();
  const { data: open = [] } = useOpenEntries();
  const { saveEntry } = usePrmActions();
  const nameOf = (entry: ContactEntry) =>
    entry.contactIds
      .map((id) => contacts.find((c) => c.id === id)?.displayName)
      .filter(Boolean)
      .join(", ");
  if (open.length === 0) return <p className="px-2 text-meta text-muted">{t("prm2.today.nothingOpen")}</p>;
  return (
    <ul className="flex flex-col gap-1">
      {open.slice(0, 8).map((entry) =>
        entry.kind === "task" ? (
          <li key={entry.id} className="flex items-start gap-3 px-2 py-1.5">
            <input
              type="checkbox"
              checked={entry.done}
              aria-label={t("prm.taskDone", { title: entry.title })}
              className="mt-1 size-5 shrink-0"
              onChange={() => void saveEntry(entry, { ...entry, done: true })}
            />
            <span className="flex min-w-0 flex-col">
              <span className="text-body font-semibold break-words">{entry.title}</span>
              <span className="text-meta text-muted">{nameOf(entry)}</span>
            </span>
          </li>
        ) : entry.kind === "debt" ? (
          <li key={entry.id} className="flex items-start gap-3 px-2 py-1.5">
            <Icon
              icon={entry.direction === "owesMe" ? ICONS.download : ICONS.upload}
              className={entry.direction === "owesMe" ? "mt-0.5 text-success-ink" : "mt-0.5 text-warning-ink"}
            />
            <span className="flex min-w-0 flex-col">
              <span className="text-body font-semibold">
                {t(entry.direction === "owesMe" ? "prm2.today.owesYou" : "prm2.today.youOwe", {
                  name: nameOf(entry),
                  amount: formatMoney(entry.amount, i18n.language),
                })}
              </span>
              {entry.title && <span className="text-meta text-muted">{entry.title}</span>}
            </span>
          </li>
        ) : null,
      )}
    </ul>
  );
}
