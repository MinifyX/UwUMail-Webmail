import { Button, Icon, ICONS } from "@uwusuite/design";
import { useId, useState } from "react";
import { useT } from "@/i18n";
import { addDays } from "@/lib/calendarDates";
import { ChatBubble } from "./ChatView";
import { ChannelGlyph } from "./Prm2Profile";
import { formatDayKey } from "./prm";
import { useContactsUi } from "./state";
import { channelName, useChannels, useMessages } from "./usePrm2";

/**
 * "Messenger · 14 Nachrichten" on a day of the timeline; opens to show that day's messages (read
 * only) and leads to the full chat.
 */
export function SignalRow({
  contactId,
  day,
  channelId,
  count,
}: {
  contactId: string;
  day: string;
  channelId: string;
  count: number;
}) {
  const { t, i18n } = useT();
  const panel = useId();
  const [open, setOpen] = useState(false);
  const { data: channels = [] } = useChannels();
  const channel = channels.find((c) => c.id === channelId);
  const custom = channel?.kind === "custom";
  // shortcut: the day is cut at UTC midnight; a message just after local midnight may land a day off.
  const { data: messages = [], isPending } = useMessages(
    { contactId, channelId, after: `${day}T00:00:00Z`, before: `${addDays(day, 1)}T00:00:00Z` },
    50,
    open,
  );
  const name = channel ? channelName(channel) : t("prm2.channel");
  const what = custom
    ? t("prm2.messages", { count })
    : channel?.kind === "manual"
      ? t("prm2.checkedIn")
      : t("prm2.contacts", { count });
  return (
    <li className="rounded-2xl hover:bg-canvas">
      <button
        type="button"
        disabled={!custom}
        aria-expanded={custom ? open : undefined}
        aria-controls={custom ? panel : undefined}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full min-w-0 items-start gap-3 rounded-2xl px-3 py-2 text-left"
      >
        {channel ? (
          <ChannelGlyph channel={channel} className="mt-0.5" />
        ) : (
          <Icon icon={ICONS.contact} size="md" className="mt-0.5 shrink-0 text-muted" />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body font-semibold">
            {name} · {what}
          </span>
          {custom && <span className="truncate text-meta text-muted">{t("prm2.readOnlyHint")}</span>}
        </span>
        <span className="shrink-0 text-meta text-muted">{formatDayKey(day, i18n.language, false)}</span>
      </button>
      {open && (
        <div id={panel} className="flex flex-col gap-2 px-3 pb-3 pl-12">
          {isPending ? (
            <p className="text-meta text-muted">{t("prm.loading")}</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {messages.map((message) => (
                <ChatBubble key={message.id} message={message} />
              ))}
            </ul>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => useContactsUi.setState({ chat: { contactId, channelId, day } })}
          >
            {t("prm2.fullChat")}
          </Button>
        </div>
      )}
    </li>
  );
}
