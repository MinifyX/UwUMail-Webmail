import { Icon, IconButton, ICONS } from "@uwusuite/design";
import { useT } from "@/i18n";
import { CONTACT_SEARCH_ID } from "../shell/search";
import { useContactsUi } from "./state";

/** The contact search above the list; ⌘K finds it. */
export function ContactSearch() {
  const { t } = useT();
  const search = useContactsUi((s) => s.search);
  const setSearch = useContactsUi((s) => s.setSearch);
  return (
    <div className="relative">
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
        className="h-10 w-full rounded-full border border-transparent bg-canvas pr-10 pl-10 text-body placeholder:text-muted focus:border-accent focus:bg-surface focus:shadow-focus focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {search && (
        <IconButton
          icon={ICONS.close}
          size="sm"
          label={t("list.clearSearch")}
          onClick={() => setSearch("")}
          className="absolute top-1/2 right-1 -translate-y-1/2"
        />
      )}
    </div>
  );
}
