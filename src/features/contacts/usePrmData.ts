import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { backend } from "@/backend/backend";
import type {
  ContactEntry,
  ContactEntryInput,
  ContactPrivate,
  ContactRecord,
  PrmCalendarChoice,
} from "@/backend/types";
import { translate } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { useContactsAvailable } from "./useContactsData";

/** Whether the server has the PRM, and whether its entries go into calendars. */
export function usePrmSupport() {
  const { data: available = false } = useContactsAvailable();
  return useQuery({
    queryKey: queryKeys.prmSupport,
    queryFn: () => backend().prmSupport(),
    staleTime: Infinity,
    enabled: available,
  });
}

export function useContactEntries(contactId: string | null, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.contactEntries, contactId],
    queryFn: () => backend().contactEntries(contactId!),
    enabled: enabled && contactId !== null,
  });
}

export function useContactMails(contactId: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: [...queryKeys.contactMails, contactId],
    queryFn: ({ pageParam }) => backend().contactMails(contactId, pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.next ?? undefined,
    enabled,
  });
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Star, archive, stay in touch and the entries, with the toasts and the refresh after each. */
export function usePrmActions() {
  const client = useQueryClient();
  // Entries and mails sit under the contacts' key, so this refreshes them too (a mirror, the last contact).
  const refresh = () => client.invalidateQueries({ queryKey: queryKeys.contacts });

  const run = async (work: () => Promise<unknown>, done?: string): Promise<boolean> => {
    try {
      await work();
      await refresh();
      if (done) toast(translate(done), "success");
      return true;
    } catch (error) {
      toast(translate("contacts.toast.failed", { reason: reason(error) }), "error");
      await refresh();
      return false;
    }
  };

  return {
    setPrivate: (
      contact: ContactRecord,
      patch: Partial<Pick<ContactPrivate, "favorite" | "archived" | "stayInTouchDays">>,
    ) =>
      run(
        () => backend().updateContactPrivate(contact.id, patch),
        "archived" in patch ? (patch.archived ? "prm.toast.archived" : "prm.toast.unarchived") : undefined,
      ),
    saveEntry: (before: ContactEntry | null, input: ContactEntryInput) =>
      run(
        () => (before ? backend().updateContactEntry(before, input) : backend().createContactEntry(input)),
        "prm.toast.saved",
      ),
    removeEntry: (entry: ContactEntry) => run(() => backend().deleteContactEntry(entry.id), "prm.toast.deleted"),
  };
}

export interface PrmSettings {
  activitiesCalendar: PrmCalendarChoice;
  remindersCalendar: PrmCalendarChoice;
}

const choice = (value: unknown): PrmCalendarChoice => (typeof value === "string" && value ? value : "auto");

/** Which calendars activities and reminders go to (`prm.*` in the user settings). */
export function usePrmSettings(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.prmSettings,
    queryFn: async (): Promise<PrmSettings> => {
      const { values } = await backend().loadUserSettings();
      return {
        activitiesCalendar: choice(values["prm.activitiesCalendar"]),
        remindersCalendar: choice(values["prm.remindersCalendar"]),
      };
    },
    enabled,
  });
}

export function useSavePrmSetting() {
  const client = useQueryClient();
  return async (key: keyof PrmSettings, value: PrmCalendarChoice) => {
    const outcome = await backend().saveUserSettings({ [`prm.${key}`]: value });
    if (!outcome.ok) toast(translate("contacts.toast.failed", { reason: outcome.type }), "error");
    await client.invalidateQueries({ queryKey: queryKeys.prmSettings });
  };
}
