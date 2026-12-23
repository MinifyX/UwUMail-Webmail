import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Icon,
  IconButton,
  ICONS,
  Pill,
  Tag,
  TextArea,
  TextInput,
  Toggle,
  UploadButton,
} from "@uwusuite/design";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { backend } from "@/backend/backend";
import type { JournalEntry } from "@/backend/types";
import { NyuScene } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { addDays, todayKey } from "@/lib/calendarDates";
import { queryKeys } from "@/lib/queries";
import { SPACE_LIST_LIMIT } from "@/lib/space";
import { toast } from "@/state/toasts";
import { formatDayLong } from "../calendar/format";
import { LinksField } from "./Links";
import { useSpaceUi } from "./state";
import { reviewYears } from "./YearReview";
import { spaceErrorText, useJournal, useSpaceActions, useSpaceSetting, useSpaceSupport } from "./useSpace";

/** One entry per day: the day picked on top, the earlier ones below. */
export function JournalView() {
  const { t } = useT();
  const date = useSpaceUi((s) => s.journalDate);
  const setDate = (journalDate: string) => useSpaceUi.setState({ journalDate });
  const {
    data: day,
    isPending,
    isPlaceholderData,
  } = useJournal({ after: date, before: addDays(date, 1), review: false });
  const { data: entries = [] } = useJournal({});
  const entry = day?.find((item) => item.date === date) ?? null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <IconButton
          icon={ICONS.previous}
          label={t("space.journal.previous")}
          onClick={() => setDate(addDays(date, -1))}
        />
        <IconButton icon={ICONS.next} label={t("space.journal.next")} onClick={() => setDate(addDays(date, 1))} />
        <TextInput
          type="date"
          value={date}
          aria-label={t("space.journal.date")}
          onChange={(event) => event.target.value && setDate(event.target.value)}
          className="w-auto"
        />
        {date !== todayKey() && (
          <Button size="sm" variant="ghost" onClick={() => setDate(todayKey())}>
            {t("common.today")}
          </Button>
        )}
      </div>
      {isPending || isPlaceholderData ? (
        <p className="text-meta text-muted" aria-live="polite">
          {t("space.loading")}
        </p>
      ) : (
        <EntryEditor key={date} date={date} entry={entry} />
      )}
      <section aria-labelledby="space-journal-earlier" className="flex flex-col gap-2">
        <h2 id="space-journal-earlier" className="text-caption font-bold tracking-wide text-muted uppercase">
          {t("space.journal.earlier")}
        </h2>
        {entries.length === 0 ? (
          <EmptyState compact art={<NyuScene name="welcome" />} title={t("space.journal.empty")} />
        ) : (
          <ul className="flex flex-col gap-0.5">
            {entries.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={item.date === date && !item.review ? "true" : undefined}
                  onClick={() =>
                    item.review
                      ? useSpaceUi.setState({ view: "yearReview", yearReviewId: item.id })
                      : setDate(item.date)
                  }
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left",
                    item.date === date && !item.review ? "bg-accent-tint text-accent-ink" : "hover:bg-accent-tint/50",
                  )}
                >
                  <span className="w-40 shrink-0 text-meta font-semibold">{formatDayLong(item.date)}</span>
                  {item.review && (
                    <Tag tone="pink" className="shrink-0">
                      {t("space.yearReview.badge")}
                    </Tag>
                  )}
                  {item.mood !== null && (
                    <span className="shrink-0" role="img" aria-label={t(`space.journal.moods.${item.mood}`)}>
                      {MOODS[item.mood - 1]}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-body">
                    {item.review ? t("space.yearReview.titleFor", { years: reviewYears(item.review) }) : item.text}
                  </span>
                  {item.private && (
                    <Icon
                      icon={ICONS.locked}
                      size="sm"
                      className="shrink-0 text-muted"
                      aria-label={t("space.journal.private")}
                    />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        {entries.length >= SPACE_LIST_LIMIT && (
          <p className="text-meta text-muted">{t("space.limitReached", { count: SPACE_LIST_LIMIT })}</p>
        )}
      </section>
    </div>
  );
}

/** The moods 1 (bad) to 5 (great), as they show. */
export const MOODS = ["😞", "😕", "😐", "🙂", "😄"];

type Draft = Pick<JournalEntry, "text" | "private" | "mood" | "photos" | "links">;
const draftOf = (entry: JournalEntry | null): Draft => ({
  text: entry?.text ?? "",
  private: entry?.private ?? false,
  mood: entry?.mood ?? null,
  photos: entry?.photos ?? [],
  links: entry?.links ?? [],
});
const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

/** The prompt of the day, unless the person switched prompts off. */
export function usePrompt(date: string, wanted: boolean) {
  const { i18n } = useT();
  return useQuery({
    queryKey: [...queryKeys.space, "prompt", date, i18n.language],
    queryFn: () => backend().spacePrompt(date, i18n.language),
    enabled: wanted,
    staleTime: Infinity,
  });
}

/**
 * The day's entry: text, mood, photos, links and the private switch. A newer version from the
 * server (another device, a push) only replaces the draft while nothing is changed; leaving the
 * day with unsaved changes saves them.
 */
function EntryEditor({ date, entry }: { date: string; entry: JournalEntry | null }) {
  const { t } = useT();
  const actions = useSpaceActions();
  const { data: support } = useSpaceSupport();
  const moodOn = useSpaceSetting("space.journal.mood") === true;
  const photosOn = useSpaceSetting("space.journal.photos") === true && (support?.maxPhotos ?? 0) > 0;
  const promptsOn = useSpaceSetting("space.journal.prompts");
  // An entry that answers a prompt keeps it; only a new one asks for the day's.
  const { data: dayPrompt } = usePrompt(date, entry === null && promptsOn !== undefined && promptsOn !== "off");
  const prompt = entry?.prompt ?? dayPrompt ?? null;
  const [base, setBase] = useState(entry);
  const [draft, setDraft] = useState(() => draftOf(entry));
  const [busy, setBusy] = useState(false);
  const change = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  // The draft last saved: the server's version after it wins even where it differs (new photos
  // come back with the server's ids), unless something was changed since.
  const [saved, setSaved] = useState<Draft | null>(null);
  const changed = !sameDraft(draft, draftOf(base));
  if (
    (entry?.id !== base?.id || entry?.updatedAt !== base?.updatedAt) &&
    (!changed || sameDraft(draft, draftOf(entry)) || (saved !== null && sameDraft(draft, saved)))
  ) {
    setSaved(null);
    setBase(entry);
    setDraft(draftOf(entry));
  }
  const save = async () => {
    setBusy(true);
    const sent = draft;
    const id = await actions.saveJournal(entry?.id ?? null, {
      date,
      ...sent,
      // The prompt it was written to, as shown; an entry without text answers none.
      prompt: sent.text.trim() ? prompt : (entry?.prompt ?? null),
    });
    if (id !== undefined) setSaved(sent);
    setBusy(false);
    if (id !== undefined) toast(t("space.journal.saved"), "success");
  };
  // The latest unsaved state, for saving it when the editor goes (another day, another view).
  const pending = useRef<(() => void) | null>(null);
  const empty = !draft.text.trim() && draft.mood === null && draft.photos.length === 0 && draft.links.length === 0;
  const unsaved = changed && (entry !== null || !empty);
  useEffect(() => {
    pending.current = unsaved ? () => void save() : null;
  });
  useEffect(() => () => pending.current?.(), []);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {moodOn && <MoodPicker value={draft.mood} onChange={(mood) => change({ mood })} />}
      {prompt && (
        <p className="rounded-card bg-accent-tint px-3 py-2 text-body text-accent-ink">
          <span className="font-semibold">{t("space.journal.prompt")}</span> {prompt}
        </p>
      )}
      <Field label={formatDayLong(date)}>
        {(fieldId) => (
          <TextArea
            id={fieldId}
            rows={8}
            maxLength={support?.maxTextChars}
            value={draft.text}
            placeholder={t("space.journal.placeholder")}
            onChange={(event) => change({ text: event.target.value })}
            className="min-h-44 resize-y py-2.5"
          />
        )}
      </Field>
      {photosOn && support && (
        <Photos
          photos={draft.photos}
          max={support.maxPhotos}
          maxBytes={support.maxPhotoBytes}
          onChange={(photos) => change({ photos })}
        />
      )}
      <LinksField links={draft.links} onChange={(links) => change({ links })} />
      <Toggle
        label={t("space.journal.private")}
        description={t("space.journal.privateHint")}
        checked={draft.private}
        onChange={(isPrivate) => change({ private: isPrivate })}
      />
      <div className="flex justify-end gap-2">
        {entry && (
          <Button
            variant="ghost"
            icon={ICONS.delete}
            className="mr-auto text-danger"
            onClick={() => void actions.removeJournal(entry)}
          >
            {t("space.journal.delete")}
          </Button>
        )}
        <Button variant="primary" type="submit" busy={busy} disabled={!changed || (!entry && empty)}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}

/** Five moods to pick one of; the picked one again takes it off. */
export function MoodPicker({
  value,
  onChange,
  labelAbove = false,
}: {
  value: number | null;
  onChange: (mood: number | null) => void;
  /** In a narrow card: the label on its own line, so all five fit in one row. */
  labelAbove?: boolean;
}) {
  const { t } = useT();
  return (
    <div role="group" aria-label={t("space.journal.mood")} className="flex flex-wrap items-center gap-1.5">
      <span className={clsx("mr-1 text-meta font-semibold", labelAbove && "basis-full")}>
        {t("space.journal.mood")}
      </span>
      {MOODS.map((emoji, index) => (
        <Pill
          key={emoji}
          active={value === index + 1}
          aria-pressed={value === index + 1}
          aria-label={t(`space.journal.moods.${index + 1}`)}
          title={t(`space.journal.moods.${index + 1}`)}
          onClick={() => onChange(value === index + 1 ? null : index + 1)}
          className="text-lg"
        >
          {emoji}
        </Pill>
      ))}
    </div>
  );
}

/**
 * The entry's photos: each opens full size and can be taken off; new ones are uploaded at once and
 * become the entry's when it is saved.
 */
function Photos({
  photos,
  max,
  maxBytes,
  onChange,
}: {
  photos: string[];
  max: number;
  maxBytes: number;
  onChange: (photos: string[]) => void;
}) {
  const { t } = useT();
  const [uploading, setUploading] = useState(false);
  // Uploads not saved yet show from the device; the server's copy only exists after the save.
  const [local, setLocal] = useState<Record<string, string>>({});
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const [viewing, setViewing] = useState<string | null>(null);
  const add = async (files: File[]) => {
    const room = max - photos.length;
    const fitting = files.filter((file) => file.type.startsWith("image/") && file.size <= maxBytes).slice(0, room);
    if (fitting.length < files.length)
      toast(t("space.journal.photoSkipped", { mb: Math.round(maxBytes / 1048576), count: max }), "error");
    if (fitting.length === 0) return;
    setUploading(true);
    const added: string[] = [];
    const made: Record<string, string> = {};
    for (const file of fitting) {
      try {
        const id = await backend().uploadSpacePhoto(file);
        added.push(id);
        made[id] = URL.createObjectURL(file);
      } catch (error) {
        toast(spaceErrorText(error), "error");
      }
    }
    setUploading(false);
    urls.current.push(...Object.values(made));
    setLocal((current) => ({ ...current, ...made }));
    if (added.length > 0) onChange([...photos, ...added]);
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="text-meta font-semibold">{t("space.journal.photos")}</span>
      {photos.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2">
          {photos.map((id, index) => {
            const url = local[id] ?? backend().spacePhotoUrl(id);
            return (
              <li key={id} className="relative aspect-square overflow-hidden rounded-xl bg-accent-tint">
                {/* In the app: the server sends blobs as downloads. */}
                <button
                  type="button"
                  className="size-full"
                  aria-label={t("space.journal.photoOpen", { n: index + 1 })}
                  onClick={() => setViewing(url)}
                >
                  <img src={url} alt="" loading="lazy" className="size-full object-cover" />
                </button>
                <IconButton
                  size="sm"
                  icon={ICONS.close}
                  label={t("space.journal.photoRemove", { n: index + 1 })}
                  onClick={() => onChange(photos.filter((other) => other !== id))}
                  className="absolute top-1 right-1 bg-surface/90"
                />
              </li>
            );
          })}
        </ul>
      )}
      {photos.length < max && (
        <UploadButton
          onFiles={(files) => void add(files)}
          status={uploading ? "uploading" : "idle"}
          accept="image/*"
          multiple
          label={t("space.journal.photoAdd")}
          className="self-start"
        />
      )}
      {viewing && (
        <Dialog open onClose={() => setViewing(null)} title={t("space.journal.photos")} width="lg">
          <img src={viewing} alt="" className="mx-auto max-h-[75vh] w-auto px-6 pb-5" />
        </Dialog>
      )}
    </div>
  );
}
