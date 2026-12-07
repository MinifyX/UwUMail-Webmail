import { useUi } from "@/state/ui";
import { approvalFromSearch } from "./logic";

/**
 * `?approval=<id>` (or `?approval` for the list): a notification click, or a link, opened the
 * webmail for an approval of an AI assistant. The parameter is spent at once, so a reload or going
 * back doesn't open it again.
 */
export function openApprovalFromAddress(): void {
  const found = approvalFromSearch(window.location.search);
  if (!found) return;
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${found.rest}${window.location.hash}`,
  );
  useUi.getState().openApprovals(found.id);
}
