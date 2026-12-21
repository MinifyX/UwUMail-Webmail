import { Button, Dialog, EmptyState, Icon, ICONS } from "@uwusuite/design";
import { useState } from "react";
import { NyuScene } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { todayIn } from "@/lib/space";
import { useUi } from "@/state/ui";
import { formatDayLong } from "../calendar/format";
import { useSpaceUi } from "./state";
import { TaskRow } from "./Tasks";
import { useDoneTasks, useSpaceActions, useSpaceTasks, useSpaceToday, useSpaceZone } from "./useSpace";

/** "What did you get done today?": the evening review, from its push or the today view. */
export function ReviewDialog() {
  const date = useSpaceUi((s) => s.reviewDate);
  return date ? <Review date={date} onClose={() => useSpaceUi.setState({ reviewDate: null })} /> : null;
}

/**
 * What was ticked off on `date` (in the account's zone) and what is still open in today, with one
 * button that moves the rest to tomorrow. Read live, not from the push: it may be opened later.
 */
function Review({ date, onClose }: { date: string; onClose: () => void }) {
  const { t } = useT();
  const zone = useSpaceZone();
  const today = useSpaceToday();
  const { data: done = [], isPending } = useDoneTasks(true);
  const { data: open = [] } = useSpaceTasks();
  const actions = useSpaceActions();
  const [busy, setBusy] = useState(false);
  const finished = done.filter(
    (task) => task.completedAt && zone !== undefined && todayIn(zone, Date.parse(task.completedAt)) === date,
  );
  // The rest only counts for today: a review of an earlier day has nothing left to move.
  const left = date === today ? open.filter((task) => task.bucket === "today") : [];
  const moveRest = async () => {
    setBusy(true);
    await actions.moveToTomorrow();
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("space.review.title")}
      width="md"
      footer={
        <>
          <Button
            variant="ghost"
            icon={ICONS.notebook}
            className="mr-auto"
            onClick={() => {
              useUi.getState().setSection("space");
              useSpaceUi.setState({ view: "journal", journalDate: date, reviewDate: null });
            }}
          >
            {t("space.planner.writeJournal")}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t("common.close")}
          </Button>
          {left.length > 0 && (
            <Button variant="primary" busy={busy} onClick={() => void moveRest()}>
              {t("space.review.moveRest", { count: left.length })}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5 px-6 pt-1 pb-5">
        <p className="text-meta text-muted">{formatDayLong(date)}</p>
        <section aria-labelledby="space-review-done" className="flex flex-col gap-2">
          <h3 id="space-review-done" className="text-caption font-bold tracking-wide text-muted uppercase">
            {t("space.review.done", { count: finished.length })}
          </h3>
          {isPending || zone === undefined ? (
            <p className="text-meta text-muted" aria-live="polite">
              {t("space.loading")}
            </p>
          ) : finished.length === 0 ? (
            <p className="text-body text-muted">{t("space.review.noneDone")}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {finished.map((task) => (
                <li key={task.id} className="flex items-center gap-2 text-body">
                  <Icon icon={ICONS.done} size="sm" className="shrink-0 text-success" />
                  <span className="min-w-0 truncate">{task.title || t("space.task.untitled")}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {date === today && (
          <section aria-labelledby="space-review-left" className="flex flex-col gap-2">
            <h3 id="space-review-left" className="text-caption font-bold tracking-wide text-muted uppercase">
              {t("space.review.left", { count: left.length })}
            </h3>
            {left.length === 0 ? (
              <EmptyState compact art={<NyuScene name="done" />} title={t("space.review.allDone")} />
            ) : (
              <ul className="flex flex-col gap-0.5">
                {left.map((task) => (
                  <li key={task.id}>
                    <TaskRow task={task} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </Dialog>
  );
}
