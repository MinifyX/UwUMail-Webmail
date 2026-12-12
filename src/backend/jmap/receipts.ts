/**
 * Receipts („Belege“) over UwUMail's JMAP extension `urn:uwumail:jmap:receipts` (`Receipt/query`,
 * `/get`, `/set`, `/export`). The server reads them from payment and invoice mails; the webmail
 * shows, marks, deletes and exports them. See the server's docs/jmap-receipts.md.
 */

import { BackendError } from "../backend";
import type { JmapSession } from "./client";
import type {
  Receipt,
  ReceiptDocument,
  ReceiptExportFormat,
  ReceiptExportInput,
  ReceiptFilter,
  ReceiptKind,
  ReceiptList,
  ReceiptPatch,
  ReceiptsSupport,
  ShipmentReceipt,
} from "../types";

export const RECEIPTS = "urn:uwumail:jmap:receipts";

/** Receipts one `Receipt/query` returns at most (the server's cap). */
export const RECEIPTS_LIMIT = 500;
/** Pages one list loads at most; beyond it the view says not all receipts are loaded. */
export const RECEIPTS_MAX_PAGES = 10;

const KINDS: readonly ReceiptKind[] = ["payment", "invoice", "refund"];
const FORMATS: readonly ReceiptExportFormat[] = ["csv", "zip"];

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const textOrNull = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const amountOf = (value: unknown): number => (typeof value === "number" && Number.isSafeInteger(value) ? value : 0);
const currencyOf = (value: unknown): string => (typeof value === "string" && /^[A-Z]{3}$/.test(value) ? value : "EUR");
const kindOf = (value: unknown): ReceiptKind =>
  KINDS.includes(value as ReceiptKind) ? (value as ReceiptKind) : "payment";
const positive = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;

/** On when the session names the extension and the own account carries it (the parcel switch is on). */
export function receiptsSupport(
  session: Pick<JmapSession, "capabilities" | "accounts" | "accountId">,
): ReceiptsSupport {
  const account = session.accounts[session.accountId];
  const enabled = RECEIPTS in session.capabilities && !!account && RECEIPTS in account.accountCapabilities;
  const capability = enabled ? account?.accountCapabilities[RECEIPTS] : null;
  const own = isObject(capability) ? capability : {};
  const listed = Array.isArray(own.exportFormats) ? own.exportFormats : FORMATS;
  return {
    enabled,
    graceDays: positive(own.graceDays, 30),
    retentionYears: positive(own.retentionYears, 10),
    exportFormats: FORMATS.filter((format) => listed.includes(format)),
  };
}

function documentOf(value: unknown): ReceiptDocument | null {
  if (!isObject(value) || typeof value.blobId !== "string" || value.blobId === "") return null;
  return {
    emailId: textOrNull(value.emailId),
    blobId: value.blobId,
    name: text(value.name) || "beleg.pdf",
    type: text(value.type) || "application/pdf",
    size: typeof value.size === "number" ? value.size : 0,
  };
}

const ids = (value: unknown): string[] =>
  (Array.isArray(value) ? value : []).filter((id): id is string => typeof id === "string");

/** One `Receipt` as the server sends it; null when it lacks its id or date. */
export function toReceipt(value: unknown): Receipt | null {
  if (!isObject(value) || typeof value.id !== "string") return null;
  const date = text(value.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const updated = text(value.updated) || new Date(0).toISOString();
  return {
    id: value.id,
    kind: kindOf(value.kind),
    amount: amountOf(value.amount),
    currency: currencyOf(value.currency),
    payee: text(value.payee),
    payeeAddress: textOrNull(value.payeeAddress),
    provider: textOrNull(value.provider),
    method: textOrNull(value.method),
    transactionId: textOrNull(value.transactionId),
    orderRef: textOrNull(value.orderRef),
    invoiceRef: textOrNull(value.invoiceRef),
    date,
    business: value.business === true,
    merchantRemembered: value.merchantRemembered === true,
    shipmentId: textOrNull(value.shipmentId),
    emailIds: ids(value.emailIds),
    documents: (Array.isArray(value.documents) ? value.documents : [])
      .map(documentOf)
      .filter((doc): doc is ReceiptDocument => doc !== null),
    trashedAt: textOrNull(value.trashedAt),
    purgeAfter: textOrNull(value.purgeAfter),
    created: text(value.created) || updated,
    updated,
  };
}

/** `Shipment.receipts`; servers without receipts send none, which is an empty list. */
export function toShipmentReceipts(value: unknown): ShipmentReceipt[] {
  return (Array.isArray(value) ? value : []).flatMap((item) =>
    isObject(item) && typeof item.id === "string"
      ? [
          {
            id: item.id,
            kind: kindOf(item.kind),
            amount: amountOf(item.amount),
            currency: currencyOf(item.currency),
            method: textOrNull(item.method),
            invoice: item.invoice === true,
          },
        ]
      : [],
  );
}

/** The filter as the server takes it: only what is set, the search text trimmed. */
export function receiptFilter(filter: ReceiptFilter): Json {
  const out: Json = {};
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined) continue;
    if (key === "text") {
      const trimmed = (value as string).trim();
      if (trimmed) out.text = trimmed;
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** The calls for a list: query (newest first) and get in the same go. */
export function receiptCalls(accountId: string, filter: ReceiptFilter, position = 0): [string, Json, string][] {
  return [
    [
      "Receipt/query",
      {
        accountId,
        filter: receiptFilter(filter),
        sort: [{ property: "date", isAscending: false }],
        position,
        limit: RECEIPTS_LIMIT,
        calculateTotal: true,
      },
      "q",
    ],
    ["Receipt/get", { accountId, "#ids": { resultOf: "q", name: "Receipt/query", path: "/ids" } }, "g"],
  ];
}

/**
 * Loads pages (`position` = ids skipped) until `total` is reached, at most RECEIPTS_MAX_PAGES;
 * `complete` is false when that cap stopped it. `asked` counts ids of the page, even unreadable ones.
 */
export async function pagedReceipts(
  page: (position: number) => Promise<{ receipts: Receipt[]; asked: number; total?: number }>,
): Promise<ReceiptList> {
  const receipts: Receipt[] = [];
  let position = 0;
  for (let n = 0; n < RECEIPTS_MAX_PAGES; n++) {
    const got = await page(position);
    receipts.push(...got.receipts);
    position += got.asked;
    if (got.asked === 0 || typeof got.total !== "number" || position >= got.total) {
      return { receipts, complete: true };
    }
  }
  return { receipts, complete: false };
}

/** The update, with only what the patch names. */
export function receiptUpdate(patch: ReceiptPatch): Json {
  const out: Json = {};
  if (patch.business !== undefined) out.business = patch.business;
  if (patch.merchantRemembered !== undefined) out.merchantRemembered = patch.merchantRemembered;
  if (patch.shipmentId !== undefined) out.shipmentId = patch.shipmentId;
  if (patch.restore) out.restore = true;
  return out;
}

/**
 * Destroy, then ask for it again: a business receipt is still there, in the trash with its
 * `purgeAfter`; any other is gone.
 */
export function receiptDestroyCalls(accountId: string, id: string): [string, Json, string][] {
  return [
    ["Receipt/set", { accountId, destroy: [id] }, "d"],
    ["Receipt/get", { accountId, ids: [id], properties: ["id", "trashedAt", "purgeAfter"] }, "g"],
  ];
}

/** Until when a just deleted receipt waits in the trash; null when it is gone for good. */
export function trashedUntil(response: { list?: unknown }, id: string): string | null {
  const found = (Array.isArray(response.list) ? response.list : []).find(
    (item): item is Json => isObject(item) && item.id === id,
  );
  return found ? textOrNull(found.purgeAfter) : null;
}

/** A refused update or destroy, in the codes the view explains. */
export function receiptSetError(problem: { type: string; description?: string }): BackendError {
  const description = problem.description ?? problem.type;
  if (problem.type === "notFound") return new BackendError("not_found", description);
  if (problem.type === "invalidProperties") return new BackendError("invalid_input", description);
  if (problem.type === "forbidden") return new BackendError("forbidden", description);
  return new BackendError("internal", description);
}

/** `Receipt/export` arguments; `business` only when the export is limited to it. */
export function receiptExportArgs(input: ReceiptExportInput): Json {
  return {
    after: input.after,
    before: input.before,
    format: input.format,
    ...(input.business ? { business: true } : {}),
  };
}

/** The blob `Receipt/export` made; throws when the answer has none. */
export function exportedBlob(response: unknown, format: ReceiptExportFormat) {
  if (!isObject(response) || typeof response.blobId !== "string") {
    throw new BackendError("internal", "The server made no export.");
  }
  return {
    blobId: response.blobId,
    name: text(response.name) || `belege.${format}`,
    type: text(response.type) || (format === "zip" ? "application/zip" : "text/csv"),
  };
}
