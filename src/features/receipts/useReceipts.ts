import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDay, RECEIPT_LABELS_DE, type ReceiptLabels } from "@uwusuite/design";
import { backend, BackendError } from "@/backend/backend";
import type { Receipt, ReceiptFilter } from "@/backend/types";
import { i18n, translate, useT } from "@/i18n";
import { queryKeys } from "@/lib/queries";
import { toast } from "@/state/toasts";

/** What the session says about receipts; asked anew whenever the session changes. */
export function useReceiptsSupport() {
  return useQuery({
    queryKey: queryKeys.receiptsAvailable,
    queryFn: () => backend().receiptsSupport(),
    staleTime: Infinity,
  });
}

/** Whether receipts are on; while false, nothing about them shows or is asked for. */
export function useReceiptsAvailable() {
  const { data } = useReceiptsSupport();
  return { data: data?.enabled };
}

export function useReceipts(filter: ReceiptFilter) {
  const { data: available = false } = useReceiptsAvailable();
  return useQuery({
    queryKey: [...queryKeys.receipts, filter],
    queryFn: () => backend().receipts(filter),
    enabled: available,
  });
}

/** The receipt of one mail, for the card above it; null when the mail makes none. */
export function useMailReceipt(emailId: string) {
  const { data: receipts = [], ...rest } = useReceipts({ emailId });
  return { ...rest, data: receipts[0] ?? null };
}

/** What went wrong, in the reader's language. */
export function receiptErrorText(error: unknown): string {
  const code = error instanceof BackendError ? error.code : "internal";
  if (code === "forbidden") return translate("receipts.error.forbidden");
  if (code === "not_found") return translate("receipts.error.notFound");
  if (code === "connection_failed") return translate("shipments.error.connection");
  return translate("shipments.error.generic");
}

/** How deleting asks: a business receipt with the two-step GoBD dialog, any other with one question. */
export const deleteKind = (receipt: Receipt): "business" | "plain" => (receipt.business ? "business" : "plain");

/** Marking, remembering, restoring and deleting, with the toasts and the refresh after each. */
export function useReceiptActions() {
  const client = useQueryClient();
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: queryKeys.receipts });
    // The parcels show their receipts in short.
    await client.invalidateQueries({ queryKey: queryKeys.shipments });
  };
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      await refresh();
      return true;
    } catch (error) {
      toast(receiptErrorText(error), "error");
      return false;
    }
  };
  return {
    setBusiness: (id: string, business: boolean) => run(() => backend().updateReceipt(id, { business })),
    remember: async (receipt: Receipt, on: boolean) => {
      if (!(await run(() => backend().updateReceipt(receipt.id, { merchantRemembered: on })))) return;
      toast(
        translate(on ? "receipts.toast.remembered" : "receipts.toast.forgotten", { payee: receipt.payee }),
        "success",
      );
    },
    restore: async (id: string) => {
      if (await run(() => backend().updateReceipt(id, { restore: true }))) {
        toast(translate("receipts.toast.restored"), "success");
      }
    },
    /** Deletes it; a business receipt goes to the trash and the toast says until when. */
    remove: async (id: string): Promise<boolean> => {
      let until: string | null = null;
      const done = await run(async () => {
        until = await backend().deleteReceipt(id);
      });
      if (!done) return false;
      toast(
        until
          ? translate("receipts.toast.trashed", { date: formatDay(until, i18n.language) })
          : translate("receipts.toast.deleted"),
        "success",
        undefined,
        until ? { action: { label: translate("shipments.undo"), run: () => void restoreQuietly(id) } } : undefined,
      );
      return true;
    },
  };

  async function restoreQuietly(id: string) {
    await run(() => backend().updateReceipt(id, { restore: true }));
  }
}

/** The design components' words in the reader's language. */
export function useReceiptLabels(): ReceiptLabels {
  const { t } = useT();
  return Object.fromEntries(
    Object.keys(RECEIPT_LABELS_DE).map((key) => [key, t(`receipts.labels.${key}`)]),
  ) as unknown as ReceiptLabels;
}
