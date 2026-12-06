import { describe, expect, it } from "vitest";
import type { ContactRecord } from "@/backend/types";
import { formFrom, inputFrom } from "./entryForm";
import { allTags, daysOverdue, debtSums, nextOccurrence, overdueContacts, parseAmount } from "./prm";

const contact = (id: string, prm: Partial<NonNullable<ContactRecord["prm"]>> = {}) =>
  ({ id, prm: { archived: false, tags: [], stayInTouchDue: null, ...prm } }) as unknown as ContactRecord;

describe("PRM helpers", () => {
  it("finds the next day of a repeating reminder", () => {
    const today = "2026-03-10";
    expect(nextOccurrence({ date: "2026-03-01", repeat: null }, today)).toBe("2026-03-01");
    expect(nextOccurrence({ date: "2026-03-01", repeat: { frequency: "week", interval: 1 } }, today)).toBe(
      "2026-03-15",
    );
    expect(nextOccurrence({ date: "2026-01-31", repeat: { frequency: "month", interval: 1 } }, today)).toBe(
      "2026-03-31",
    );
    expect(nextOccurrence({ date: "2020-03-10", repeat: { frequency: "year", interval: 1 } }, today)).toBe(
      "2026-03-10",
    );
  });

  it("sums open debts per direction and currency without float errors", () => {
    const debt = (direction: "iOwe" | "owesMe", amount: string, currency = "EUR", settled = false) => ({
      direction,
      amount: { amount, currency },
      settled,
    });
    expect(
      debtSums([
        debt("owesMe", "0.1"),
        debt("owesMe", "0.2"),
        debt("iOwe", "5", "USD"),
        debt("iOwe", "9", "EUR", true),
      ]),
    ).toEqual([
      { direction: "iOwe", currency: "USD", amount: 5 },
      { direction: "owesMe", currency: "EUR", amount: 0.3 },
    ]);
  });

  it("reads amounts as typed", () => {
    expect(parseAmount(" 12,5 ")).toBe("12.5");
    expect(parseAmount("1.23456")).toBeNull();
    expect(parseAmount("-3")).toBeNull();
  });

  it("lists overdue contacts, the most overdue first, without archived ones", () => {
    const today = "2026-03-10";
    const list = overdueContacts(
      [
        contact("late", { stayInTouchDue: "2026-03-09" }),
        contact("later", { stayInTouchDue: "2026-02-01" }),
        contact("ahead", { stayInTouchDue: "2026-04-01" }),
        contact("archived", { stayInTouchDue: "2026-01-01", archived: true }),
      ],
      today,
    );
    expect(list.map((c) => c.id)).toEqual(["later", "late"]);
    expect(daysOverdue("2026-03-09", today)).toBe(1);
    expect(daysOverdue("2026-03-12T00:00:00Z", today)).toBe(-2);
  });

  it("collects tags across contacts, sorted", () => {
    expect(allTags([contact("a", { tags: ["running", "Books"] }), contact("b", { tags: ["Books"] })])).toEqual([
      "Books",
      "running",
    ]);
  });
});

describe("entry form", () => {
  const today = "2026-03-10";
  it("asks for what each kind needs", () => {
    expect(inputFrom("note", formFrom("note", undefined, today, "EUR"), ["c1"]).errors).toEqual({
      text: "prm.error.required",
    });
    expect(inputFrom("relationship", formFrom("relationship", undefined, today, "EUR"), ["c1"]).errors).toEqual({
      name: "prm.error.required",
    });
    const debt = { ...formFrom("debt", undefined, today, "EUR"), amount: "1,2,3", currency: "eu" };
    expect(inputFrom("debt", debt, ["c1"]).errors).toEqual({
      amount: "prm.error.amount",
      currency: "prm.error.currency",
    });
    const gift = { ...formFrom("gift", undefined, today, "EUR"), title: "Book", url: "javascript:alert(1)" };
    expect(inputFrom("gift", gift, ["c1"]).errors).toEqual({ url: "prm.error.url" });
  });

  it("turns a valid form into an entry and back", () => {
    const form = { ...formFrom("debt", undefined, today, "EUR"), amount: "12,50", title: "Pizza" };
    const { input } = inputFrom("debt", form, ["c1"]);
    expect(input).toMatchObject({ kind: "debt", amount: { amount: "12.50", currency: "EUR" }, direction: "owesMe" });
    const reminder = { ...formFrom("reminder", undefined, today, "EUR"), title: "Call", frequency: "year" as const };
    expect(inputFrom("reminder", reminder, ["c1"]).input).toMatchObject({
      date: today,
      repeat: { frequency: "year", interval: 1 },
    });
  });
});
