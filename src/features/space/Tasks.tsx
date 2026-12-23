import { Button, Dialog, Field, Icon, IconButton, ICONS, Menu, Select, TextArea, TextInput } from "@uwusuite/design";
import clsx from "clsx";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import type { SpaceBucket, SpaceNote, SpaceTask, SpaceTaskInput } from "@/backend/types";
import { translate, useT } from "@/i18n";
import { clockOf } from "@/lib/calendarDates";
import { dueDay, editPatch, movePatch, nestTasks, SPACE_LIST_LIMIT } from "@/lib/space";
import { toast } from "@/state/toasts";
import { formatDateMedium, formatTime } from "../calendar/format";
import { CaptureBar } from "./CaptureBar";
import { EmptyRow } from "./HomeCard";
import { LinksField } from "./Links";
import { useIsSorting } from "./Sorted";
import { openReview, TASK_VIEWS, useSpaceUi } from "./state";
import { useSpaceActions, useSpaceNotes, useSpaceSupport, useSpaceTasks, useSpaceToday } from "./useSpace";

/** When a reminder rings that has a day and no time, like the server's AI reminders. */
const DEFAULT_ALERT_TIME = "09:00";

/** "Mon, 21 Dec" or "Mon, 21 Dec, 10:30": the due day, with the time when it has one. */
export function formatDue(due: string): string {
  const day = formatDateMedium(dueDay(due)!);
  return due.length > 10 ? `${day}, ${formatTime(due)}` : day;
}

/** A bucket's open tasks, sub-tasks under their list; the inbox with the captured notes above. */
export function TasksView({ bucket }: { bucket: SpaceBucket }) {
  const { t } = useT();
  const query = useSpaceTasks();
  const tasks = useMemo(() => {
    const mine = (query.data ?? []).filter((task) => task.bucket === bucket);
    // Planned by date; the others keep their own order.
    return bucket === "planned" ? mine.sort((a, b) => (a.due ?? "").localeCompare(b.due ?? "")) : mine;
  }, [query.data, bucket]);
  const nodes = useMemo(() => nestTasks(tasks), [tasks]);
  return (
    <div className="flex flex-col gap-5">
      {bucket === "inbox" ? <CaptureBar /> : <AddTask bucket={bucket} />}
      {bucket === "today" && <ReviewButton />}
      {bucket === "inbox" && <CapturedNotes />}
      {query.isError ? (
        <p className="text-body text-muted">{t("space.loadFailed")}</p>
      ) : query.isPending ? (
        <p className="text-meta text-muted" aria-live="polite">
          {t("space.loading")}
        </p>
      ) : nodes.length === 0 ? (
        bucket !== "inbox" && <EmptyRow scene="done" text={t(`space.empty.${bucket}`)} />
      ) : (
        <ul className="flex flex-col gap-0.5" aria-label={t("space.tasks")}>
          {nodes.map(({ task, children }) => (
            <li key={task.id}>
              <TaskRow task={task} />
              {children.length > 0 && (
                <ul className="ml-8 flex flex-col gap-0.5 border-l border-hairline pl-2" aria-label={task.title}>
                  {children.map((child) => (
                    <li key={child.id}>
                      <TaskRow task={child} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {(query.data?.length ?? 0) >= SPACE_LIST_LIMIT && (
        <p className="text-meta text-muted">{t("space.limitReached", { count: SPACE_LIST_LIMIT })}</p>
      )}
    </div>
  );
}

/** Opens today's evening review, also before its push. */
function ReviewButton() {
  const { t } = useT();
  const today = useSpaceToday();
  return (
    <Button size="sm" variant="ghost" icon={ICONS.done} className="self-start" onClick={() => openReview(today)}>
      {t("space.review.open")}
    </Button>
  );
}

/** One field: Enter adds the task to the bucket on screen (planned: due tomorrow). */
function AddTask({ bucket }: { bucket: SpaceBucket }) {
  const { t } = useT();
  const actions = useSpaceActions();
  const { data: support } = useSpaceSupport();
  const today = useSpaceToday();
  const [title, setTitle] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = title.trim();
    if (!text) return;
    setTitle("");
    if ((await actions.saveTask(null, { title: text, ...movePatch({ due: null }, bucket, today) })) === undefined)
      setTitle(text);
  };
  return (
    <form onSubmit={(event) => void submit(event)} className="relative">
      <TextInput
        value={title}
        maxLength={support?.maxTitleChars}
        onChange={(event) => setTitle(event.target.value)}
        placeholder={t("space.task.add")}
        aria-label={t("space.task.add")}
        enterKeyHint="done"
        className="pr-12"
      />
      <IconButton
        type="submit"
        icon={ICONS.add}
        size="sm"
        label={t("space.task.addButton")}
        disabled={!title.trim()}
        className="absolute top-1/2 right-1.5 -translate-y-1/2"
      />
    </form>
  );
}

export function TaskRow({ task }: { task: SpaceTask }) {
  const { t } = useT();
  const actions = useSpaceActions();
  const today = useSpaceToday();
  const overdue = task.due !== null && dueDay(task.due)! < today;
  const move = (bucket: SpaceBucket) => void actions.saveTask(task.id, movePatch(task, bucket, today));
  return (
    <div className="group flex min-h-11 items-center gap-1 rounded-xl pr-1 hover:bg-accent-tint/40">
      <span className="flex size-11 shrink-0 items-center justify-center">
        <input
          type="checkbox"
          checked={task.done}
          aria-label={t("space.task.done", { title: task.title })}
          className="size-5"
          onChange={() => void actions.checkOff(task)}
        />
      </span>
      <button
        type="button"
        onClick={() => useSpaceUi.setState({ editingTask: { id: task.id } })}
        className="flex min-w-0 flex-1 flex-col items-start py-1.5 text-left"
      >
        <span className="w-full truncate text-body">{task.title || t("space.task.untitled")}</span>
        {(task.due || task.notes || task.alert) && (
          <span className="flex w-full gap-2 text-meta text-muted">
            {task.due && <span className={clsx("shrink-0", overdue && "text-danger")}>{formatDue(task.due)}</span>}
            {task.alert && (
              <span className="flex shrink-0 items-center gap-1">
                <Icon icon={ICONS.reminder} size="sm" />
                <span className="sr-only">{t("space.task.alert")}</span>
                {formatDue(task.alert)}
              </span>
            )}
            {task.notes && <span className="truncate">{task.notes}</span>}
          </span>
        )}
      </button>
      <Menu
        align="end"
        items={[
          { heading: t("space.task.moveTo") },
          ...TASK_VIEWS.filter((bucket) => bucket !== task.bucket).map((bucket) => ({
            label: t(`space.view.${bucket}`),
            onSelect: () => move(bucket),
          })),
          "separator" as const,
          ...(task.parentId
            ? []
            : [
                {
                  label: t("space.task.addSub"),
                  icon: ICONS.add,
                  onSelect: () => useSpaceUi.setState({ editingTask: { id: null, parentId: task.id } }),
                },
              ]),
          {
            label: t("space.task.delete"),
            icon: ICONS.delete,
            danger: true,
            onSelect: () => void actions.removeTask(task),
          },
        ]}
        trigger={(menu) => (
          <IconButton
            icon={ICONS.more}
            size="sm"
            label={t("space.actionsFor", { name: task.title })}
            onClick={menu.toggle}
            aria-haspopup={menu["aria-haspopup"]}
            aria-expanded={menu["aria-expanded"]}
            aria-controls={menu["aria-controls"]}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
          />
        )}
      />
    </div>
  );
}

/**
 * What Space/capture stored and nobody sorted yet: the AI sorts it (again), or keep it as a note,
 * make it a task, or drop it.
 */
function CapturedNotes() {
  const { t } = useT();
  const { data: notes = [] } = useSpaceNotes({ state: "inbox" });
  const sorting = useSpaceUi((s) => s.sorting);
  const actions = useSpaceActions();
  if (notes.length === 0) return <EmptyRow scene="inbox" text={t("space.inboxEmpty")} />;
  // A note the AI found nothing in is only sorted again on its own button.
  const unsorted = notes.filter((note) => !sorting[note.id] && note.sortError !== "nothingFound");
  return (
    <section aria-labelledby="space-captured" className="flex flex-col gap-2">
      <div className="flex min-h-9 items-center gap-2">
        <h2 id="space-captured" className="flex-1 text-caption font-bold tracking-wide text-muted uppercase">
          {t("space.capturedHeading")}
        </h2>
        {unsorted.length > 1 && (
          <Button size="sm" variant="ghost" icon={ICONS.ai} onClick={() => void actions.process(unsorted)}>
            {t("space.sortAll")}
          </Button>
        )}
      </div>
      <ul className="flex flex-col gap-2">
        {notes.map((note) => (
          <CapturedNote key={note.id} note={note} />
        ))}
      </ul>
    </section>
  );
}

/**
 * A captured note with what can be done with it. `compact` (a card on Heute): one row, sorting on
 * its button and the rest in a menu.
 */
export function CapturedNote({ note, compact }: { note: SpaceNote; compact?: boolean }) {
  const { t } = useT();
  const actions = useSpaceActions();
  const sorting = useIsSorting(note);
  const status = (
    <p className="text-meta text-muted" aria-live="polite">
      {sorting ? t("space.sorting") : note.sortError ? t(`space.sortError.${note.sortError}`) : null}
    </p>
  );
  if (compact)
    return (
      <li className="flex min-h-11 items-start gap-1 border-t border-hairline py-1.5 first:border-0">
        <div className="flex min-w-0 flex-1 flex-col py-1">
          <p className="line-clamp-2 text-body whitespace-pre-wrap">{note.text}</p>
          {status}
        </div>
        <IconButton
          icon={ICONS.ai}
          size="sm"
          label={t(note.sortError ? "space.sortAgain" : "space.sort")}
          disabled={sorting}
          onClick={() => void actions.process([note])}
        />
        <Menu
          align="end"
          items={[
            { label: t("space.note.toTask"), icon: ICONS.done, onSelect: () => void actions.toTask(note) },
            {
              label: t("space.note.keep"),
              icon: ICONS.note,
              onSelect: () => void actions.saveNote(note.id, { state: "note" }),
            },
            {
              label: t("common.remove"),
              icon: ICONS.delete,
              danger: true,
              onSelect: () => void actions.removeNote(note),
            },
          ]}
          trigger={(menu) => (
            <IconButton
              icon={ICONS.more}
              size="sm"
              label={t("space.actionsFor", { name: note.text.split("\n")[0]! })}
              onClick={menu.toggle}
              aria-haspopup={menu["aria-haspopup"]}
              aria-expanded={menu["aria-expanded"]}
              aria-controls={menu["aria-controls"]}
            />
          )}
        />
      </li>
    );
  return (
    <li className="flex flex-col gap-2 rounded-card border border-hairline bg-surface p-3">
      <p className="text-body whitespace-pre-wrap">{note.text}</p>
      {status}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={ICONS.ai} busy={sorting} onClick={() => void actions.process([note])}>
          {t(note.sortError ? "space.sortAgain" : "space.sort")}
        </Button>
        <Button size="sm" variant="secondary" icon={ICONS.done} onClick={() => void actions.toTask(note)}>
          {t("space.note.toTask")}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={ICONS.note}
          onClick={() => void actions.saveNote(note.id, { state: "note" })}
        >
          {t("space.note.keep")}
        </Button>
        <Button size="sm" variant="ghost" icon={ICONS.delete} onClick={() => void actions.removeNote(note)}>
          {t("common.remove")}
        </Button>
      </div>
    </li>
  );
}

export function TaskEditorDialog() {
  const editing = useSpaceUi((s) => s.editingTask);
  return editing ? (
    <TaskEditor
      key={editing.id ?? "new"}
      id={editing.id}
      parentId={editing.parentId ?? null}
      onClose={() => useSpaceUi.setState({ editingTask: null })}
    />
  ) : null;
}

/** Waits for the task to be loaded, so the form starts with its values. */
function TaskEditor({ id, parentId, onClose }: { id: string | null; parentId: string | null; onClose: () => void }) {
  const { data: tasks } = useSpaceTasks();
  const task = id ? tasks?.find((item) => item.id === id) : undefined;
  // Done, deleted or past the list's limit: a reminder or link to it says so instead of nothing.
  const missing = id !== null && tasks !== undefined && !task;
  useEffect(() => {
    if (!missing) return;
    toast(translate("space.error.notFound"), "error");
    onClose();
  }, [missing, onClose]);
  if (id && !task) return null;
  return <TaskForm task={task} tasks={tasks ?? []} parentId={parentId} onClose={onClose} />;
}

/** Title, notes, due, bucket and list of a task, or a new one. */
function TaskForm({
  task,
  tasks,
  parentId,
  onClose,
}: {
  task: SpaceTask | undefined;
  tasks: SpaceTask[];
  parentId: string | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const { data: support } = useSpaceSupport();
  const actions = useSpaceActions();
  const today = useSpaceToday();
  const id = task?.id ?? null;
  const view = useSpaceUi((s) => s.view);
  const startBucket: SpaceBucket =
    task?.bucket ?? (TASK_VIEWS.includes(view as SpaceBucket) ? (view as SpaceBucket) : "inbox");
  const [title, setTitle] = useState(task?.title ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [date, setDate] = useState(dueDay(task?.due ?? null) ?? "");
  const [time, setTime] = useState(task?.due && task.due.length > 10 ? clockOf(task.due) : "");
  const [bucket, setBucket] = useState<SpaceBucket>(startBucket);
  const [parent, setParent] = useState(task?.parentId ?? parentId ?? "");
  const [alertDate, setAlertDate] = useState(dueDay(task?.alert ?? null) ?? "");
  const [alertTime, setAlertTime] = useState(task?.alert ? clockOf(task.alert) : "");
  const [links, setLinks] = useState(task?.links ?? []);
  const [busy, setBusy] = useState(false);
  const formId = useId();
  const lists = tasks.filter((item) => item.parentId === null && item.id !== id);
  const due = date ? (time ? `${date}T${time}:00` : date) : null;
  // A new task, or one moved to another bucket: the bucket is written so it reads as that one.
  const edit = editPatch(task, due, bucket, today);
  const bucketHint = edit.dropsDate
    ? t("space.task.dateDropped")
    : edit.reads !== bucket
      ? t("space.task.readsAs", { bucket: t(`space.view.${edit.reads}`) })
      : undefined;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    const patch: SpaceTaskInput = { title: title.trim(), notes, parentId: parent || null, ...edit.patch };
    if (JSON.stringify(links) !== JSON.stringify(task?.links ?? [])) patch.links = links;
    // Only a changed reminder is written: writing replaces every alarm a calendar app set.
    const alert = alertDate ? `${alertDate}T${alertTime || DEFAULT_ALERT_TIME}:00` : null;
    if (alert?.slice(0, 16) !== task?.alert?.slice(0, 16)) patch.alert = alert;
    setBusy(true);
    const saved = await actions.saveTask(id, patch);
    setBusy(false);
    if (saved !== undefined) onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(id ? "space.task.edit" : "space.task.new")}
      width="md"
      footer={
        <>
          {task && (
            <Button
              variant="ghost"
              icon={ICONS.delete}
              className="mr-auto text-danger"
              onClick={() => {
                void actions.removeTask(task);
                onClose();
              }}
            >
              {t("space.task.delete")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy} disabled={!title.trim()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-4 px-6 pt-1 pb-5" onSubmit={(e) => void submit(e)}>
        <Field label={t("space.task.title")}>
          {(fieldId) => (
            <TextInput
              id={fieldId}
              autoFocus
              required
              maxLength={support?.maxTitleChars}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>
        <Field label={t("space.task.notes")}>
          {(fieldId) => (
            <TextArea
              id={fieldId}
              rows={3}
              maxLength={support?.maxTextChars}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className="min-h-20 resize-y py-2.5"
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("space.task.due")}>
            {(fieldId) => (
              <TextInput id={fieldId} type="date" value={date} onChange={(event) => setDate(event.target.value)} />
            )}
          </Field>
          <Field label={t("space.task.time")}>
            {(fieldId) => (
              <TextInput
                id={fieldId}
                type="time"
                value={time}
                disabled={!date}
                onChange={(event) => setTime(event.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("space.task.alert")} hint={t("space.task.alertHint")}>
            {(fieldId, describedBy) => (
              <TextInput
                id={fieldId}
                aria-describedby={describedBy}
                type="date"
                value={alertDate}
                onChange={(event) => setAlertDate(event.target.value)}
              />
            )}
          </Field>
          <Field label={t("space.task.alertTime")}>
            {(fieldId) => (
              <TextInput
                id={fieldId}
                type="time"
                value={alertTime}
                disabled={!alertDate}
                placeholder={DEFAULT_ALERT_TIME}
                onChange={(event) => setAlertTime(event.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("space.task.bucket")} hint={bucketHint}>
            {(fieldId, describedBy) => (
              <Select
                id={fieldId}
                aria-describedby={describedBy}
                value={bucket}
                onChange={(event) => setBucket(event.target.value as SpaceBucket)}
              >
                {TASK_VIEWS.map((option) => (
                  <option key={option} value={option}>
                    {t(`space.view.${option}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("space.task.parent")}>
            {(fieldId) => (
              <Select id={fieldId} value={parent} onChange={(event) => setParent(event.target.value)}>
                <option value="">{t("space.task.noParent")}</option>
                {lists.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <LinksField links={links} onChange={setLinks} />
      </form>
    </Dialog>
  );
}
