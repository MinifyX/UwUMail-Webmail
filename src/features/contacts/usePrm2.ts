import { useQuery, useQueryClient } from "@tanstack/react-query";
import { backend } from "@/backend/backend";
import type {
  ContactRecord,
  PrmChannel,
  PrmHandle,
  PrmMessageFilter,
  PrmSignal,
  PrmSuggestionDecision,
} from "@/backend/types";
import { translate } from "@/i18n";
import { addDays, todayKey } from "@/lib/calendarDates";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";
import { usePrmSupport } from "./usePrmData";

// Under `contacts`, so every change of the contacts reloads these too.
const KEY = [...queryKeys.contacts, "prm2"] as const;
export const prm2Keys = {
  settings: [...KEY, "settings"] as const,
  channels: [...KEY, "channels"] as const,
  handles: [...KEY, "handles"] as const,
  messages: [...KEY, "messages"] as const,
  signals: [...KEY, "signals"] as const,
  suggestions: [...KEY, "suggestions"] as const,
  open: [...KEY, "open"] as const,
  cheatSheet: [...KEY, "cheatSheet"] as const,
  photos: [...KEY, "photos"] as const,
};

/** The `prm.*` user settings as stored; a missing key means its default. */
export function usePrmValues(enabled = true) {
  return useQuery({
    queryKey: prm2Keys.settings,
    queryFn: async () => {
      const { values } = await backend().loadUserSettings();
      return Object.fromEntries(Object.entries(values).filter(([key]) => key.startsWith("prm.")));
    },
    enabled,
  });
}

/**
 * Whether the contacts show the PRM. A PRM 2 server asks the account's switch (`prm.enabled`, off
 * by default); a PRM 1 server has no switch and shows it whenever it keeps PRM data.
 */
export function usePrmMode(): { on: boolean; channels: boolean; loading: boolean } {
  const { data: support, isPending } = usePrmSupport();
  const channels = support?.channels === true;
  const values = usePrmValues(channels);
  if (!support?.available) return { on: false, channels: false, loading: isPending };
  if (!channels) return { on: true, channels: false, loading: false };
  return { on: values.data?.["prm.enabled"] === true, channels: true, loading: values.isPending };
}

/** Saves `prm.*` settings in one call; returns whether it worked. */
export function useSavePrmValues() {
  const client = useQueryClient();
  return async (patch: Record<string, unknown>): Promise<boolean> => {
    const outcome = await backend().saveUserSettings(patch);
    if (!outcome.ok) toast(translate("contacts.toast.failed", { reason: outcome.type }), "error");
    await client.invalidateQueries({ queryKey: queryKeys.contacts });
    return outcome.ok;
  };
}

/** Only with PRM on and a PRM 2 server. */
function usePrm2On() {
  const mode = usePrmMode();
  return mode.on && mode.channels;
}

export function useChannels() {
  const on = usePrm2On();
  return useQuery({ queryKey: prm2Keys.channels, queryFn: () => backend().prmChannels(), enabled: on });
}

export function useHandles(filter: { unassigned?: boolean; contactId?: string; channelId?: string }, enabled = true) {
  const on = usePrm2On();
  return useQuery({
    queryKey: [...prm2Keys.handles, filter],
    queryFn: () => backend().prmHandles(filter),
    enabled: on && enabled,
  });
}

export function useMessages(filter: PrmMessageFilter, limit = 200, enabled = true) {
  const on = usePrm2On();
  return useQuery({
    queryKey: [...prm2Keys.messages, filter, limit],
    queryFn: () => backend().prmMessages(filter, limit),
    enabled: on && enabled,
  });
}

/** The days a contact had contact through a channel, over the last year. */
export function useSignals(contactId: string | null) {
  const on = usePrm2On();
  return useQuery({
    queryKey: [...prm2Keys.signals, contactId],
    queryFn: () => backend().prmSignals(contactId!, addDays(todayKey(), -365)),
    enabled: on && contactId !== null,
  });
}

export function useSuggestions() {
  const on = usePrm2On();
  return useQuery({ queryKey: prm2Keys.suggestions, queryFn: () => backend().prmSuggestions(), enabled: on });
}

export function useOpenEntries() {
  const on = usePrm2On();
  return useQuery({ queryKey: prm2Keys.open, queryFn: () => backend().openContactEntries(), enabled: on });
}

export function useCheatSheet(contactId: string) {
  const on = usePrm2On();
  return useQuery({
    queryKey: [...prm2Keys.cheatSheet, contactId],
    queryFn: () => backend().prmCheatSheet(contactId),
    enabled: on,
  });
}

export function usePhotoSources(enabled = true) {
  return useQuery({ queryKey: prm2Keys.photos, queryFn: () => backend().prmPhotoSources(), enabled });
}

/** The channel's label: built-in ones by kind, custom ones by the name the person gave. */
export function channelName(channel: Pick<PrmChannel, "kind" | "name">): string {
  if (channel.kind === "custom" || channel.name) return channel.name;
  const builtin = channel.kind.startsWith("photos:") ? "photos" : channel.kind;
  return translate(`prm2.builtin.${builtin}`, { defaultValue: channel.kind });
}

/** Where "open" jumps for a handle: the channel's link template with the handle, web links only. */
export function linkFor(channel: Pick<PrmChannel, "linkTemplate">, handle: Pick<PrmHandle, "value">): string | null {
  const template = channel.linkTemplate;
  if (!template || !/^https?:\/\//i.test(template)) return null;
  return template.replaceAll("{handle}", encodeURIComponent(handle.value));
}

/** How much contact per channel, most first, from the signals (days × count). */
export function channelUse(signals: PrmSignal[]): { channelId: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const signal of signals) counts.set(signal.channelId, (counts.get(signal.channelId) ?? 0) + signal.count);
  return [...counts]
    .map(([channelId, count]) => ({ channelId, count }))
    .sort((a, b) => b.count - a.count || a.channelId.localeCompare(b.channelId));
}

export interface MainChannel {
  channel: PrmChannel;
  /** Where the button goes; null when the channel has no link for this person. */
  href: string | null;
}

/**
 * The channel to reach someone on: the most used custom one with a handle and a link, else the
 * phone, else mail (the caller falls back to those).
 */
export function mainChannel(signals: PrmSignal[], channels: PrmChannel[], handles: PrmHandle[]): MainChannel | null {
  for (const { channelId } of channelUse(signals)) {
    const channel = channels.find((c) => c.id === channelId);
    if (!channel || channel.kind !== "custom") continue;
    const handle = handles.find((h) => h.channelId === channelId);
    const href = handle ? linkFor(channel, handle) : null;
    if (href) return { channel, href };
  }
  return null;
}

/** Main channel of one contact, with its handles and the channels. */
export function useMainChannel(contact: ContactRecord) {
  const { data: signals = [] } = useSignals(contact.id);
  const { data: channels = [] } = useChannels();
  const { data: handles = [] } = useHandles({ contactId: contact.id });
  return { main: mainChannel(signals, channels, handles), signals, channels, handles };
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The writes of PRM 2, each with its toast and the refresh after it. */
export function usePrm2Actions() {
  const client = useQueryClient();
  const run = async (work: () => Promise<unknown>, done?: string, values?: Record<string, unknown>) => {
    try {
      await work();
      if (done) toast(translate(done, values), "success");
      return true;
    } catch (error) {
      toast(translate("contacts.toast.failed", { reason: reason(error) }), "error");
      return false;
    } finally {
      await client.invalidateQueries({ queryKey: queryKeys.contacts });
    }
  };
  return {
    run,
    checkIn: (contact: ContactRecord) =>
      run(() => backend().prmCheckIn([contact.id]), "prm2.toast.checkedIn", { name: contact.displayName }),
    assign: (handle: PrmHandle, contactId: string) =>
      run(() => backend().updatePrmHandle(handle.id, { contactId }), "prm2.toast.assigned"),
    ignore: (handle: PrmHandle) => run(() => backend().updatePrmHandle(handle.id, { ignored: true })),
    decide: (id: string, state: PrmSuggestionDecision) => run(() => backend().decidePrmSuggestion(id, state)),
  };
}
