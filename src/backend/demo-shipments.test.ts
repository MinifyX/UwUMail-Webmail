import { describe, expect, it, vi } from "vitest";
import { groupShipments } from "@/lib/shipments";
import { DemoShipments, sampleShipments } from "./demo-shipments";

describe("demo parcels", () => {
  it("fills every section and links the Pixel Parts mail", () => {
    const now = new Date(2026, 10, 14, 9, 0);
    const shipments = sampleShipments("de", now.getTime(), "msg-7");
    const groups = groupShipments(shipments, now);
    expect(groups.today.map((s) => s.id)).toEqual(["p1"]);
    expect(groups.onTheWay.map((s) => s.id)).toEqual(["p2", "p4", "p5", "p6", "p3"]);
    // The one delivered ten days ago is gone.
    expect(groups.delivered.map((s) => s.id)).toEqual(["p7", "p8"]);
    expect(shipments[0]!.emailIds).toEqual(["msg-7"]);
    for (const s of shipments) if (s.trackingUrl) expect(new URL(s.trackingUrl).hostname).toBe("track.example");
  });

  it("creates, renames, hides and deletes", () => {
    const changed = vi.fn();
    const store = new DemoShipments("en", null, changed);
    const id = store.create({ carrier: "dhl", number: " 1234 5678 ", title: "Lamp" });
    expect(store.list().find((s) => s.id === id)).toMatchObject({ number: "12345678", title: "Lamp" });
    expect(() => store.create({ carrier: "dhl", number: "12345678" })).toThrow();
    expect(() => store.create({ carrier: "dhl", number: "  " })).toThrow();

    store.update(id, { title: "  " });
    expect(store.list().find((s) => s.id === id)!.title).toBeNull();
    store.update(id, { hidden: true });
    expect(store.list().some((s) => s.id === id)).toBe(false);
    expect(store.list(true).map((s) => s.id)).toEqual([id, "p10"]);
    store.update(id, { hidden: false });

    // Marked delivered by hand, then taken back.
    const mark = { at: new Date(Date.now() + 1000).toISOString(), status: "delivered" as const };
    store.update(id, { addEvents: [mark] });
    expect(
      store
        .list(true)
        .concat(store.list())
        .find((s) => s.id === id)!.status,
    ).toBe("delivered");
    store.update(id, { removeEvents: [mark] });
    expect(store.list().find((s) => s.id === id)).toMatchObject({ status: "shipped", deliveredAt: null });
    store.remove(id);
    expect(store.list().some((s) => s.id === id)).toBe(false);
    expect(() => store.remove(id)).toThrow();
    expect(changed).toHaveBeenCalledTimes(7);
  });

  it("merges, splits off again and remembers ignored senders", () => {
    const store = new DemoShipments("en", null, vi.fn());
    const [a, b] = store.list();
    expect(() => store.update(a!.id, { mergeIds: [a!.id] })).toThrow();
    store.update(a!.id, { mergeIds: [b!.id] });
    expect(store.list().some((s) => s.id === b!.id)).toBe(false);
    expect(
      store
        .list()
        .find((s) => s.id === a!.id)!
        .merged!.map((m) => m.id),
    ).toContain(b!.id);
    store.update(a!.id, { unmergeIds: [b!.id] });
    expect(store.list().find((s) => s.id === b!.id)).toBeTruthy();
    expect(
      store
        .list()
        .find((s) => s.id === a!.id)!
        .merged!.some((m) => m.id === b!.id),
    ).toBe(false);

    const before = store.ignoredSenders().length;
    store.remove(b!.id, true);
    const ignored = store.ignoredSenders();
    expect(ignored).toHaveLength(before + 1);
    store.removeIgnored([ignored.at(-1)!.id]);
    expect(store.ignoredSenders()).toHaveLength(before);
  });

  it("asks the carrier at most once in five minutes, and only while it can", () => {
    const now = new Date(2026, 10, 14, 9, 0).getTime();
    const store = new DemoShipments("en", null, () => {}, now);
    // p1 (DHL) was asked 25 minutes ago.
    expect(store.refresh("p1", now)).toBeNull();
    expect(store.list().find((s) => s.id === "p1")!.lookedUpAt).toBe(new Date(now).toISOString());
    expect(store.refresh("p1", now + 60_000)).toBe("tooSoon");
    expect(store.refresh("p1", now + 6 * 60_000)).toBeNull();
    const hermes = store.list().find((s) => s.carrier === "hermes")!;
    expect(store.refresh(hermes.id, now)).toBe("notSupported");
    expect(store.refresh("gone", now)).toBe("notFound");
  });

  it("recognizes a parcel in a mail on request, learns its sender and takes it all back", () => {
    const store = new DemoShipments("en", null, () => undefined);
    const mail = {
      id: "m1",
      text: "Ihre Sendung JJD000390012345678 ist unterwegs",
      sender: "a@dhl.test",
      merchant: "Shop",
    };
    const result = store.detect(mail, true);
    expect(result).toMatchObject({ created: true, learnedSender: "a@dhl.test" });
    expect(store.list().find((s) => s.id === result.shipmentId)).toMatchObject({
      number: "JJD000390012345678",
      emailIds: ["m1"],
    });
    expect(store.learnedSenders().map((s) => s.sender)).toEqual(["a@dhl.test"]);
    // The same number from another mail goes into that parcel.
    expect(store.detect({ ...mail, id: "m2" }, false)).toMatchObject({ shipmentId: result.shipmentId, created: false });
    store.undo("m1");
    expect(store.list().some((s) => s.id === result.shipmentId)).toBe(false);
    expect(store.learnedSenders()).toEqual([]);
    expect(store.detect({ ...mail, id: "m3", text: "Frohe Weihnachten" }, false)).toMatchObject({
      shipmentId: null,
      merchant: "Shop",
    });
  });
});
