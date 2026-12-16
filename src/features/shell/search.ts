import { useUi } from "@/state/ui";

/** The search field in the top bar, or above the list on a phone. */
export const SEARCH_INPUT_ID = "uwu-search";
/** The contact search (ContactSearch). */
export const CONTACT_SEARCH_ID = "uwu-contact-search";

/** ⌘K and /: back to the mail if needed, then into the search field. */
export function focusSearch() {
  const ui = useUi.getState();
  // In the contacts, ⌘K finds people (the contact search stays at the top there).
  const contacts = ui.section === "contacts" && document.getElementById(CONTACT_SEARCH_ID) !== null;
  if (ui.section !== "mail" && !contacts) ui.setSection("mail");
  requestAnimationFrame(() => {
    const input = document.getElementById(contacts ? CONTACT_SEARCH_ID : SEARCH_INPUT_ID);
    if (input instanceof HTMLInputElement) {
      input.focus();
      input.select();
    }
  });
}
