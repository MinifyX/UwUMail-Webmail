import { Button, Icon, ICONS, Select } from "@uwusuite/design";
import { useId } from "react";
import type { PrmHandle } from "@/backend/types";
import { useT } from "@/i18n";
import { todayKey } from "@/lib/calendarDates";
import { ChannelGlyph } from "./Prm2Profile";
import { relativeDay } from "./prm";
import { startNewContact } from "./state";
import { useContacts } from "./useContactsData";
import { channelName, useChannels, useHandles, usePrm2Actions } from "./usePrm2";

/** "Wem gehört …?": handles nobody has said whose they are, with the server's guesses. Nothing is assigned on its own. */
export function AssignList({ limit, channelId }: { limit?: number; channelId?: string }) {
  const { t } = useT();
  const { data: handles = [], isPending } = useHandles({ unassigned: true, ...(channelId ? { channelId } : {}) });
  if (isPending) return <p className="px-2 text-meta text-muted">{t("prm.loading")}</p>;
  if (handles.length === 0) return <p className="px-2 text-meta text-muted">{t("prm2.assign.none")}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {handles.slice(0, limit).map((handle) => (
        <AssignRow key={handle.id} handle={handle} />
      ))}
    </ul>
  );
}

function AssignRow({ handle }: { handle: PrmHandle }) {
  const { t, i18n } = useT();
  const pickId = useId();
  const { data: contacts = [] } = useContacts();
  const { data: channels = [] } = useChannels();
  const { assign, ignore } = usePrm2Actions();
  const channel = channels.find((c) => c.id === handle.channelId);
  const suggested = handle.suggestedContactIds
    .map((id) => contacts.find((c) => c.id === id))
    .filter((c) => c !== undefined)
    .slice(0, 3);
  const others = contacts
    .filter((c) => !c.isGroup && !handle.suggestedContactIds.includes(c.id))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, i18n.language));
  return (
    <li className="flex gap-3 rounded-2xl px-2 py-2">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-canvas">
        {channel ? <ChannelGlyph channel={channel} /> : <Icon icon={ICONS.help} />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <p className="text-body break-all">
            <span className="font-bold">{handle.value}</span>
            {handle.displayName && <span className="text-muted"> „{handle.displayName}“</span>}
          </p>
          <p className="text-meta text-muted">
            {[channel ? channelName(channel) : null, relativeDay(handle.lastSeen, todayKey(), i18n.language)]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {suggested.map((contact, index) => (
            <Button
              key={contact.id}
              size="sm"
              variant={index === 0 ? "primary" : "secondary"}
              onClick={() => void assign(handle, contact.id)}
            >
              {t("prm2.assign.to", { name: contact.displayName })}
            </Button>
          ))}
          <label htmlFor={pickId} className="sr-only">
            {t("prm2.assign.other", { value: handle.value })}
          </label>
          <Select
            id={pickId}
            value=""
            className="h-8 w-auto max-w-56"
            onChange={(event) => event.target.value && void assign(handle, event.target.value)}
          >
            <option value="">{t("prm2.assign.pick")}</option>
            {others.map((contact) => (
              <option key={contact.id} value={contact.id}>
                {contact.displayName || t("contacts.nameless")}
              </option>
            ))}
          </Select>
          <Button
            size="sm"
            variant="ghost"
            icon={ICONS.addContact}
            onClick={() =>
              startNewContact({
                given: handle.displayName ?? "",
                phones: handle.phone ? [handle.phone] : /^\+?\d[\d\s]{5,}$/.test(handle.value) ? [handle.value] : [],
              })
            }
          >
            {t("contacts.newContact")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void ignore(handle)}>
            {t("prm2.assign.ignore")}
          </Button>
        </div>
      </div>
    </li>
  );
}
