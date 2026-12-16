import { Icon, IconButton, ICONS } from "@uwusuite/design";
import clsx from "clsx";
import { useT } from "@/i18n";
import { modKey } from "@/lib/platform";
import { CONTACT_SEARCH_ID } from "../shell/search";
import { useContactsUi } from "./state";

/** The contact search: in the list, or (PRM on) at the top of the contacts on every page; ⌘K finds it. */
export function ContactSearch({ className, shortcut = false }: { className?: string; shortcut?: boolean }) {
  const { t } = useT();
  const search = useContactsUi((s) => s.search);
  const setSearch = useContactsUi((s) => s.setSearch);
  return (
    <div className={clsx("relative", className)}>
      <Icon icon={ICONS.search} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
      <input
        id={CONTACT_SEARCH_ID}
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setSearch("");
            event.currentTarget.blur();
          }
        }}
        placeholder={t("contacts.search")}
        aria-label={t("contacts.search")}
        aria-keyshortcuts={shortcut ? "Meta+K Control+K" : undefined}
        className={clsx(
          // Room for "Ctrl K" so the placeholder never runs into it.
          shortcut ? "pr-20" : "pr-14",
          "h-10 w-full rounded-full border border-transparent bg-canvas pl-10 text-body placeholder:text-muted focus:border-accent focus:bg-surface focus:shadow-focus focus:outline-none [&::-webkit-search-cancel-button]:hidden",
        )}
      />
      {search ? (
        <IconButton
          icon={ICONS.close}
          size="sm"
          label={t("list.clearSearch")}
          onClick={() => setSearch("")}
          className="absolute top-1/2 right-1 -translate-y-1/2"
        />
      ) : (
        shortcut && (
          <kbd
            aria-hidden
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-md border border-line px-1.5 text-caption text-muted pointer-coarse:hidden"
          >
            {modKey === "Ctrl" ? "Ctrl K" : "⌘K"}
          </kbd>
        )
      )}
    </div>
  );
}
