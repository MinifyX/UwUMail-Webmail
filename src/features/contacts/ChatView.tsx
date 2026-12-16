import { Button, Dialog, EmptyState, Icon, IconButton, ICONS, TextInput } from "@uwusuite/design";
import clsx from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import type { PrmMessage } from "@/backend/types";
import { useT } from "@/i18n";
import { NyuScene } from "@/components/nyu/scenes";
import { ChannelGlyph } from "./Prm2Profile";
import { useContactsUi } from "./state";
import { useContacts } from "./useContactsData";
import { channelName, linkFor, useChannels, useHandles, useMessages } from "./usePrm2";

const PAGE = 200;

/** "45 min" for a call. */
function duration(seconds: number, locale: string): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "short" }).format(minutes);
}

/** One message as a bubble: theirs left, own right; calls and deleted ones as a line. */
export function ChatBubble({ message, highlight }: { message: PrmMessage; highlight?: string }) {
  const { t, i18n } = useT();
  const time = new Date(message.sentAt).toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" });
  const own = message.direction === "out";
  if (message.kind === "call") {
    return (
      <li className="flex justify-center py-1 text-meta text-muted">
        <span className="flex items-center gap-1.5">
          <Icon icon={ICONS.phone} size="xs" />
          {t(own ? "prm2.callOut" : "prm2.callIn", {
            duration: duration(message.durationSeconds ?? 0, i18n.language),
          })}{" "}
          · {time}
        </span>
      </li>
    );
  }
  const body = message.deleted ? t("prm2.deleted") : (message.text ?? t("prm2.noText"));
  return (
    <li className={clsx("flex", own ? "justify-end" : "justify-start")}>
      <div
        className={clsx(
          "max-w-[80%] rounded-2xl px-3 py-1.5 text-body",
          own ? "bg-accent-tint" : "border border-hairline bg-surface",
          message.deleted && "text-muted italic",
        )}
      >
        <span className="sr-only">{own ? t("prm2.you") : t("prm2.them")}: </span>
        <span className="selectable break-words whitespace-pre-wrap">{marked(body, highlight)}</span>
        {message.attachments.map((file) => (
          <span key={file.name} className="mt-0.5 flex items-center gap-1 text-meta text-muted">
            <Icon icon={ICONS.attachment} size="xs" />
            {file.name}
          </span>
        ))}
        <span className="ml-2 text-caption text-muted tabular-nums">
          {time}
          {message.editedAt && ` · ${t("prm2.edited")}`}
        </span>
      </div>
    </li>
  );
}

/** The search words marked in a message. */
function marked(text: string, highlight?: string) {
  const words = highlight?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (words.length === 0) return text;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return text.split(pattern).map((part, index) => (index % 2 === 1 ? <mark key={index}>{part}</mark> : part));
}

/** Messages by day, with a heading per day. */
export function ChatDays({ messages, highlight }: { messages: PrmMessage[]; highlight?: string }) {
  const { i18n } = useT();
  const days = new Map<string, PrmMessage[]>();
  for (const message of messages) {
    const day = new Date(message.sentAt).toLocaleDateString(i18n.language, { dateStyle: "full" });
    days.set(day, [...(days.get(day) ?? []), message]);
  }
  return (
    <>
      {[...days].map(([day, list]) => (
        <section key={day} aria-label={day} data-day={list[0]!.sentAt.slice(0, 10)} className="flex flex-col gap-1.5">
          <h3 className="sticky top-0 z-[1] self-center rounded-full bg-canvas/95 px-3 py-0.5 text-caption font-semibold text-muted">
            {day}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {list.map((message) => (
              <ChatBubble key={message.id} message={message} highlight={highlight} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/** The full chat of a contact (one channel or conversation), read only, with a search inside it. */
export function ChatView() {
  const request = useContactsUi((s) => s.chat);
  const close = () => useContactsUi.setState({ chat: null });
  const titleId = useId();
  return (
    <Dialog open={request !== null} onClose={close} labelledBy={titleId} width="md" className="h-[min(760px,90dvh)]">
      {request && <ChatBody key={JSON.stringify(request)} titleId={titleId} onClose={close} />}
    </Dialog>
  );
}

function ChatBody({ titleId, onClose }: { titleId: string; onClose: () => void }) {
  const { t } = useT();
  const request = useContactsUi((s) => s.chat)!;
  const { data: contacts = [] } = useContacts();
  const { data: channels = [] } = useChannels();
  const { data: handles = [] } = useHandles({ contactId: request.contactId });
  const contact = contacts.find((c) => c.id === request.contactId);
  const channel = channels.find((c) => c.id === request.channelId);
  const handle = handles.find((h) => h.channelId === request.channelId);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const filter = {
    contactId: request.contactId,
    channelId: request.channelId,
    conversationId: request.conversationId,
    text: query || undefined,
  };
  const { data: messages = [], isPending, isFetching } = useMessages(filter, limit);
  const list = useRef<HTMLDivElement>(null);
  const href = channel && handle ? linkFor(channel, handle) : null;

  // Opens at the newest message (or the asked day); older ones load above.
  useEffect(() => {
    const box = list.current;
    if (!box || isPending) return;
    const target = request.day ? box.querySelector(`[data-day="${request.day}"]`) : null;
    if (target) target.scrollIntoView({ block: "start" });
    else if (limit === PAGE) box.scrollTop = box.scrollHeight;
  }, [isPending, request.day, limit, query]);

  const title = [contact?.displayName, channel ? channelName(channel) : t("prm2.allChats")].filter(Boolean).join(" · ");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-col gap-3 border-b border-hairline px-5 pt-4 pb-3">
        <div className="flex items-center gap-2">
          {channel && <ChannelGlyph channel={channel} />}
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-section font-bold">
            {title}
          </h2>
          {href && (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex shrink-0 items-center gap-1 text-meta font-semibold text-accent-ink hover:underline"
            >
              <Icon icon={ICONS.openExternal} size="xs" />
              {t("prm2.openApp")}
            </a>
          )}
          <IconButton icon={ICONS.close} size="sm" label={t("common.close")} onClick={onClose} />
        </div>
        <p className="text-meta text-muted">{t("prm2.readOnly")}</p>
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(search.trim());
            setLimit(PAGE);
          }}
          className="flex gap-2"
        >
          <TextInput
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              if (!event.target.value) setQuery("");
            }}
            placeholder={t("prm2.searchChat")}
            aria-label={t("prm2.searchChat")}
            className="flex-1"
          />
          <Button type="submit" size="md" variant="secondary" icon={ICONS.search}>
            {t("prm2.search")}
          </Button>
        </form>
      </header>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3">
        {isPending ? (
          <p className="p-6 text-center text-meta text-muted">{t("prm.loading")}</p>
        ) : messages.length === 0 ? (
          <EmptyState
            compact
            art={<NyuScene name={query ? "search" : "pick"} />}
            title={query ? t("prm2.noMatches") : t("prm2.noMessages")}
          />
        ) : (
          <div className="flex flex-col gap-3">
            {messages.length >= limit && (
              <Button
                size="sm"
                variant="ghost"
                busy={isFetching}
                onClick={() => setLimit((n) => n + PAGE)}
                className="self-center"
              >
                {t("prm2.older")}
              </Button>
            )}
            <ChatDays messages={messages} highlight={query} />
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {query && !isPending ? t("prm2.matches", { count: messages.length }) : ""}
      </p>
    </div>
  );
}
