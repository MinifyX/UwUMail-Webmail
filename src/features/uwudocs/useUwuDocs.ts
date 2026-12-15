import { useQuery } from "@tanstack/react-query";
import { backend } from "@/backend/backend";
import { JmapMethodError } from "@/backend/jmap/client";
import type { UwuDocsTarget } from "@/backend/types";
import { translate } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";

/** The link to UwUDocs; null where the server can't file there. */
export function useUwuDocs() {
  return useQuery({ queryKey: queryKeys.uwudocs, queryFn: () => backend().uwudocs() });
}

/** The server's own words (it explains what went wrong), else a general sorry. */
export function uwudocsErrorText(error: unknown): string {
  return error instanceof JmapMethodError && error.description ? error.description : translate("uwudocs.error");
}

/** Files a mail or an attachment and says how it went. */
export async function fileInUwuDocs(target: UwuDocsTarget): Promise<void> {
  try {
    await backend().sendToUwuDocs(target);
    toast(translate("uwudocs.filed"), "success");
  } catch (error) {
    toast(translate("uwudocs.failed", { reason: uwudocsErrorText(error) }), "error");
  }
}
