import { Button, Icon, IconButton, ICONS, Menu } from "@uwusuite/design";
import clsx from "clsx";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { NewsSource } from "@/backend/types";
import { useT } from "@/i18n";
import { groupSources, sourceName } from "@/lib/news";
import { useNewsUi, type NewsView } from "./state";
import { useNewsActions, useNewsCollections, useNewsSources, useUnreadNewsCount } from "./useNews";

const same = (a: NewsView, b: NewsView) => a.kind === b.kind && ("id" in a ? a.id : null) === ("id" in b ? b.id : null);

/** Beside the items: add a source, the fixed views, the collections and the sources by folder. */
export function NewsSidebar({ className, onNavigate }: { className?: string; onNavigate?: () => void }) {
  const { t } = useT();
  const { data: sources = [] } = useNewsSources();
  const { data: collections = [] } = useNewsCollections();
  const unread = useUnreadNewsCount();
  const view = useNewsUi((s) => s.view);
  const pick = (next: NewsView) => {
    useNewsUi.getState().setView(next);
    onNavigate?.();
  };
  const entry: Entry = (target, label, icon, extra) => (
    <li className="group relative flex items-center">
      <button
        type="button"
        aria-current={same(view, target) ? "page" : undefined}
        onClick={() => pick(target)}
        className={clsx(
          "flex h-9 min-w-0 flex-1 items-center gap-3 rounded-xl pr-2 pl-3 text-left text-body",
          same(view, target) ? "bg-accent-tint text-accent-ink" : "hover:bg-accent-tint/50",
        )}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
      </button>
      {extra}
    </li>
  );

  return (
    <nav className={clsx("flex h-full flex-col gap-4 px-3 pt-3 pb-3", className)} aria-label={t("news.title")}>
      <Button
        size="lg"
        icon={ICONS.add}
        onClick={() => {
          onNavigate?.();
          useNewsUi.setState({ adding: true });
        }}
        className="w-full"
      >
        {t("news.add")}
      </Button>
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1">
        <ul className="flex flex-col gap-0.5">
          {entry({ kind: "all" }, t("news.view.all"), glyph(ICONS.feed))}
          {entry(
            { kind: "unread" },
            t("news.view.unread"),
            glyph(ICONS.unread),
            unread ? (
              <span className="pointer-events-none absolute right-3 text-caption text-muted tabular-nums">
                {unread}
              </span>
            ) : undefined,
          )}
          {entry({ kind: "starred" }, t("news.view.starred"), glyph(ICONS.favorite))}
        </ul>

        <section aria-labelledby="news-collections" className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between pr-1 pl-3">
            <h2 id="news-collections" className="text-caption font-bold tracking-wide text-muted uppercase">
              {t("news.collections")}
            </h2>
            <IconButton
              icon={ICONS.add}
              size="sm"
              label={t("news.collection.new")}
              onClick={() => useNewsUi.setState({ editingCollection: "new" })}
            />
          </div>
          {collections.length === 0 ? (
            <p className="px-3 text-meta text-muted">{t("news.collection.none")}</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {collections.map((collection) => (
                <CollectionEntry key={collection.id} id={collection.id} name={collection.name} entry={entry} />
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="news-sources" className="flex flex-col gap-0.5">
          <h2 id="news-sources" className="pl-3 text-caption font-bold tracking-wide text-muted uppercase">
            {t("news.sources")}
          </h2>
          {groupSources(sources).map(({ folder, sources: list }) => (
            <ul key={folder ?? ""} className="flex flex-col gap-0.5" aria-label={folder ?? t("news.sources")}>
              {folder && <li className="truncate pt-2 pb-0.5 pl-3 text-meta font-semibold text-muted">{folder}</li>}
              {list.map((source) => (
                <SourceEntry key={source.id} source={source} entry={entry} />
              ))}
            </ul>
          ))}
        </section>
      </div>
    </nav>
  );
}

type Entry = (target: NewsView, label: string, icon: ReactNode, extra?: ReactNode) => ReactNode;

const glyph = (icon: LucideIcon) => <Icon icon={icon} size="md" className="shrink-0 opacity-80" />;

function CollectionEntry({ id, name, entry }: { id: string; name: string; entry: Entry }) {
  const { t } = useT();
  const actions = useNewsActions();
  return entry(
    { kind: "collection", id },
    name,
    glyph(ICONS.collection),
    <Menu
      align="end"
      items={[
        {
          label: t("news.collection.edit"),
          icon: ICONS.edit,
          onSelect: () => useNewsUi.setState({ editingCollection: id }),
        },
        {
          label: t("news.markAllRead"),
          icon: ICONS.done,
          onSelect: () => void actions.markAllRead({ collectionId: id }),
        },
        "separator",
        {
          label: t("news.collection.delete"),
          icon: ICONS.delete,
          danger: true,
          onSelect: () => void actions.removeCollection(id),
        },
      ]}
      trigger={(menu) => <MoreButton menu={menu} label={t("news.actionsFor", { name })} />}
    />,
  );
}

function SourceEntry({ source, entry }: { source: NewsSource; entry: Entry }) {
  const { t } = useT();
  const actions = useNewsActions();
  const name = sourceName(source);
  const icon = source.iconUrl ? (
    <img src={source.iconUrl} alt="" className="size-5 shrink-0 rounded-md object-cover" loading="lazy" />
  ) : (
    glyph(source.kind === "mail" ? ICONS.mail : ICONS.feed)
  );
  return entry(
    { kind: "source", id: source.id },
    name,
    <span className="relative shrink-0">
      {icon}
      {source.lastError && <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-danger" aria-hidden />}
    </span>,
    <>
      {source.lastError && <span className="sr-only">{t("news.source.failing")}</span>}
      <Menu
        align="end"
        items={[
          {
            label: t("news.source.settings"),
            icon: ICONS.settings,
            onSelect: () => useNewsUi.setState({ editingSource: source.id }),
          },
          {
            label: t("news.markAllRead"),
            icon: ICONS.done,
            onSelect: () => void actions.markAllRead({ sourceId: source.id }),
          },
          ...(source.siteUrl
            ? [
                {
                  label: t("news.openSite"),
                  icon: ICONS.openExternal,
                  onSelect: () => window.open(source.siteUrl!, "_blank", "noopener"),
                },
              ]
            : []),
        ]}
        trigger={(menu) => <MoreButton menu={menu} label={t("news.actionsFor", { name })} />}
      />
    </>,
  );
}

function MoreButton({
  menu,
  label,
}: {
  menu: { toggle: () => void; "aria-haspopup": "menu"; "aria-expanded": boolean; "aria-controls": string };
  label: string;
}) {
  return (
    <IconButton
      icon={ICONS.more}
      size="sm"
      label={label}
      onClick={menu.toggle}
      aria-haspopup={menu["aria-haspopup"]}
      aria-expanded={menu["aria-expanded"]}
      aria-controls={menu["aria-controls"]}
      className="absolute top-1/2 right-1 size-7 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
    />
  );
}
