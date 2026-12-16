import {
  Button,
  CHANNEL_ICON_KEYS,
  channelIcon,
  Dialog,
  Field,
  Icon,
  ICONS,
  SecretField,
  Tag,
  TextInput,
  Toggle,
} from "@uwusuite/design";
import clsx from "clsx";
import { useState } from "react";
import { backend } from "@/backend/backend";
import type { PrmChannel, PrmChannelInput } from "@/backend/types";
import { useT } from "@/i18n";
import { todayKey } from "@/lib/calendarDates";
import { toast } from "@/state/toasts";
import { CALENDAR_COLORS } from "../calendar/format";
import { AssignList } from "./Assign";
import { ChannelGlyph } from "./Prm2Profile";
import { relativeDay } from "./prm";
import { channelName, useChannels, useHandles, usePrm2Actions } from "./usePrm2";

/** Colours to pick for a channel (the calendar palette); none is fine too. */
export const CHANNEL_COLORS = CALENDAR_COLORS;
export const MAX_CHANNELS = 20;

/** Problems of a channel form, or null when it can be saved. */
export function channelProblems(input: PrmChannelInput): { name?: string; link?: string } | null {
  const problems: { name?: string; link?: string } = {};
  if (!input.name.trim()) problems.name = "prm2.channels.problem.name";
  if (input.linkTemplate && !/^https?:\/\/[^\s]+$/i.test(input.linkTemplate))
    problems.link = "prm2.channels.problem.link";
  return Object.keys(problems).length ? problems : null;
}

type Editing = { channel: PrmChannel | null };
type Token = { channel: PrmChannel; token: string | null };

/** The person's own channels with their bridges, and the handles nobody has assigned yet. */
export function ChannelsPage() {
  const { t } = useT();
  const { data: channels = [], isPending } = useChannels();
  const { data: unassigned = [] } = useHandles({ unassigned: true });
  const custom = channels.filter((c) => c.kind === "custom");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [token, setToken] = useState<Token | null>(null);
  const [deleting, setDeleting] = useState<PrmChannel | null>(null);
  const { run } = usePrm2Actions();

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-6">
      <header className="flex flex-wrap items-end gap-3 pt-2 pb-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-title leading-tight font-extrabold tracking-[-0.01em]">{t("prm2.channels.title")}</h1>
          <p className="text-body text-muted">{t("prm2.channels.intro")}</p>
        </div>
        <Button
          variant="primary"
          icon={ICONS.add}
          disabled={custom.length >= MAX_CHANNELS}
          onClick={() => setEditing({ channel: null })}
        >
          {t("prm2.channels.create")}
        </Button>
      </header>

      {isPending ? (
        <p className="p-6 text-center text-meta text-muted">{t("prm.loading")}</p>
      ) : custom.length === 0 ? (
        <p className="rounded-card border border-dashed border-line p-6 text-center text-body text-muted">
          {t("prm2.channels.empty")}
        </p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {custom.map((channel) => (
            <ChannelCard
              key={channel.id}
              channel={channel}
              onEdit={() => setEditing({ channel })}
              onToken={() => setToken({ channel, token: null })}
            />
          ))}
        </ul>
      )}

      <section
        aria-labelledby="prm-assign"
        className="mt-4 flex flex-col gap-3 rounded-card border border-hairline bg-surface p-4"
      >
        <div className="flex items-center gap-2">
          <Icon icon={ICONS.link} className="text-accent-ink" />
          <h2 id="prm-assign" className="flex-1 text-section font-bold">
            {t("prm2.assign.title")}
          </h2>
          {unassigned.length > 0 && (
            <span className="text-meta font-semibold text-accent-ink">
              {t("prm2.assign.count", { count: unassigned.length })}
            </span>
          )}
        </div>
        <p className="text-meta text-muted">{t("prm2.assign.intro")}</p>
        <AssignList />
      </section>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.channel ? t("prm2.channels.edit") : t("prm2.channels.create")}
        width="md"
      >
        {editing && (
          <ChannelForm
            channel={editing.channel}
            onDone={(created) => {
              setEditing(null);
              if (created) setToken(created);
            }}
            onDelete={editing.channel ? () => setDeleting(editing.channel) : undefined}
          />
        )}
      </Dialog>

      <Dialog open={token !== null} onClose={() => setToken(null)} title={t("prm2.token.title")} width="md">
        {token && <TokenPanel key={token.channel.id} initial={token} />}
      </Dialog>

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        tone="warning"
        title={deleting ? t("prm2.channels.deleteTitle", { name: deleting.name }) : ""}
        width="sm"
      >
        {deleting && (
          <div className="flex flex-col gap-4 px-6 pb-6">
            <p className="text-body">{t("prm2.channels.deleteBody")}</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeleting(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="danger"
                autoFocus
                onClick={() => {
                  const channel = deleting;
                  setDeleting(null);
                  setEditing(null);
                  void run(() => backend().deletePrmChannel(channel.id), "prm2.toast.channelDeleted", {
                    name: channel.name,
                  });
                }}
              >
                {t("prm2.channels.delete")}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function BridgeState({ channel }: { channel: PrmChannel }) {
  const { t } = useT();
  const state = channel.bridge.state;
  if (!state) return <Tag tone="neutral">{t("prm2.bridge.none")}</Tag>;
  const tone = state === "ok" ? "success" : state === "needsLogin" ? "warning" : "danger";
  return <Tag tone={tone}>{t(`prm2.bridge.${state}`)}</Tag>;
}

function ChannelCard({ channel, onEdit, onToken }: { channel: PrmChannel; onEdit: () => void; onToken: () => void }) {
  const { t, i18n } = useT();
  const { data: handles = [] } = useHandles({ channelId: channel.id });
  const people = new Set(handles.map((h) => h.contactId).filter(Boolean)).size;
  const open = handles.filter((h) => h.contactId === null && !h.ignored).length;
  const seen = channel.bridge.seenAt ? relativeDay(channel.bridge.seenAt, todayKey(), i18n.language) : null;
  return (
    <li className="flex flex-col gap-3 rounded-card border border-hairline bg-surface p-4">
      <div className="flex items-start gap-3">
        <span
          className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-canvas"
          style={
            channel.color ? { backgroundColor: `color-mix(in srgb, ${channel.color} 14%, transparent)` } : undefined
          }
        >
          <ChannelGlyph channel={channel} size="md" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-body font-bold">{channelName(channel)}</h2>
          <p className="text-meta text-muted">
            {[channel.bridge.name, seen, channel.bridge.detail].filter(Boolean).join(" · ") || t("prm2.bridge.noneYet")}
          </p>
        </div>
        <BridgeState channel={channel} />
      </div>
      <dl className="flex gap-6">
        <div>
          <dt className="text-meta text-muted">{t("prm2.channels.people")}</dt>
          <dd className="text-section font-extrabold tabular-nums">{people}</dd>
        </div>
        <div>
          <dt className="text-meta text-muted">{t("prm2.channels.toAssign")}</dt>
          <dd className="text-section font-extrabold tabular-nums">{open}</dd>
        </div>
      </dl>
      {!channel.storeText && <p className="text-meta text-muted">{t("prm2.channels.signalsOnly")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={ICONS.passkey} onClick={onToken}>
          {t("prm2.token.button")}
        </Button>
        <Button size="sm" variant="secondary" icon={ICONS.settings} onClick={onEdit}>
          {t("prm2.channels.settings")}
        </Button>
      </div>
    </li>
  );
}

/** Name, symbol, colour, link and whether text is kept; delete at the bottom. */
function ChannelForm({
  channel,
  onDone,
  onDelete,
}: {
  channel: PrmChannel | null;
  onDone: (created?: Token) => void;
  onDelete?: () => void;
}) {
  const { t } = useT();
  const { run } = usePrm2Actions();
  const [input, setInput] = useState<PrmChannelInput>({
    name: channel?.name ?? "",
    icon: channel?.icon || "message",
    color: channel?.color ?? CHANNEL_COLORS[0]!,
    linkTemplate: channel?.linkTemplate ?? "",
    storeText: channel?.storeText ?? true,
  });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const problems = channelProblems(input);
  const set = (patch: Partial<PrmChannelInput>) => setInput({ ...input, ...patch });

  const save = async () => {
    setTried(true);
    if (problems) return;
    setBusy(true);
    const clean = { ...input, name: input.name.trim(), linkTemplate: input.linkTemplate?.trim() || null };
    let created: Token | undefined;
    const ok = await run(
      async () => {
        if (channel) await backend().updatePrmChannel(channel.id, clean);
        else created = await backend().createPrmChannel(clean);
      },
      channel ? "prm2.toast.channelSaved" : "prm2.toast.channelCreated",
      { name: clean.name },
    );
    setBusy(false);
    if (ok) onDone(created);
  };

  return (
    <form
      className="flex flex-col gap-4 px-6 pb-6"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Field label={t("prm2.channels.name")} error={tried && problems?.name ? t(problems.name) : undefined}>
        {(id, describedBy) => (
          <TextInput
            id={id}
            aria-describedby={describedBy}
            autoFocus
            maxLength={60}
            value={input.name}
            placeholder={t("prm2.channels.namePlaceholder")}
            onChange={(event) => set({ name: event.target.value })}
          />
        )}
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-meta font-semibold">{t("prm2.channels.icon")}</legend>
        <div className="flex flex-wrap gap-1.5">
          {CHANNEL_ICON_KEYS.map((key) => (
            <label
              key={key}
              title={t(`prm2.icon.${key}`)}
              className={clsx(
                "flex size-10 cursor-pointer items-center justify-center rounded-xl border has-[:focus-visible]:shadow-focus",
                input.icon === key ? "border-accent bg-accent-tint text-accent-ink" : "border-line hover:bg-canvas",
              )}
            >
              <input
                type="radio"
                name="channel-icon"
                value={key}
                checked={input.icon === key}
                onChange={() => set({ icon: key })}
                className="sr-only"
              />
              <Icon icon={channelIcon(key)} size="md" />
              <span className="sr-only">{t(`prm2.icon.${key}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1.5 text-meta font-semibold">{t("prm2.channels.color")}</legend>
        <div className="flex flex-wrap gap-2">
          {CHANNEL_COLORS.map((color, index) => (
            <label
              key={color}
              className={clsx(
                "flex size-9 cursor-pointer items-center justify-center rounded-full border-2 has-[:focus-visible]:shadow-focus",
                input.color === color ? "border-ink" : "border-transparent",
              )}
            >
              <input
                type="radio"
                name="channel-color"
                value={color}
                checked={input.color === color}
                onChange={() => set({ color })}
                className="sr-only"
              />
              <span className="size-6 rounded-full" style={{ backgroundColor: color }} aria-hidden />
              <span className="sr-only">{t("prm2.channels.colorN", { n: index + 1 })}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field
        label={t("prm2.channels.link")}
        hint={t("prm2.channels.linkHint")}
        error={tried && problems?.link ? t(problems.link) : undefined}
      >
        {(id, describedBy) => (
          <TextInput
            id={id}
            aria-describedby={describedBy}
            type="url"
            inputMode="url"
            maxLength={500}
            value={input.linkTemplate ?? ""}
            placeholder="https://chat.example/{handle}"
            onChange={(event) => set({ linkTemplate: event.target.value })}
          />
        )}
      </Field>
      <Toggle
        checked={input.storeText}
        onChange={(storeText) => set({ storeText })}
        label={t("prm2.channels.storeText")}
        description={t("prm2.channels.storeTextHint")}
      />
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {onDelete && (
          <Button variant="danger" icon={ICONS.delete} onClick={onDelete}>
            {t("prm2.channels.delete")}
          </Button>
        )}
        <span className="flex-1" />
        <Button variant="ghost" onClick={() => onDone()}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" busy={busy}>
          {channel ? t("common.save") : t("prm2.channels.createShort")}
        </Button>
      </div>
    </form>
  );
}

/** The bridge token: shown once after creating or rotating, never again. */
function TokenPanel({ initial }: { initial: Token }) {
  const { t } = useT();
  const [token, setToken] = useState(initial.token);
  const [busy, setBusy] = useState(false);
  const rotate = async () => {
    setBusy(true);
    try {
      setToken(await backend().rotatePrmToken(initial.channel.id));
    } catch (error) {
      toast(t("contacts.toast.failed", { reason: error instanceof Error ? error.message : String(error) }), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4 px-6 pb-6">
      <p className="text-body">{t("prm2.token.intro", { name: initial.channel.name })}</p>
      {token ? (
        <>
          <SecretField
            value={token}
            label={t("prm2.token.label")}
            clipboard={{ write: (text) => navigator.clipboard.writeText(text) }}
            onCopied={() => toast(t("prm2.token.copied"), "success")}
          />
          <p className="text-meta font-semibold text-warning-ink">{t("prm2.token.once")}</p>
        </>
      ) : (
        <p className="text-meta text-muted">
          {initial.channel.bridge.hasToken ? t("prm2.token.hidden") : t("prm2.token.missing")}
        </p>
      )}
      <p className="text-meta text-muted">{t("prm2.token.warning")}</p>
      <div className="flex justify-end">
        <Button
          variant={token ? "secondary" : "primary"}
          icon={ICONS.refresh}
          busy={busy}
          onClick={() => void rotate()}
        >
          {initial.channel.bridge.hasToken || token ? t("prm2.token.rotate") : t("prm2.token.make")}
        </Button>
      </div>
    </div>
  );
}
