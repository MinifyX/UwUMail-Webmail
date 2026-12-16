import { IconButton, ICONS, Segmented } from "@uwusuite/design";
import clsx from "clsx";
import { useEffect, useMemo, type ReactNode } from "react";
import type { ContactRecord } from "@/backend/types";
import { useT } from "@/i18n";
import { useBackLayer } from "@/lib/backStack";
import { useIsPhone, useMediaQuery } from "@/lib/device";
import { useHotkeys, type HotkeyMap } from "@/lib/hotkeys";
import { useUi } from "@/state/ui";
import { useCalendarsAvailable } from "../calendar/useCalendarData";
import { ContactDetail } from "./ContactDetail";
import { CONTACT_SEARCH_ID, ContactList, useVisibleContacts } from "./ContactList";
import { ChannelsPage } from "./ChannelsPage";
import { ChatView } from "./ChatView";
import { ContactSearch } from "./ContactSearch";
import { ContactsSidebar } from "./ContactsSidebar";
import { ContactTable } from "./ContactTable";
import { TodayPage } from "./TodayPage";
import { usePrmMode, usePrmValues } from "./usePrm2";
import { startNewContact, useContactsUi } from "./state";
import { useAddressBooks, useContacts } from "./useContactsData";

/** Wide enough for the sidebar beside the list and the contact. */
const ROOM_FOR_SIDEBAR = "(min-width: 1100px)";

/** Keys like the mail's: j/k to move, c for a new contact, e to edit, # to delete, / to search. */
function useContactHotkeys(contacts: ContactRecord[], calendar: boolean) {
  const map = useMemo<HotkeyMap>(() => {
    const ui = () => useContactsUi.getState();
    const ids = contacts.map((contact) => contact.id);
    const selected = () => contacts.find((contact) => contact.id === ui().selectedId);
    const remove = () => {
      const contact = selected();
      if (contact) ui().askDelete(contact);
    };
    const step = (delta: number) => {
      const current = ids.indexOf(ui().selectedId ?? "");
      const next = ids[Math.max(0, Math.min(ids.length - 1, current < 0 ? 0 : current + delta))];
      if (next) ui().select(next);
    };
    return {
      j: () => step(1),
      k: () => step(-1),
      ArrowDown: () => step(1),
      ArrowUp: () => step(-1),
      c: () => startNewContact(),
      e: () => {
        const contact = selected();
        if (contact && !contact.isGroup) ui().openEditor({ contact });
      },
      "#": remove,
      Delete: remove,
      "/": () => {
        document.getElementById(CONTACT_SEARCH_ID)?.focus();
      },
      "g m": () => useUi.getState().setSection("mail"),
      "g i": () => useUi.getState().setView({ kind: "unified", role: "inbox" }),
      "g c": () => {
        if (calendar) useUi.getState().setSection("calendar");
      },
      "mod+,": () => useUi.getState().openSettings(),
      "?": () => useUi.getState().setShortcutsOpen(true),
      Escape: () => {
        if (useUi.getState().folderDrawerOpen) useUi.getState().setFolderDrawerOpen(false);
        else ui().select(null);
      },
    };
  }, [contacts, calendar]);
  useHotkeys(map, { repeat: ["j", "k", "ArrowDown", "ArrowUp"] });
}

/** The contacts, where the mail list and reader would be. Phones get the list, then one contact. */
export function ContactsShell() {
  const phone = useIsPhone();
  const { contacts } = useVisibleContacts();
  const { data: calendar = false } = useCalendarsAvailable();
  useContactHotkeys(contacts, calendar);
  // Loaded here too, so the counts and the editor's choice are there right away.
  useAddressBooks();
  useContacts();
  const mode = usePrmMode();
  const prm2 = mode.on && mode.channels;
  useStartPage(prm2);
  return (
    <>
      {phone ? <PhoneContacts prm2={prm2} /> : <DesktopContacts prm2={prm2} />}
      {prm2 && <ChatView />}
    </>
  );
}

/** The first page with the PRM on: the account's choice (`prm.start`), Heute by default. */
function useStartPage(prm2: boolean) {
  const { data: values } = usePrmValues(prm2);
  const page = useContactsUi((s) => s.page);
  useEffect(() => {
    if (prm2 && page === null && values) {
      useContactsUi.setState({ page: values["prm.start"] === "all" ? "list" : "today" });
    }
  }, [prm2, page, values]);
}

/** Heute, Alle Kontakte or Kanäle, with the PRM on. */
function PrmPage({ list }: { list: ReactNode }) {
  const page = useContactsUi((s) => s.page);
  if (page === "today") return <TodayPage />;
  if (page === "channels") return <ChannelsPage />;
  return list;
}

function ListHeader({ onMenu, prm2 = false }: { onMenu?: () => void; prm2?: boolean }) {
  const { t } = useT();
  const columns = useContactsUi((s) => s.columns);
  const bookId = useContactsUi((s) => s.bookId);
  const { data: books = [] } = useAddressBooks();
  const title = books.find((book) => book.id === bookId)?.name ?? t("contacts.all");
  return (
    <div className="flex items-center gap-1">
      {onMenu && <IconButton icon={ICONS.menu} label={t("contacts.menu")} onClick={onMenu} className="-ml-1" />}
      <h1 className="min-w-0 flex-1 truncate text-title leading-tight font-extrabold tracking-[-0.01em]">{title}</h1>
      {prm2 && (
        <IconButton
          icon={columns ? ICONS.listView : ICONS.gridView}
          label={t("prm2.columns")}
          aria-pressed={columns}
          onClick={() => useContactsUi.setState({ columns: !columns })}
          className="max-lg:hidden"
        />
      )}
      {(onMenu || prm2) && (
        <IconButton icon={ICONS.addContact} label={t("contacts.newContact")} onClick={() => startNewContact()} />
      )}
    </div>
  );
}

function DesktopContacts({ prm2 }: { prm2: boolean }) {
  const { t } = useT();
  const room = useMediaQuery(ROOM_FOR_SIDEBAR);
  const drawerOpen = useUi((s) => s.folderDrawerOpen);
  const setDrawerOpen = useUi((s) => s.setFolderDrawerOpen);
  const selectedId = useContactsUi((s) => s.selectedId);
  const columns = useContactsUi((s) => s.columns);
  const wide = useMediaQuery("(min-width: 1024px)");

  const list =
    prm2 && columns && wide && !selectedId ? (
      <ContactTable className="min-h-0 flex-1" header={<ListHeader onMenu={undefined} prm2 />} />
    ) : (
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-card border border-hairline bg-surface">
        <ContactList
          searchAbove={prm2}
          header={<ListHeader onMenu={room || prm2 ? undefined : () => setDrawerOpen(true)} prm2={prm2} />}
          className={clsx(
            "border-hairline lg:border-r",
            selectedId ? "hidden w-[340px] shrink-0 lg:flex" : "w-full max-w-[420px] shrink-0 max-lg:max-w-none",
          )}
        />
        <ContactDetail
          className={clsx("min-w-0 flex-1", !selectedId && "max-lg:hidden")}
          onBack={() => useContactsUi.getState().select(null)}
        />
      </div>
    );

  return (
    <div className="relative flex min-h-0 flex-1 gap-3 pr-3 pb-3">
      {room && <ContactsSidebar search={prm2} className="min-h-0 w-[260px] shrink-0" />}
      {prm2 ? (
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {!room && (
            <div className="flex items-center gap-2 pt-1">
              <IconButton icon={ICONS.menu} label={t("contacts.menu")} onClick={() => setDrawerOpen(true)} />
              <ContactSearch shortcut className="max-w-[480px] flex-1" />
            </div>
          )}
          <PrmPage list={list} />
        </div>
      ) : (
        list
      )}

      {drawerOpen && !room && (
        <div className="absolute inset-0 z-30 flex" role="presentation">
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 animate-fade bg-backdrop"
          />
          <ContactsSidebar
            className="relative w-[280px] animate-slide-up rounded-r-dialog bg-surface shadow-float"
            onNavigate={() => setDrawerOpen(false)}
          />
        </div>
      )}
    </div>
  );
}

function PhoneContacts({ prm2 }: { prm2: boolean }) {
  const { t } = useT();
  const page = useContactsUi((s) => s.page);
  const selectedId = useContactsUi((s) => s.selectedId);
  const drawerOpen = useUi((s) => s.folderDrawerOpen);
  const setDrawerOpen = useUi((s) => s.setFolderDrawerOpen);
  useBackLayer(drawerOpen, () => setDrawerOpen(false));
  useBackLayer(selectedId !== null, () => useContactsUi.getState().select(null));

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-surface">
      {selectedId ? (
        <ContactDetail className="h-full" backWide onBack={() => useContactsUi.getState().select(null)} />
      ) : prm2 ? (
        <div className="flex h-full min-h-0 flex-col">
          {/* The search stays right under the title on every page; the capture field belongs to Heute. */}
          <div className="flex flex-col gap-3 px-4 pt-3 pb-2">
            <div className="flex items-center gap-1">
              <IconButton
                icon={ICONS.menu}
                label={t("contacts.menu")}
                onClick={() => setDrawerOpen(true)}
                className="-ml-1"
              />
              <span className="flex-1" />
              <IconButton icon={ICONS.addContact} label={t("contacts.newContact")} onClick={() => startNewContact()} />
            </div>
            <h1 className="text-[2rem] leading-tight font-extrabold tracking-[-0.02em]">{t("contacts.title")}</h1>
            <ContactSearch />
            <Segmented
              label={t("prm2.nav.pages")}
              value={page ?? "today"}
              onChange={(next) => useContactsUi.getState().setPage(next)}
              options={[
                { value: "today", label: t("prm2.nav.today") },
                { value: "list", label: t("contacts.all") },
                { value: "channels", label: t("prm2.nav.channelsShort") },
              ]}
              className="w-full"
            />
          </div>
          <div className="flex min-h-0 flex-1 flex-col px-3">
            <PrmPage list={<ContactList className="h-full" searchAbove />} />
          </div>
        </div>
      ) : (
        <ContactList className="h-full" header={<ListHeader onMenu={() => setDrawerOpen(true)} />} />
      )}
      {drawerOpen && (
        <div className="fixed inset-0 z-30" role="presentation">
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 animate-fade bg-backdrop"
          />
          <div className="absolute inset-y-0 left-0 w-[300px] max-w-[85vw] animate-[uwu-drawer_220ms_cubic-bezier(0.2,0.9,0.3,1)] overflow-hidden rounded-r-dialog bg-surface shadow-float">
            <ContactsSidebar className="h-full pt-3" onNavigate={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
