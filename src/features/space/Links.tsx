import { Button, Icon, IconButton, ICONS, TextInput } from "@uwusuite/design";
import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { useDeferredValue, useId, useState } from "react";
import { backend } from "@/backend/backend";
import type { SpaceLink, SpaceLinkInfo, SpaceLinkType } from "@/backend/types";
import { useT } from "@/i18n";
import { addDays, deviceTimeZone, todayKey } from "@/lib/calendarDates";
import { queryKeys } from "@/lib/queries";
import { useUi } from "@/state/ui";
import { formatDayLong } from "../calendar/format";
import { useCalendarUi } from "../calendar/state";
import { showContact } from "../contacts/state";
import { useContacts } from "../contacts/useContactsData";
import { openSpaceItem, useSpaceUi } from "./state";
import { useSpaceActions, useSpaceSupport, useSpaceTasks } from "./useSpace";

export const LINK_ICON: Record<SpaceLinkType, LucideIcon> = {
  contact: ICONS.contacts,
  email: ICONS.mail,
  event: ICONS.calendar,
  document: ICONS.document,
};

const sameLink = (a: SpaceLink, b: SpaceLink) => a.type === b.type && a.id === b.id;

/** What the links point to, with their titles. */
function useLinkInfo(links: SpaceLink[]) {
  return useQuery({
    queryKey: [...queryKeys.space, "linkInfo", links],
    queryFn: () => backend().spaceLinkInfo(links),
    enabled: links.length > 0,
    placeholderData: (previous) => previous,
  });
}

/** Leaves Space's editors and shows what a link points to: the contact, the mail or the event's day. */
export function openLink(link: SpaceLinkInfo) {
  useSpaceUi.setState({ editingTask: null, editingNote: null });
  const ui = useUi.getState();
  if (link.type === "contact") showContact(link.id);
  else if (link.type === "email") {
    ui.setSection("mail");
    ui.selectThread(backend().mailThreadId(link.id));
  } else if (link.type === "event" && link.start) {
    ui.setSection("calendar");
    useCalendarUi.getState().setDate(link.start.slice(0, 10));
  }
}

/**
 * The links of a note, task or journal entry: each one opens its target and can be taken off;
 * "Verknüpfen" searches contacts, mails and events. Changes go with the item's save.
 */
export function LinksField({ links, onChange }: { links: SpaceLink[]; onChange: (links: SpaceLink[]) => void }) {
  const { t } = useT();
  const { data: support } = useSpaceSupport();
  const { data: infos } = useLinkInfo(links);
  const [picking, setPicking] = useState(false);
  const headingId = useId();
  if (!support || support.linkTypes.length === 0) return null;
  const full = links.length >= support.maxLinks;
  return (
    <div className="flex flex-col gap-2" role="group" aria-labelledby={headingId}>
      <div className="flex items-center gap-2">
        <span id={headingId} className="flex-1 text-meta font-semibold">
          {t("space.links.title")}
        </span>
        {!picking && (
          <Button size="sm" variant="ghost" icon={ICONS.link} disabled={full} onClick={() => setPicking(true)}>
            {t("space.links.add")}
          </Button>
        )}
      </div>
      {links.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {links.map((link) => {
            const info = infos?.find((item) => sameLink(item, link));
            const title = info ? (info.title ?? t("space.links.gone")) : t("space.loading");
            return (
              <li
                key={`${link.type}:${link.id}`}
                className="flex max-w-full items-center gap-1 rounded-full bg-accent-tint py-0.5 pr-0.5 pl-2.5 text-accent-ink"
              >
                <Icon icon={LINK_ICON[link.type]} size="sm" className="shrink-0" />
                <button
                  type="button"
                  className="min-w-0 truncate text-meta font-medium hover:underline disabled:no-underline"
                  disabled={!info?.title || link.type === "document"}
                  onClick={() => info && openLink(info)}
                >
                  {title}
                </button>
                <IconButton
                  size="sm"
                  icon={ICONS.close}
                  label={t("space.links.remove", { title })}
                  onClick={() => onChange(links.filter((other) => !sameLink(other, link)))}
                />
              </li>
            );
          })}
        </ul>
      )}
      {picking && (
        <LinkPicker
          types={support.linkTypes}
          taken={links}
          onPick={(link) => onChange([...links, link])}
          onDone={() => setPicking(false)}
        />
      )}
    </div>
  );
}

interface Candidate extends SpaceLink {
  title: string;
  detail?: string;
}

/** Searches contacts by name or address, mails in the inbox and sent mail, and events of the coming months. */
function useCandidates(query: string, types: SpaceLinkType[]): { items: Candidate[]; loading: boolean } {
  const search = query.trim().toLowerCase();
  const { data: contacts = [] } = useContacts();
  const mails = useQuery({
    queryKey: [...queryKeys.space, "linkMails", search],
    queryFn: async () => {
      const pages = await Promise.all(
        (["inbox", "sent"] as const).map((role) =>
          backend().listThreads({
            view: { kind: "unified", role },
            filter: "all",
            search,
            conversations: false,
            limit: 5,
          }),
        ),
      );
      return pages.flatMap((page) => page.threads);
    },
    enabled: types.includes("email") && search.length >= 2,
  });
  const today = todayKey();
  const events = useQuery({
    queryKey: [...queryKeys.space, "linkEvents", today],
    queryFn: () =>
      backend().calendarEvents(`${addDays(today, -60)}T00:00:00`, `${addDays(today, 180)}T00:00:00`, deviceTimeZone()),
    enabled: types.includes("event") && search.length >= 2,
  });
  if (search.length < 2) return { items: [], loading: false };
  const items: Candidate[] = [];
  if (types.includes("contact"))
    items.push(
      ...contacts
        .filter(
          (c) =>
            c.displayName.toLowerCase().includes(search) ||
            c.emails.some((e) => e.address.toLowerCase().includes(search)),
        )
        .slice(0, 5)
        .map((c) => ({ type: "contact" as const, id: c.id, title: c.displayName, detail: c.emails[0]?.address })),
    );
  if (types.includes("email"))
    items.push(
      ...(mails.data ?? []).map((thread) => ({
        type: "email" as const,
        // A thread of a single mail: its id is resolved to the mail's on pick.
        id: thread.id,
        title: thread.subject,
        detail: thread.participants[0]?.name || thread.participants[0]?.email,
      })),
    );
  if (types.includes("event")) {
    const seen = new Set<string>();
    items.push(
      ...(events.data ?? [])
        .filter((o) => o.title.toLowerCase().includes(search) && !seen.has(o.eventId) && seen.add(o.eventId))
        .slice(0, 5)
        .map((o) => ({ type: "event" as const, id: o.eventId, title: o.title, detail: o.start.slice(0, 10) })),
    );
  }
  return { items, loading: mails.isFetching || events.isFetching };
}

function LinkPicker({
  types,
  taken,
  onPick,
  onDone,
}: {
  types: SpaceLinkType[];
  taken: SpaceLink[];
  onPick: (link: SpaceLink) => void;
  onDone: () => void;
}) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const { items, loading } = useCandidates(deferred, types);
  const [busy, setBusy] = useState<string | null>(null);
  const listId = useId();
  const pick = async (item: Candidate) => {
    let link: SpaceLink = { type: item.type, id: item.id };
    if (item.type === "email") {
      setBusy(item.id);
      try {
        const { messages } = await backend().getThread(item.id, false);
        const mail = messages.at(-1);
        if (!mail) return;
        link = { type: "email", id: mail.id };
      } catch {
        return;
      } finally {
        setBusy(null);
      }
    }
    if (!taken.some((other) => sameLink(other, link))) onPick(link);
    onDone();
  };
  return (
    <div className="flex flex-col gap-2 rounded-card border border-hairline p-2">
      <div className="flex items-center gap-2">
        <TextInput
          autoFocus
          type="search"
          value={query}
          aria-label={t("space.links.search")}
          aria-controls={listId}
          placeholder={t("space.links.search")}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Escape closes the search, not the dialog around it.
            if (event.key === "Escape") {
              event.stopPropagation();
              onDone();
            }
          }}
        />
        <Button size="sm" variant="ghost" onClick={onDone}>
          {t("common.cancel")}
        </Button>
      </div>
      <ul id={listId} className="flex flex-col gap-0.5" aria-live="polite" aria-busy={loading}>
        {items.map((item) => (
          <li key={`${item.type}:${item.id}`}>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void pick(item)}
              className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-accent-tint/50"
            >
              <Icon icon={LINK_ICON[item.type]} size="sm" className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate text-body">{item.title || t("space.links.untitled")}</span>
              {item.detail && <span className="shrink-0 truncate text-caption text-muted">{item.detail}</span>}
            </button>
          </li>
        ))}
        {deferred.trim().length >= 2 && !loading && items.length === 0 && (
          <li className="px-2 py-1.5 text-meta text-muted">{t("space.links.none")}</li>
        )}
      </ul>
    </div>
  );
}

const ITEM_ICON = { SpaceNote: ICONS.note, Journal: ICONS.notebook, SpaceTask: ICONS.done } as const;

/**
 * "Im Space": the notes, tasks and journal entries linked to a contact or a mail, shown in its
 * view. Nothing while there are none, or without Space.
 */
export function InSpace({ link }: { link: SpaceLink }) {
  const { t } = useT();
  const { data: support } = useSpaceSupport();
  const offered = !!support?.linkTypes.includes(link.type);
  const { data: items = [] } = useQuery({
    queryKey: [...queryKeys.space, "linksFor", link],
    queryFn: () => backend().spaceLinksFor(link),
    enabled: offered,
  });
  const headingId = useId();
  if (!offered || items.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <h3 id={headingId} className="text-caption font-bold tracking-wide text-muted uppercase">
        {t("space.links.inSpace")}
      </h3>
      <ul className="flex flex-col gap-0.5">
        {items.map((item) => (
          <li key={`${item.type}:${item.id}`}>
            <button
              type="button"
              onClick={() => {
                // A note and a task open in their editor over the current view; the journal is a view of Space.
                if (item.type === "Journal") useUi.getState().setSection("space");
                openSpaceItem({ ...item, date: item.title ?? undefined });
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-accent-tint/50"
            >
              <Icon icon={ITEM_ICON[item.type]} size="sm" className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate text-body">
                {item.type === "Journal"
                  ? t("space.links.journalOf", { date: item.title ? formatDayLong(item.title) : "" })
                  : item.title || t("space.task.untitled")}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The contacts the AI found for a task it made (`suggestedLinks`): one button each that links
 * them. Gone once linked, or when the task is done or deleted.
 */
export function SuggestedLinks({ taskId, links }: { taskId: string; links: SpaceLink[] }) {
  const { t } = useT();
  const { data: tasks } = useSpaceTasks();
  const actions = useSpaceActions();
  const { data: support } = useSpaceSupport();
  const task = tasks?.find((item) => item.id === taskId);
  // Only contacts are suggested; and none once the task holds as many links as it may.
  const open =
    task && support && task.links.length < support.maxLinks
      ? links.filter((link) => link.type === "contact" && !task.links.some((other) => sameLink(other, link)))
      : [];
  const { data: infos } = useLinkInfo(open);
  if (!task || open.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {open.map((link) => {
        const title = infos?.find((info) => sameLink(info, link))?.title;
        if (!title) return null;
        return (
          <Button
            key={`${link.type}:${link.id}`}
            size="sm"
            variant="secondary"
            icon={LINK_ICON[link.type]}
            onClick={() => void actions.saveTask(task.id, { links: [...task.links, link] })}
          >
            {t("space.links.accept", { title })}
          </Button>
        );
      })}
    </span>
  );
}
