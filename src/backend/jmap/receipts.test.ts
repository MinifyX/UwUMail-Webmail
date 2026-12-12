import { describe, expect, it, vi } from "vitest";
import { BackendError } from "../backend";
import {
  exportedBlob,
  RECEIPTS,
  receiptCalls,
  receiptDestroyCalls,
  receiptExportArgs,
  receiptSetError,
  receiptsSupport,
  pagedReceipts,
  receiptUpdate,
  toReceipt,
  toShipmentReceipts,
  trashedUntil,
} from "./receipts";
import type { Receipt } from "../types";
import { toShipment } from "./shipments";

function session(top: boolean, account: boolean, capability: unknown = {}) {
  return {
    accountId: "a1",
    capabilities: top ? { [RECEIPTS]: {} } : {},
    accounts: {
      a1: {
        name: "mini@uwumail.example",
        isPersonal: true,
        isReadOnly: false,
        accountCapabilities: account ? { [RECEIPTS]: capability } : {},
      },
    },
  };
}

describe("JMAP receipts", () => {
  it("is on only with the capability in the session and on the own account", () => {
    expect(receiptsSupport(session(false, false)).enabled).toBe(false);
    expect(receiptsSupport(session(true, false)).enabled).toBe(false);
    expect(receiptsSupport(session(false, true)).enabled).toBe(false);
    expect(receiptsSupport(session(true, true))).toEqual({
      enabled: true,
      graceDays: 30,
      retentionYears: 10,
      exportFormats: ["csv", "zip"],
    });
    const capability = { graceDays: 14, retentionYears: 6, exportFormats: ["zip", "pdf"] };
    expect(receiptsSupport(session(true, true, capability))).toMatchObject({
      graceDays: 14,
      retentionYears: 6,
      exportFormats: ["zip"],
    });
  });

  it("reads a receipt and drops what it can't trust", () => {
    const receipt = toReceipt({
      id: "r12",
      kind: "teleport",
      amount: 26.5,
      currency: "euro",
      payee: "Beispielhandel-Nord",
      date: "2026-12-12",
      business: "yes",
      emailIds: ["e42", 7],
      documents: [{ emailId: "e42", blobId: "B1", name: "Rechnung.pdf", type: "application/pdf", size: 48211 }, {}],
    })!;
    expect(receipt).toMatchObject({
      kind: "payment",
      amount: 0,
      currency: "EUR",
      business: false,
      emailIds: ["e42"],
      trashedAt: null,
    });
    expect(receipt.documents).toHaveLength(1);
    expect(toReceipt({ id: "r1", date: "12.12.2026" })).toBeNull();
    expect(toReceipt({ date: "2026-12-12" })).toBeNull();
  });

  it("reads a parcel's receipts, and none from an older server", () => {
    expect(
      toShipmentReceipts([{ id: "r1", kind: "refund", amount: -1299, currency: "EUR", invoice: true }, 3]),
    ).toEqual([{ id: "r1", kind: "refund", amount: -1299, currency: "EUR", method: null, invoice: true }]);
    expect(toShipment({ id: "s1", updated: "2026-12-12T10:00:00Z" })!.receipts).toEqual([]);
  });

  it("asks for a list newest first, with only the conditions set", () => {
    const [query, get] = receiptCalls("a1", { after: "2026-01-01", before: "2027-01-01", text: "  ", business: true });
    expect(query).toEqual([
      "Receipt/query",
      {
        accountId: "a1",
        filter: { after: "2026-01-01", before: "2027-01-01", business: true },
        sort: [{ property: "date", isAscending: false }],
        position: 0,
        limit: 500,
        calculateTotal: true,
      },
      "q",
    ]);
    expect(get![1]).toEqual({ accountId: "a1", "#ids": { resultOf: "q", name: "Receipt/query", path: "/ids" } });
    expect(receiptCalls("a1", { emailId: "e42", text: " paypal " })[0]![1].filter).toEqual({
      emailId: "e42",
      text: "paypal",
    });
    expect(receiptCalls("a1", { trashed: true })[0]![1].filter).toEqual({ trashed: true });
  });

  it("sends only what an update names", () => {
    expect(receiptUpdate({ business: true })).toEqual({ business: true });
    expect(receiptUpdate({ merchantRemembered: false, shipmentId: null })).toEqual({
      merchantRemembered: false,
      shipmentId: null,
    });
    expect(receiptUpdate({ restore: true })).toEqual({ restore: true });
  });

  it("deletes and asks again, to tell the trash from gone", () => {
    expect(receiptDestroyCalls("a1", "r1")).toEqual([
      ["Receipt/set", { accountId: "a1", destroy: ["r1"] }, "d"],
      ["Receipt/get", { accountId: "a1", ids: ["r1"], properties: ["id", "trashedAt", "purgeAfter"] }, "g"],
    ]);
    expect(trashedUntil({ list: [{ id: "r1", purgeAfter: "2027-01-11T10:00:00Z" }] }, "r1")).toBe(
      "2027-01-11T10:00:00Z",
    );
    expect(trashedUntil({ list: [], notFound: ["r1"] } as { list: unknown[] }, "r1")).toBeNull();
  });

  it("explains a refused delete as forbidden", () => {
    const error = receiptSetError({ type: "forbidden", description: "In the trash until 2027-01-11." });
    expect(error).toBeInstanceOf(BackendError);
    expect(error.code).toBe("forbidden");
    expect(receiptSetError({ type: "notFound" }).code).toBe("not_found");
    expect(receiptSetError({ type: "tooManyChanges" }).code).toBe("internal");
  });

  it("exports with business only when asked, and reads the blob", () => {
    expect(receiptExportArgs({ after: "2026-01-01", before: "2027-01-01", business: true, format: "zip" })).toEqual({
      after: "2026-01-01",
      before: "2027-01-01",
      format: "zip",
      business: true,
    });
    expect(
      receiptExportArgs({ after: "2026-12-01", before: "2027-01-01", business: false, format: "csv" }),
    ).not.toHaveProperty("business");
    expect(exportedBlob({ blobId: "B9", name: "belege-2026.zip", type: "application/zip" }, "zip")).toEqual({
      blobId: "B9",
      name: "belege-2026.zip",
      type: "application/zip",
    });
    expect(exportedBlob({ blobId: "B9" }, "csv")).toMatchObject({ name: "belege.csv", type: "text/csv" });
    expect(() => exportedBlob({}, "csv")).toThrow(BackendError);
  });

  it("keeps a missing mail of a document as null", () => {
    const base = { id: "r1", date: "2026-12-12", documents: [{ blobId: "b1", emailId: null }] };
    expect(toReceipt(base)?.documents[0]?.emailId).toBeNull();
    expect(toReceipt({ ...base, documents: [{ blobId: "b1", emailId: "e1" }] })?.documents[0]?.emailId).toBe("e1");
  });

  describe("paging", () => {
    const one = (id: string) => toReceipt({ id, date: "2026-12-12" }) as Receipt;
    const pages = (total: number) =>
      vi.fn(async (position: number) => {
        const asked = Math.min(500, total - position);
        return { receipts: Array.from({ length: asked }, (_, i) => one(`r${position + i}`)), asked, total };
      });

    it("goes on until the total is reached", async () => {
      const page = pages(1200);
      const list = await pagedReceipts(page);
      expect(page.mock.calls.map(([position]) => position)).toEqual([0, 500, 1000]);
      expect(list.complete).toBe(true);
      expect(list.receipts).toHaveLength(1200);
    });

    it("stops after ten pages and says the list is incomplete", async () => {
      const page = pages(6000);
      const list = await pagedReceipts(page);
      expect(page).toHaveBeenCalledTimes(10);
      expect(list).toMatchObject({ complete: false });
      expect(list.receipts).toHaveLength(5000);
    });

    it("is done with one page when the server sends no total", async () => {
      const page = vi.fn(async () => ({ receipts: [one("r1")], asked: 1 }));
      expect((await pagedReceipts(page)).complete).toBe(true);
      expect(page).toHaveBeenCalledTimes(1);
    });
  });
});
