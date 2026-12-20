import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Icon,
  IconButton,
  ICONS,
  Pill,
  TextArea,
  TextInput,
  Toggle,
} from "@uwusuite/design";
import clsx from "clsx";
import { useId, useMemo, useState, type FormEvent } from "react";
import type { SpaceNote } from "@/backend/types";
import { NyuScene } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { useSpaceUi } from "./state";
import { useSpaceActions, useSpaceNotes, useSpaceSupport } from "./useSpace";

/** The notes: search, a tag to narrow them, pinned ones first. */
export function NotesView() {
  const { t } = useT();
  const search = useSpaceUi((s) => s.noteSearch);
  const tag = useSpaceUi((s) => s.noteTag);
  const { data: all = [] } = useSpaceNotes({ state: "note" });
  const query = useSpaceNotes({ state: "note", text: search.trim() || undefined, tag: tag ?? undefined });
  const tags = useMemo(() => [...new Set(all.flatMap((note) => note.tags))].sort(), [all]);
  const notes = useMemo(
    () => [...(query.data ?? [])].sort((a, b) => Number(b.pinned) - Number(a.pinned)),
    [query.data],
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Icon
            icon={ICONS.search}
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => useSpaceUi.setState({ noteSearch: event.target.value })}
            placeholder={t("space.note.search")}
            aria-label={t("space.note.search")}
            className="h-10 w-full rounded-full border border-transparent bg-canvas pr-4 pl-10 text-body placeholder:text-muted focus:border-accent focus:bg-surface focus:shadow-focus focus:outline-none"
          />
        </div>
        <Button icon={ICONS.add} onClick={() => useSpaceUi.setState({ editingNote: "new" })}>
          {t("space.note.new")}
        </Button>
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("space.note.tags")}>
          <Pill
            active={tag === null}
            aria-pressed={tag === null}
            onClick={() => useSpaceUi.setState({ noteTag: null })}
          >
            {t("space.note.allTags")}
          </Pill>
          {tags.map((name) => (
            <Pill
              key={name}
              active={tag === name}
              aria-pressed={tag === name}
              onClick={() => useSpaceUi.setState({ noteTag: tag === name ? null : name })}
            >
              #{name}
            </Pill>
          ))}
        </div>
      )}
      {query.isError ? (
        <p className="text-body text-muted">{t("space.loadFailed")}</p>
      ) : query.isPending ? (
        <p className="text-meta text-muted" aria-live="polite">
          {t("space.loading")}
        </p>
      ) : notes.length === 0 ? (
        search.trim() || tag ? (
          <EmptyState compact art={<NyuScene name="search" />} title={t("space.note.noMatch")} />
        ) : (
          <EmptyState compact art={<NyuScene name="welcome" />} title={t("space.note.empty")} />
        )
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2" aria-label={t("space.view.notes")}>
          {notes.map((note) => (
            <NoteCard key={note.id} note={note} />
          ))}
        </ul>
      )}
    </div>
  );
}

function NoteCard({ note }: { note: SpaceNote }) {
  const { t } = useT();
  const actions = useSpaceActions();
  return (
    <li className="relative flex flex-col gap-2 rounded-card border border-hairline bg-surface p-3 pr-11">
      <button
        type="button"
        onClick={() => useSpaceUi.setState({ editingNote: note.id })}
        className="line-clamp-6 text-left text-body whitespace-pre-wrap after:absolute after:inset-0 after:rounded-card"
      >
        {note.text}
      </button>
      {note.tags.length > 0 && (
        <p className="flex flex-wrap gap-1.5 text-meta text-muted">
          {note.tags.map((name) => (
            <span key={name}>#{name}</span>
          ))}
        </p>
      )}
      <IconButton
        icon={ICONS.pin}
        size="sm"
        label={t(note.pinned ? "space.note.unpin" : "space.note.pin")}
        aria-pressed={note.pinned}
        onClick={() => void actions.saveNote(note.id, { pinned: !note.pinned })}
        className={clsx("absolute top-2 right-2 z-10", note.pinned ? "text-accent-ink" : "text-muted")}
      />
    </li>
  );
}

export function NoteEditorDialog() {
  const editing = useSpaceUi((s) => s.editingNote);
  return editing ? (
    <NoteEditor
      key={editing}
      id={editing === "new" ? null : editing}
      onClose={() => useSpaceUi.setState({ editingNote: null })}
    />
  ) : null;
}

/** Comma-separated tags, as the server keeps them: trimmed, without "#" and duplicates. */
export const parseTags = (value: string) => [
  ...new Set(
    value
      .split(",")
      .map((tag) => tag.trim().replace(/^#/, ""))
      .filter(Boolean),
  ),
];

function NoteEditor({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useT();
  const actions = useSpaceActions();
  const { data: support } = useSpaceSupport();
  const { data: notes = [] } = useSpaceNotes({ state: "note" });
  const note = id ? notes.find((item) => item.id === id) : undefined;
  const [text, setText] = useState(note?.text ?? "");
  const [tags, setTags] = useState(note?.tags.join(", ") ?? "");
  const [pinned, setPinned] = useState(note?.pinned ?? false);
  const [busy, setBusy] = useState(false);
  const formId = useId();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const saved = await actions.saveNote(id, { state: "note", text, tags: parseTags(tags), pinned });
    setBusy(false);
    if (saved !== undefined) onClose();
  };
  if (id && !note) return null;
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(id ? "space.note.edit" : "space.note.new")}
      width="md"
      footer={
        <>
          {note && (
            <Button
              variant="ghost"
              icon={ICONS.delete}
              className="mr-auto text-danger"
              onClick={() => {
                void actions.removeNote(note);
                onClose();
              }}
            >
              {t("space.note.delete")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy} disabled={!text.trim()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-4 px-6 pt-1 pb-5" onSubmit={(e) => void submit(e)}>
        <Field label={t("space.note.text")}>
          {(fieldId) => (
            <TextArea
              id={fieldId}
              autoFocus
              rows={8}
              maxLength={support?.maxTextChars}
              value={text}
              onChange={(event) => setText(event.target.value)}
              className="min-h-40 resize-y py-2.5"
            />
          )}
        </Field>
        <Field label={t("space.note.tags")} hint={t("space.note.tagsHint")}>
          {(fieldId, describedBy) => (
            <TextInput
              id={fieldId}
              aria-describedby={describedBy}
              value={tags}
              autoComplete="off"
              onChange={(event) => setTags(event.target.value)}
            />
          )}
        </Field>
        <Toggle label={t("space.note.pin")} checked={pinned} onChange={setPinned} />
      </form>
    </Dialog>
  );
}
