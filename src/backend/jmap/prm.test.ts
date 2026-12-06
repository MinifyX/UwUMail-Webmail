import { describe, expect, it } from "vitest";
import type { ContactEntry } from "../types";
import { entryCreate, entryPatch, mailFilter, toContactEntry, toContactMail, vcardFileName } from "./prm";

const base = { id: "e1", contactIds: ["c1"], createdAt: "2026-03-01T10:00:00Z", updatedAt: "2026-03-01T10:00:00Z" };

describe("PRM entries", () => {
  it("reads every kind and falls back for unknown values", () => {
    expect(toContactEntry({ ...base, kind: "note", text: "Hi", pinned: true })).toMatchObject({
      kind: "note",
      text: "Hi",
      pinned: true,
      title: null,
    });
    expect(toContactEntry({ ...base, kind: "relationship", relation: "nemesis", name: "Ari" })).toMatchObject({
      relation: "other",
      relatedContactId: null,
      name: "Ari",
    });
    expect(toContactEntry({ ...base, kind: "pet", species: "dragon" })).toMatchObject({ name: "", species: "other" });
    expect(
      toContactEntry({ ...base, kind: "reminder", date: "2026-04-01", repeat: { frequency: "day", interval: 1 } }),
    ).toMatchObject({ repeat: null, emailAlert: false });
    expect(
      toContactEntry({ ...base, kind: "reminder", date: "2026-04-01", repeat: { frequency: "year", interval: 1 } }),
    ).toMatchObject({ repeat: { frequency: "year", interval: 1 } });
    expect(
      toContactEntry({ ...base, kind: "gift", title: "Book", price: { amount: "12.5", currency: "EUR" } }),
    ).toMatchObject({ direction: "idea", price: { amount: "12.5", currency: "EUR" } });
  });

  it("drops what it can't show: an unknown kind, a debt without an amount, a missing id", () => {
    expect(toContactEntry({ ...base, kind: "horoscope" })).toBeNull();
    expect(toContactEntry({ ...base, kind: "debt", amount: { amount: 5 } })).toBeNull();
    expect(toContactEntry({ kind: "note", text: "x" })).toBeNull();
  });

  it("creates without server-set fields and with trimmed text", () => {
    expect(
      entryCreate({
        kind: "note",
        contactIds: ["c1"],
        title: "  ",
        text: " Hello ",
        date: null,
        pinned: false,
      }),
    ).toEqual({ kind: "note", contactIds: ["c1"], title: null, text: "Hello", date: null, pinned: false });
  });

  it("patches only what changed and never the fixed parts of a pair", () => {
    const before = toContactEntry({
      ...base,
      kind: "relationship",
      relation: "friend",
      relatedContactId: "c2",
      pairId: "e2",
    }) as Extract<ContactEntry, { kind: "relationship" }>;
    expect(
      entryPatch(before, {
        kind: "relationship",
        contactIds: ["c9"],
        title: null,
        text: null,
        date: null,
        relation: "sibling",
        relatedContactId: "c3",
        name: null,
        label: null,
      }),
    ).toEqual({ relation: "sibling" });
  });
});

describe("PRM mail history", () => {
  it("leaves junk and trash out only when they exist", () => {
    expect(mailFilter("c1", [])).toEqual({ operator: "AND", conditions: [{ uwuContact: "c1" }] });
    expect(mailFilter("c1", ["junk", "trash"]).conditions).toContainEqual({ inMailboxOtherThan: ["junk", "trash"] });
  });

  it("reads a mail of the history", () => {
    expect(
      toContactMail({
        id: "m1",
        threadId: "t1",
        subject: "Hallo",
        from: [{ email: "leni@example.org", name: "" }],
        receivedAt: "2026-03-02T09:00:00Z",
      }),
    ).toEqual({
      id: "m1",
      threadId: "t1",
      subject: "Hallo",
      from: { email: "leni@example.org" },
      preview: "",
      date: "2026-03-02T09:00:00Z",
    });
  });

  it("names the vCard file safely", () => {
    expect(vcardFileName('Leni / "Lenchen"')).toBe("Leni  Lenchen.vcf");
    expect(vcardFileName("::")).toBe("contact.vcf");
  });
});
