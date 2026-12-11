import { Button, Dialog, Field, Hint, ICONS, Segmented, TextInput, Toggle } from "@uwusuite/design";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useId, useMemo, useState, type FormEvent } from "react";
import { backend } from "@/backend/backend";
import type { NewsCollection, NewsFeedChoice, NewsMatcher, NewsRules, NewsSource } from "@/backend/types";
import { useT } from "@/i18n";
import { formatFullDate } from "@/lib/format";
import { matchesRules, sourceName, wordList } from "@/lib/news";
import { toast } from "@/state/toasts";
import { showNewsSource, useNewsUi } from "./state";
import { newsErrorText, useNewsActions, useNewsCollections, useNewsItems, useNewsSources } from "./useNews";

/** Every News dialog, so they open from anywhere (the "…" of a mail too). */
export function NewsDialogs() {
  const adding = useNewsUi((s) => s.adding);
  const editingSource = useNewsUi((s) => s.editingSource);
  const editingCollection = useNewsUi((s) => s.editingCollection);
  const fromMail = useNewsUi((s) => s.fromMail);
  return (
    <>
      {adding && <AddSource onClose={() => useNewsUi.setState({ adding: false })} />}
      {editingSource && (
        <SourceSettings id={editingSource} onClose={() => useNewsUi.setState({ editingSource: null })} />
      )}
      {editingCollection && (
        <CollectionEditor id={editingCollection} onClose={() => useNewsUi.setState({ editingCollection: null })} />
      )}
      {fromMail && <FromMail emailId={fromMail} onClose={() => useNewsUi.setState({ fromMail: null })} />}
    </>
  );
}

/** Paste an address; the server finds the feed, and asks which one when a page names several. */
function AddSource({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const actions = useNewsActions();
  const [url, setUrl] = useState("");
  const [folder, setFolder] = useState("");
  const [choices, setChoices] = useState<NewsFeedChoice[] | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const formId = useId();
  const { data: sources = [] } = useNewsSources();
  const folders = [...new Set(sources.map((s) => s.folder).filter((f): f is string => !!f))].sort();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const address = choice ?? url.trim();
    if (!address) {
      setMissing(true);
      return;
    }
    setBusy(true);
    const outcome = await actions.add({ kind: "feed", url: address, folder: folder.trim() || null });
    setBusy(false);
    if (!outcome) return;
    if ("feeds" in outcome) {
      setChoices(outcome.feeds);
      setChoice(outcome.feeds[0]?.url ?? null);
      return;
    }
    toast(t("news.toast.added"), "success");
    onClose();
    showNewsSource(outcome.id);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("news.add")}
      width="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy}>
            {t("news.addButton")}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-4 px-6 pt-1 pb-5" onSubmit={(e) => void submit(e)} noValidate>
        <Field label={t("news.url")} hint={t("news.urlHint")} error={missing ? t("news.urlMissing") : undefined}>
          {(id, describedBy) => (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              aria-invalid={missing || undefined}
              type="url"
              inputMode="url"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="https://blog.example.com"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setMissing(false);
                setChoices(null);
                setChoice(null);
              }}
            />
          )}
        </Field>
        {choices && (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="pb-1 text-body font-semibold">{t("news.pickFeed")}</legend>
            {choices.map((feed) => (
              <label
                key={feed.url}
                className={clsx(
                  "flex cursor-pointer items-start gap-3 rounded-control border px-3 py-2",
                  choice === feed.url ? "border-pink bg-pink-tint/40" : "border-hairline",
                )}
              >
                <input
                  type="radio"
                  name="feed"
                  className="mt-1 accent-pink"
                  checked={choice === feed.url}
                  onChange={() => setChoice(feed.url)}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-body font-medium">{feed.title ?? feed.url}</span>
                  <span className="truncate text-meta text-muted">{feed.url}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <FolderField value={folder} onChange={setFolder} folders={folders} />
      </form>
    </Dialog>
  );
}

function FolderField({
  value,
  onChange,
  folders,
}: {
  value: string;
  onChange: (v: string) => void;
  folders: string[];
}) {
  const { t } = useT();
  const listId = useId();
  return (
    <Field label={t("news.folder")} hint={t("news.folderHint")}>
      {(id, describedBy) => (
        <>
          <TextInput
            id={id}
            aria-describedby={describedBy}
            list={listId}
            maxLength={100}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
          <datalist id={listId}>
            {folders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </>
      )}
    </Field>
  );
}

/** Name, folder, notifications, full text, what went wrong lately, and unsubscribing. */
function SourceSettings({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: sources = [] } = useNewsSources();
  const source = sources.find((s) => s.id === id);
  return source ? <SourceForm source={source} folders={sources} onClose={onClose} /> : null;
}

function SourceForm({
  source,
  folders: all,
  onClose,
}: {
  source: NewsSource;
  folders: NewsSource[];
  onClose: () => void;
}) {
  const { t, i18n } = useT();
  const actions = useNewsActions();
  const [title, setTitle] = useState(source.title ?? "");
  const [folder, setFolder] = useState(source.folder ?? "");
  const [notify, setNotify] = useState(source.notify);
  const [fullText, setFullText] = useState(source.fullText);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const formId = useId();
  const folders = [...new Set(all.map((s) => s.folder).filter((f): f is string => !!f))].sort();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const done = await actions.updateSource(source.id, {
      title: title.trim() || null,
      folder: folder.trim() || null,
      notify,
      ...(source.kind === "feed" ? { fullText } : {}),
    });
    setBusy(false);
    if (done !== undefined) onClose();
  };
  if (removing) {
    return (
      <Dialog
        open
        onClose={() => setRemoving(false)}
        title={t("news.source.removeTitle", { name: sourceName(source) })}
        width="sm"
        footer={
          <>
            <Button variant="ghost" autoFocus onClick={() => setRemoving(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                onClose();
                void actions.removeSource(source.id);
              }}
            >
              {t("news.source.remove")}
            </Button>
          </>
        }
      >
        <p className="px-6 pt-1 pb-5 text-body text-muted">
          {t(source.kind === "mail" ? "news.source.removeMailBody" : "news.source.removeBody")}
        </p>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={sourceName(source)}
      width="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-4 px-6 pt-1 pb-5" onSubmit={(e) => void submit(e)}>
        {source.lastError && (
          <Hint tone="danger">{t("news.source.error", { error: source.lastError, count: source.failures })}</Hint>
        )}
        <p className="text-meta break-all text-muted">
          {source.kind === "mail" && source.matcher
            ? t(`news.matcher.${source.matcher.type}`, { value: source.matcher.value })
            : source.url}
          {source.lastFetchAt && (
            <>
              <br />
              {t("news.source.lastFetch", { date: formatFullDate(source.lastFetchAt, i18n.language) })}
            </>
          )}
        </p>
        <Field label={t("news.name")}>
          {(id) => (
            <TextInput
              id={id}
              value={title}
              maxLength={200}
              placeholder={source.feedTitle ?? ""}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>
        <FolderField value={folder} onChange={setFolder} folders={folders} />
        <Toggle
          checked={notify}
          onChange={setNotify}
          label={t("news.source.notify")}
          description={t("news.source.notifyDesc")}
        />
        {source.kind === "feed" && (
          <Toggle
            checked={fullText}
            onChange={setFullText}
            label={t("news.source.fullText")}
            description={t("news.source.fullTextDesc")}
          />
        )}
        <Button
          variant="ghost"
          icon={ICONS.delete}
          className="self-start text-danger"
          onClick={() => setRemoving(true)}
        >
          {t("news.source.remove")}
        </Button>
      </form>
    </Dialog>
  );
}

const NO_RULES: NewsRules = { any: [], all: [], exclude: [], searchIn: "titleAndContent" };

/** A collection: which sources, which words; the newest items it would take show below as you type. */
function CollectionEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: collections = [], isPending } = useNewsCollections();
  if (isPending) return null;
  const collection = id === "new" ? null : (collections.find((c) => c.id === id) ?? null);
  if (id !== "new" && !collection) return null;
  return <CollectionForm collection={collection} onClose={onClose} />;
}

function CollectionForm({ collection, onClose }: { collection: NewsCollection | null; onClose: () => void }) {
  const { t } = useT();
  const actions = useNewsActions();
  const { data: sources = [] } = useNewsSources();
  const rules = collection?.rules ?? NO_RULES;
  const [name, setName] = useState(collection?.name ?? "");
  const [any, setAny] = useState(rules.any.join(", "));
  const [all, setAll] = useState(rules.all.join(", "));
  const [exclude, setExclude] = useState(rules.exclude.join(", "));
  const [searchIn, setSearchIn] = useState(rules.searchIn);
  const [picked, setPicked] = useState<string[] | null>(collection?.sourceIds ?? null);
  const [notify, setNotify] = useState(collection?.notify ?? false);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const formId = useId();
  const draft: NewsRules = { any: wordList(any), all: wordList(all), exclude: wordList(exclude), searchIn };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setMissing(true);
      return;
    }
    setBusy(true);
    const saved = await actions.saveCollection(collection?.id ?? null, {
      name,
      sourceIds: picked,
      rules: draft,
      notify,
    });
    setBusy(false);
    if (saved === undefined) return;
    onClose();
    useNewsUi.getState().setView({ kind: "collection", id: saved });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={collection ? t("news.collection.edit") : t("news.collection.new")}
      width="md"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-4 px-6 pt-1 pb-5" onSubmit={(e) => void submit(e)} noValidate>
        <Field label={t("news.name")} error={missing ? t("news.collection.nameMissing") : undefined}>
          {(id, describedBy) => (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              aria-invalid={missing || undefined}
              autoFocus
              maxLength={100}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setMissing(false);
              }}
            />
          )}
        </Field>
        <Field label={t("news.collection.any")} hint={t("news.collection.wordsHint")}>
          {(id, describedBy) => (
            <TextInput id={id} aria-describedby={describedBy} value={any} onChange={(e) => setAny(e.target.value)} />
          )}
        </Field>
        <Field label={t("news.collection.all")}>
          {(id) => <TextInput id={id} value={all} onChange={(e) => setAll(e.target.value)} />}
        </Field>
        <Field label={t("news.collection.exclude")}>
          {(id) => <TextInput id={id} value={exclude} onChange={(e) => setExclude(e.target.value)} />}
        </Field>
        <Segmented
          label={t("news.collection.searchIn")}
          value={searchIn}
          onChange={setSearchIn}
          options={[
            { value: "titleAndContent", label: t("news.collection.inTitleAndContent") },
            { value: "title", label: t("news.collection.inTitle") },
          ]}
        />
        <fieldset className="flex flex-col gap-1">
          <legend className="pb-1 text-body font-semibold">{t("news.collection.sources")}</legend>
          <label className="flex items-center gap-2 text-body">
            <input
              type="checkbox"
              className="accent-pink"
              checked={picked === null}
              onChange={(e) => setPicked(e.target.checked ? null : [])}
            />
            {t("news.collection.allSources")}
          </label>
          {picked !== null && (
            <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto pl-6">
              {sources.map((source) => (
                <li key={source.id}>
                  <label className="flex items-center gap-2 text-body">
                    <input
                      type="checkbox"
                      className="accent-pink"
                      checked={picked.includes(source.id)}
                      onChange={(e) =>
                        setPicked(e.target.checked ? [...picked, source.id] : picked.filter((p) => p !== source.id))
                      }
                    />
                    <span className="truncate">{sourceName(source)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
        <Toggle checked={notify} onChange={setNotify} label={t("news.collection.notify")} />
        <Preview rules={draft} sourceIds={picked} />
      </form>
    </Dialog>
  );
}

/** The newest items the rules would take, worked out here on the latest page as you type. */
function Preview({ rules, sourceIds }: { rules: NewsRules; sourceIds: string[] | null }) {
  const { t } = useT();
  const latest = useNewsItems(useMemo(() => ({}), []));
  const items = latest.data?.pages[0]?.items ?? [];
  const hits = items.filter(
    (item) => (sourceIds === null || sourceIds.includes(item.sourceId)) && matchesRules(item, rules),
  );
  return (
    <section aria-live="polite" className="flex flex-col gap-1.5 rounded-card bg-canvas p-3">
      <h3 className="text-meta font-semibold">
        {t("news.collection.preview", { count: hits.length, of: items.length })}
      </h3>
      <ul className="flex flex-col gap-1">
        {hits.slice(0, 5).map((item) => (
          <li key={item.id} className="truncate text-meta text-muted">
            {item.title}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Als News-Quelle": which part of the mail's sender makes the rule; the narrowest comes first. */
function FromMail({ emailId, onClose }: { emailId: string; onClose: () => void }) {
  const { t } = useT();
  const actions = useNewsActions();
  const { data: matchers, isError } = useQuery({
    queryKey: ["newsSuggest", emailId],
    queryFn: () => backend().suggestNewsSources(emailId),
    retry: false,
  });
  const [picked, setPicked] = useState<NewsMatcher | null>(null);
  const [busy, setBusy] = useState(false);
  const choice = picked ?? matchers?.find((m) => !m.sourceId) ?? null;
  const submit = async () => {
    if (!choice) return;
    setBusy(true);
    const outcome = await actions.add({ kind: "mail", matcher: { type: choice.type, value: choice.value } });
    setBusy(false);
    if (!outcome || !("id" in outcome)) return;
    toast(t("news.toast.newsletter"), "success");
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("news.fromMail.title")}
      width="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" busy={busy} disabled={!choice} onClick={() => void submit()}>
            {t("news.addButton")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-6 pt-1 pb-5">
        <p className="text-body text-muted">{t("news.fromMail.body")}</p>
        {isError ? (
          <Hint tone="danger">{newsErrorText(null)}</Hint>
        ) : !matchers ? (
          <p className="text-meta text-muted">{t("news.loading")}</p>
        ) : (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="sr-only">{t("news.fromMail.title")}</legend>
            {matchers.map((m) => (
              <label
                key={`${m.type}:${m.value}`}
                className={clsx(
                  "flex items-start gap-3 rounded-control border px-3 py-2",
                  m.sourceId ? "cursor-default opacity-60" : "cursor-pointer",
                  choice?.type === m.type && choice.value === m.value
                    ? "border-pink bg-pink-tint/40"
                    : "border-hairline",
                )}
              >
                <input
                  type="radio"
                  name="matcher"
                  className="mt-1 accent-pink"
                  disabled={!!m.sourceId}
                  checked={choice?.type === m.type && choice.value === m.value}
                  onChange={() => setPicked(m)}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="text-body font-medium break-all">
                    {t(`news.matcher.${m.type}`, { value: m.value })}
                  </span>
                  {m.sourceId && <span className="text-meta text-muted">{t("news.fromMail.taken")}</span>}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <p className="text-meta text-muted">{t("news.fromMail.hint")}</p>
      </div>
    </Dialog>
  );
}
