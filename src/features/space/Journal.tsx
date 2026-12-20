import { Button, EmptyState, Field, Icon, IconButton, ICONS, TextArea, TextInput, Toggle } from "@uwusuite/design";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import type { JournalEntry } from "@/backend/types";
import { NyuScene } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { addDays, todayKey } from "@/lib/calendarDates";
import { SPACE_LIST_LIMIT } from "@/lib/space";
import { toast } from "@/state/toasts";
import { formatDayLong } from "../calendar/format";
import { useSpaceUi } from "./state";
import { useJournal, useSpaceActions, useSpaceSupport } from "./useSpace";

/** One entry per day: the day picked on top, the earlier ones below. */
export function JournalView() {
  const { t } = useT();
  const date = useSpaceUi((s) => s.journalDate);
  const setDate = (journalDate: string) => useSpaceUi.setState({ journalDate });
  const { data: day, isPending, isPlaceholderData } = useJournal({ after: date, before: addDays(date, 1) });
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
                  aria-current={item.date === date ? "true" : undefined}
                  onClick={() => setDate(item.date)}
                  className={clsx(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left",
                    item.date === date ? "bg-accent-tint text-accent-ink" : "hover:bg-accent-tint/50",
                  )}
                >
                  <span className="w-40 shrink-0 text-meta font-semibold">{formatDayLong(item.date)}</span>
                  <span className="min-w-0 flex-1 truncate text-body">{item.text}</span>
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

/**
 * The day's entry. A newer version from the server (another device, a push) only replaces the
 * text while nothing is typed; leaving the day with unsaved text saves it.
 */
function EntryEditor({ date, entry }: { date: string; entry: JournalEntry | null }) {
  const { t } = useT();
  const actions = useSpaceActions();
  const { data: support } = useSpaceSupport();
  const [base, setBase] = useState(entry);
  const [text, setText] = useState(entry?.text ?? "");
  const [isPrivate, setPrivate] = useState(entry?.private ?? false);
  const [busy, setBusy] = useState(false);
  const changed = text !== (base?.text ?? "") || isPrivate !== (base?.private ?? false);
  const same = (other: JournalEntry | null) => text === (other?.text ?? "") && isPrivate === (other?.private ?? false);
  if ((entry?.id !== base?.id || entry?.updatedAt !== base?.updatedAt) && (!changed || same(entry))) {
    setBase(entry);
    setText(entry?.text ?? "");
    setPrivate(entry?.private ?? false);
  }
  const save = async () => {
    setBusy(true);
    const saved = await actions.saveJournal(entry?.id ?? null, { date, text, private: isPrivate });
    setBusy(false);
    if (saved !== undefined) toast(t("space.journal.saved"), "success");
  };
  // The latest unsaved state, for saving it when the editor goes (another day, another view).
  const pending = useRef<(() => void) | null>(null);
  const unsaved = changed && (entry !== null || text.trim() !== "");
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
      <Field label={formatDayLong(date)}>
        {(fieldId) => (
          <TextArea
            id={fieldId}
            rows={8}
            maxLength={support?.maxTextChars}
            value={text}
            placeholder={t("space.journal.placeholder")}
            onChange={(event) => setText(event.target.value)}
            className="min-h-44 resize-y py-2.5"
          />
        )}
      </Field>
      <Toggle
        label={t("space.journal.private")}
        description={t("space.journal.privateHint")}
        checked={isPrivate}
        onChange={setPrivate}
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
        <Button variant="primary" type="submit" busy={busy} disabled={!changed || (!entry && !text.trim())}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}
