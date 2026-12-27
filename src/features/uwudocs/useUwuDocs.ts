import { useQuery } from "@tanstack/react-query";
import { backend } from "@/backend/backend";
import { JmapMethodError } from "@/backend/jmap/client";
import type { FilingKind, UwuDocsTarget } from "@/backend/types";
import { translate } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";

/** The services by their own names, which no language translates. */
export const FILING_NAMES: Record<FilingKind, string> = {
  uwudocs: "UwUDocs",
  paperless: "Paperless-ngx",
  papra: "Papra",
};

/** The link to the document service; null where the server can't file there. */
export function useUwuDocs() {
  return useQuery({ queryKey: queryKeys.uwudocs, queryFn: () => backend().uwudocs() });
}

/** The server's own words (it explains what went wrong), else a general sorry. */
export function uwudocsErrorText(error: unknown): string {
  return error instanceof JmapMethodError && error.description ? error.description : translate("uwudocs.error");
}

/** Files a mail or an attachment and says how it went. */
export async function fileInUwuDocs(kind: FilingKind, target: UwuDocsTarget): Promise<void> {
  const service = FILING_NAMES[kind];
  try {
    await backend().sendToUwuDocs(target);
    toast(translate("uwudocs.filed", { service }), "success");
  } catch (error) {
    if (error instanceof JmapMethodError && error.type === "alreadyFiled") {
      const run = () => void fileInUwuDocs(kind, { ...target, again: true });
      // Refused even when asked for again: the service itself has it and takes no second copy.
      toast(translate("uwudocs.alreadyFiled", { service }), "info", undefined, {
        action: target.again ? undefined : { label: translate("uwudocs.fileAgain"), run },
        duration: 8000,
      });
      return;
    }
    toast(translate("uwudocs.failed", { service, reason: uwudocsErrorText(error) }), "error");
  }
}
