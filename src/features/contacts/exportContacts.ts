import { backend } from "@/backend/backend";
import { translate } from "@/i18n";
import { offerDownload } from "@/lib/download";
import { errorText } from "@/lib/errorText";
import { cleanFilename } from "@/lib/filename";
import { toast } from "@/state/toasts";

/** Downloads one contact, an address book or (`null`) every contact as a vCard file. */
export async function exportContacts(id: string | null, name: string) {
  try {
    const url = URL.createObjectURL(await backend().exportContacts(id));
    offerDownload(url, cleanFilename(`${name}.vcf`));
    // Later: the browser still reads the file when the click returns.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    toast(translate("contacts.toast.exported"), "success");
  } catch (error) {
    toast(translate("contacts.toast.failed", { reason: errorText(error) }), "error");
  }
}
