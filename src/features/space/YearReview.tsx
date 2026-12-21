import { Button, Dialog, EmptyState, Hint, ICONS, Pill, Spinner, StatTile, Tag } from "@uwusuite/design";
import { useState } from "react";
import type { JournalEntry, YearReview } from "@/backend/types";
import { NyuScene } from "@/components/nyu/scenes";
import { NyuThinking } from "@/components/nyu/NyuThinking";
import { useT } from "@/i18n";
import { formatDayLong } from "../calendar/format";
import { showContact } from "../contacts/state";
import { useContacts } from "../contacts/useContactsData";
import { useSpaceUi } from "./state";
import { useSpaceActions, useSpaceToday, useYearReviews, yearReviewErrorText } from "./useSpace";

/** How many years one review may span (the server's limit) and how far back the picker goes. */
const MAX_YEARS = 5;

type ReviewEntry = JournalEntry & { review: YearReview };

/** "2025, 2026": the years a review is about. */
export const reviewYears = (review: YearReview) => review.years.join(", ");

/** "Rückblick": start one for some years, the earlier ones below; one picked shows on its own. */
export function YearReviewView() {
  const { t } = useT();
  const shownId = useSpaceUi((s) => s.yearReviewId);
  const { data = [], isPending } = useYearReviews();
  const reviews = data.filter((entry): entry is ReviewEntry => entry.review !== null);
  const shown = reviews.find((entry) => entry.id === shownId);
  if (shown) return <ReviewDetail entry={shown} />;
  return (
    <div className="flex flex-col gap-6">
      <Start />
      <section aria-labelledby="space-year-review-earlier" className="flex flex-col gap-2">
        <h2 id="space-year-review-earlier" className="text-caption font-bold tracking-wide text-muted uppercase">
          {t("space.yearReview.earlier")}
        </h2>
        {isPending ? (
          <p className="text-meta text-muted" aria-live="polite">
            {t("space.loading")}
          </p>
        ) : reviews.length === 0 ? (
          <EmptyState compact art={<NyuScene name="welcome" />} title={t("space.yearReview.empty")} />
        ) : (
          <ul className="flex flex-col gap-0.5">
            {reviews.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => useSpaceUi.setState({ yearReviewId: entry.id })}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-accent-tint/50"
                >
                  <span className="min-w-0 flex-1 truncate text-body font-semibold">
                    {t("space.yearReview.titleFor", { years: reviewYears(entry.review) })}
                  </span>
                  {entry.review.pending ? (
                    <Tag>{t("space.yearReview.writing")}</Tag>
                  ) : entry.review.error ? (
                    <Tag tone="danger">{t("space.yearReview.failedTag")}</Tag>
                  ) : null}
                  <span className="shrink-0 text-meta text-muted">{formatDayLong(entry.date)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** The years to pick (this year and the four before it) and the button that starts the review. */
function Start() {
  const { t, i18n } = useT();
  const thisYear = Number(useSpaceToday().slice(0, 4));
  const preset = useSpaceUi((s) => s.yearReviewYears);
  const years = Array.from({ length: MAX_YEARS }, (_, index) => thisYear - index);
  // Only years the picker shows: a link or push may name one outside them.
  const shown = (list: number[] | null) => list?.filter((year) => years.includes(year)) ?? [];
  const [picked, setPicked] = useState<number[]>(() => (shown(preset).length ? shown(preset) : [thisYear]));
  // A new offer from a push picks its year anew.
  const [seen, setSeen] = useState(preset);
  if (preset !== seen) {
    setSeen(preset);
    if (shown(preset).length) setPicked(shown(preset));
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const actions = useSpaceActions();
  const running = useYearReviews().data?.some((entry) => entry.review?.pending) ?? false;
  const toggle = (year: number) =>
    setPicked((current) =>
      current.includes(year) ? current.filter((other) => other !== year) : [...current, year].sort((a, b) => a - b),
    );
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const id = await actions.startYearReview(picked, i18n.language);
      useSpaceUi.setState({ yearReviewId: id, yearReviewYears: null });
    } catch (failure) {
      setError(yearReviewErrorText(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-col gap-3 rounded-card border border-hairline p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body font-semibold">{t("space.yearReview.pick")}</legend>
        <div className="flex flex-wrap gap-1.5">
          {years.map((year) => (
            <Pill
              key={year}
              active={picked.includes(year)}
              aria-pressed={picked.includes(year)}
              onClick={() => toggle(year)}
            >
              {year}
            </Pill>
          ))}
        </div>
      </fieldset>
      <p className="text-meta text-muted">{t("space.yearReview.hint")}</p>
      {error && (
        <Hint tone="danger" role="alert">
          {error}
        </Hint>
      )}
      <Button
        type="submit"
        variant="primary"
        icon={ICONS.ai}
        busy={busy}
        disabled={picked.length === 0 || running}
        className="self-start"
      >
        {error ? t("space.yearReview.retry") : t("space.yearReview.start")}
      </Button>
    </form>
  );
}

/** One review, to read: while it is written, when it failed, or what the AI found. */
function ReviewDetail({ entry }: { entry: ReviewEntry }) {
  const { t, i18n } = useT();
  const { review } = entry;
  const actions = useSpaceActions();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const back = () => useSpaceUi.setState({ yearReviewId: null });
  const retry = async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      const id = await actions.startYearReview(review.years, i18n.language);
      // The failed one is an empty entry: it goes once the new one runs.
      await actions.removeYearReview(entry.id, true);
      useSpaceUi.setState({ yearReviewId: id });
    } catch (failure) {
      setRetryError(yearReviewErrorText(failure));
    } finally {
      setRetrying(false);
    }
  };
  return (
    <article className="flex flex-col gap-6" aria-labelledby="space-year-review-title">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" icon={ICONS.back} onClick={back}>
          {t("space.yearReview.all")}
        </Button>
        {/* While it is written the server's job runs on; deleting then would only waste the quota. */}
        {!review.pending && (
          <Button
            variant="ghost"
            size="sm"
            icon={ICONS.delete}
            className="ml-auto text-danger"
            onClick={() => setConfirming(true)}
          >
            {t("space.yearReview.delete")}
          </Button>
        )}
      </div>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t("space.yearReview.deleteTitle")}
        width="sm"
        tone="warning"
        footer={
          <>
            <Button data-autofocus onClick={() => setConfirming(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirming(false);
                back();
                void actions.removeYearReview(entry.id);
              }}
            >
              {t("space.yearReview.delete")}
            </Button>
          </>
        }
      >
        <p className="px-6 pt-1 pb-5 text-reading">{t("space.yearReview.deleteBody")}</p>
      </Dialog>
      <header className="flex flex-col gap-1">
        <h2 id="space-year-review-title" className="text-title font-extrabold tracking-[-0.01em]">
          {t("space.yearReview.titleFor", { years: reviewYears(review) })}
        </h2>
        <p className="text-meta text-muted">{formatDayLong(entry.date)}</p>
      </header>
      {review.pending ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center" role="status">
          <NyuThinking fallback={<Spinner />} />
          <p className="max-w-prose text-body text-muted">{t("space.yearReview.pending")}</p>
        </div>
      ) : review.error ? (
        <div className="flex flex-col gap-3">
          <Hint tone="danger" role="alert">
            {retryError ?? t(`space.yearReview.error.${review.error}`)}
          </Hint>
          <Button variant="primary" busy={retrying} onClick={() => void retry()} className="self-start">
            {t("space.yearReview.retry")}
          </Button>
        </div>
      ) : (
        <Contents review={review} />
      )}
    </article>
  );
}

/** What the AI wrote, for reading: summary, done per year, themes, people, highlights, the comparison. */
function Contents({ review }: { review: YearReview }) {
  const { t } = useT();
  const { data: contacts = [] } = useContacts();
  const contactOf = (name: string) =>
    contacts.find((contact) => contact.displayName.trim().toLowerCase() === name.trim().toLowerCase());
  const heading = "text-caption font-bold tracking-wide text-muted uppercase";
  return (
    <div className="flex flex-col gap-7">
      {review.summary && <p className="max-w-prose text-body leading-relaxed whitespace-pre-line">{review.summary}</p>}
      {review.counts.length > 0 && (
        <section aria-labelledby="space-year-review-done" className="flex flex-col gap-2">
          <h3 id="space-year-review-done" className={heading}>
            {t("space.yearReview.done")}
          </h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
            {review.counts.map((count) => (
              <StatTile
                key={count.year}
                icon={ICONS.done}
                value={count.done}
                label={t("space.yearReview.doneIn", { year: count.year })}
                note={t("space.yearReview.alsoWrote", { notes: count.notes, entries: count.entries })}
              />
            ))}
          </div>
        </section>
      )}
      {review.themes.length > 0 && (
        <section aria-labelledby="space-year-review-themes" className="flex flex-col gap-2">
          <h3 id="space-year-review-themes" className={heading}>
            {t("space.yearReview.themes")}
          </h3>
          <ul className="flex flex-wrap gap-1.5">
            {review.themes.map((theme, index) => (
              <li key={index}>
                <Tag tone="pink">{theme}</Tag>
              </li>
            ))}
          </ul>
        </section>
      )}
      {review.people.length > 0 && (
        <section aria-labelledby="space-year-review-people" className="flex flex-col gap-2">
          <h3 id="space-year-review-people" className={heading}>
            {t("space.yearReview.people")}
          </h3>
          <ul className="flex flex-wrap gap-1.5">
            {review.people.map((name, index) => {
              const contact = contactOf(name);
              return (
                <li key={index}>
                  {contact ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={ICONS.contact}
                      onClick={() => showContact(contact.id)}
                      aria-label={t("space.yearReview.openContact", { name })}
                    >
                      {name}
                    </Button>
                  ) : (
                    <Tag>{name}</Tag>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {review.highlights.length > 0 && (
        <section aria-labelledby="space-year-review-highlights" className="flex flex-col gap-2">
          <h3 id="space-year-review-highlights" className={heading}>
            {t("space.yearReview.highlights")}
          </h3>
          <ul className="flex max-w-prose list-disc flex-col gap-1.5 pl-5 text-body">
            {review.highlights.map((highlight, index) => (
              <li key={index}>{highlight}</li>
            ))}
          </ul>
        </section>
      )}
      {review.comparison && (
        <section aria-labelledby="space-year-review-comparison" className="flex flex-col gap-2">
          <h3 id="space-year-review-comparison" className={heading}>
            {t("space.yearReview.comparison")}
          </h3>
          <p className="max-w-prose text-body leading-relaxed">{review.comparison}</p>
        </section>
      )}
    </div>
  );
}
