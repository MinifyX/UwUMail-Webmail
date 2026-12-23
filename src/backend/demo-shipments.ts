// Made-up parcels for the demo, tracked on reserved domains only. They start over with every reload.

import { isActive, movesTo } from "@/lib/shipments";
import { BackendError } from "./backend";
import type {
  IgnoredSender,
  Shipment,
  ShipmentCarrier,
  ShipmentDetected,
  ShipmentEvent,
  ShipmentInput,
  ShipmentNotRefreshed,
  ShipmentPatch,
} from "./types";

type Lang = "de" | "en";

const HOUR = 60 * 60 * 1000;

/** The carriers the demo "asks", like a server with only the DHL key. */
export const DEMO_LOOKUP_CARRIERS: ShipmentCarrier[] = ["dhl", "deutschePost"];
const DAY = 24 * HOUR;

/** A local date (YYYY-MM-DD) some days from now. */
function dayKey(now: number, days: number): string {
  const date = new Date(now + days * DAY);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Today at a local wall time, as an instant. */
function todayAt(now: number, hours: number, minutes: number): string {
  const date = new Date(now);
  date.setHours(hours, minutes, 0, 0);
  return date.toISOString();
}

export function sampleShipments(lang: Lang, now: number, pixelPartsMail: string | null): Shipment[] {
  const de = lang === "de";
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const event = (at: string, patch: Partial<ShipmentEvent>): ShipmentEvent => ({
    at,
    status: null,
    text: "",
    location: null,
    source: "mail",
    clientName: null,
    emailId: null,
    ...patch,
  });
  const item = (patch: Partial<Shipment> & Pick<Shipment, "id" | "carrier" | "status">): Shipment => ({
    number: "",
    trackingUrl: null,
    shopTrackingUrl: null,
    title: null,
    merchant: null,
    orderRef: null,
    statusAt: ago(3 * HOUR),
    expected: null,
    deliveredAt: null,
    pickup: null,
    hidden: false,
    emailIds: [],
    events: [],
    lookedUpAt: null,
    lookupError: null,
    merged: [],
    receipts: [],
    created: ago(3 * DAY),
    updated: patch.statusAt ?? ago(3 * HOUR),
    ...patch,
  });
  return [
    item({
      id: "p1",
      carrier: "dhl",
      number: "00340434161094042557",
      trackingUrl: "https://track.example/dhl/00340434161094042557",
      shopTrackingUrl: "https://pixelparts.example/sendungsverfolgung/?orderNo=UWU-2048",
      lookedUpAt: ago(25 * 60 * 1000),
      merchant: "Pixel Parts Shop",
      title: de ? "Keycaps „Bubblegum“" : "“Bubblegum” keycaps",
      orderRef: "UWU-2048",
      status: "outForDelivery",
      statusAt: ago(40 * 60 * 1000),
      expected: { from: todayAt(now, 10, 15), to: todayAt(now, 12, 15), allDay: false },
      emailIds: pixelPartsMail ? [pixelPartsMail] : [],
      events: [
        event(ago(2 * DAY), {
          status: "shipped",
          text: de ? "Versandbestätigung vom Shop" : "Shipping confirmation from the shop",
          emailId: pixelPartsMail,
        }),
        event(ago(DAY + 5 * HOUR), {
          status: "inTransit",
          text: de ? "Im Paketzentrum bearbeitet" : "Processed at the parcel centre",
          location: "Hamburg",
          source: "client",
          clientName: "Home Assistant",
        }),
        event(ago(40 * 60 * 1000), {
          status: "outForDelivery",
          text: de ? "In Zustellung, Zeitfenster 10:15–12:15" : "Out for delivery, window 10:15–12:15",
          source: "client",
          clientName: "Home Assistant",
        }),
      ],
    }),
    item({
      id: "p2",
      carrier: "hermes",
      number: "H1002345678901",
      trackingUrl: "https://track.example/hermes/H1002345678901",
      merchant: "Tierbedarf Schnurr",
      status: "inTransit",
      statusAt: ago(9 * HOUR),
      expected: { from: dayKey(now, 1), to: null, allDay: true },
      events: [
        event(ago(DAY), { status: "shipped", text: de ? "Paket angekündigt" : "Parcel announced" }),
        event(ago(9 * HOUR), {
          status: "inTransit",
          text: de ? "Zustellung morgen erwartet" : "Delivery expected tomorrow",
          source: "ai",
        }),
      ],
    }),
    item({
      id: "p3",
      carrier: "dpd",
      number: "01505012345678",
      trackingUrl: "https://track.example/dpd/01505012345678",
      merchant: "Fahrradladen Speiche",
      title: de ? "Fahrradschloss" : "Bike lock",
      status: "readyForPickup",
      statusAt: ago(20 * HOUR),
      pickup: {
        kind: "parcelShop",
        name: "Kiosk am Markt",
        address: de ? "Marktplatz 3, 12345 Musterstadt" : "3 Market Square, Sampletown",
        until: dayKey(now, 6),
      },
      events: [
        event(ago(2 * DAY), { status: "inTransit", text: de ? "Unterwegs" : "On its way" }),
        event(ago(20 * HOUR), {
          status: "readyForPickup",
          text: de ? "Im Paketshop abholbereit" : "Ready for pickup at the parcel shop",
        }),
      ],
    }),
    item({
      id: "p4",
      carrier: "gls",
      number: "ZK4P8M2Q",
      trackingUrl: "https://track.example/gls/ZK4P8M2Q",
      merchant: "Gartenglück",
      status: "deliveryFailed",
      statusAt: ago(4 * HOUR),
      expected: { from: dayKey(now, 2), to: null, allDay: true },
      events: [
        event(ago(4 * HOUR), {
          status: "deliveryFailed",
          text: de ? "Empfänger nicht angetroffen, neuer Versuch übermorgen" : "Nobody home, next try in two days",
          source: "ai",
        }),
      ],
    }),
    item({
      id: "p5",
      carrier: "amazonLogistics",
      number: "TBA301234567890",
      title: de ? "Geburtstagsgeschenk Leni" : "Birthday present for Leni",
      merchant: "Online-Kaufhaus",
      status: "shipped",
      statusAt: ago(30 * HOUR),
      expected: { from: dayKey(now, 3), to: null, allDay: true },
      // The second half of a split order, put into this card by hand.
      merged: [
        {
          id: "p11",
          carrier: "dhl",
          number: "00340434161094099991",
          trackingUrl: "https://track.example/dhl/00340434161094099991",
          merchant: "Online-Kaufhaus",
          orderRef: "302-1234567-7654321",
        },
      ],
    }),
    item({
      id: "p6",
      carrier: "other",
      number: "",
      merchant: "Teeladen Blattwerk",
      orderRef: "BW-7719",
      status: "ordered",
      statusAt: ago(5 * HOUR),
    }),
    item({
      id: "p7",
      carrier: "deutschePost",
      number: "RR123456785DE",
      trackingUrl: "https://track.example/post/RR123456785DE",
      merchant: "Buchhandlung Seitenweise",
      status: "delivered",
      statusAt: ago(2 * DAY),
      deliveredAt: ago(2 * DAY),
      events: [
        event(ago(3 * DAY), { status: "shipped", text: de ? "Brief eingeliefert" : "Letter posted" }),
        event(ago(2 * DAY), { status: "delivered", text: de ? "Zugestellt in Briefkasten" : "Delivered to mailbox" }),
      ],
    }),
    item({
      id: "p8",
      carrier: "ups",
      number: "1Z999AA10123456784",
      trackingUrl: "https://track.example/ups/1Z999AA10123456784",
      merchant: "Schuhwerk",
      status: "returned",
      statusAt: ago(4 * DAY),
      events: [
        event(ago(4 * DAY), {
          status: "returned",
          text: de ? "Zurück an den Absender" : "Returned to sender",
        }),
      ],
    }),
    // Delivered too long ago for the list.
    item({
      id: "p9",
      carrier: "dhl",
      number: "00340434161094000011",
      merchant: "Kaffeekuchen",
      status: "delivered",
      statusAt: ago(10 * DAY),
      deliveredAt: ago(10 * DAY),
      created: ago(14 * DAY),
    }),
    item({
      id: "p10",
      carrier: "dpd",
      number: "01505098765432",
      trackingUrl: "https://track.example/dpd/01505098765432",
      merchant: "Kabelkiste",
      title: de ? "Ersatzkabel (schon abgeholt)" : "Spare cable (already collected)",
      status: "inTransit",
      statusAt: ago(2 * DAY),
      hidden: true,
    }),
  ];
}

/** The demo's parcel store, played like the server's `Shipment/*`. */
export class DemoShipments {
  private items: Shipment[];
  private next = 1;
  /** Parcels merged into others, kept whole to take them out again. */
  private mergedAway = new Map<string, Shipment>();
  private ignored: IgnoredSender[] = [{ id: "1", sender: "newsletter@shop.example" }];
  private learned: IgnoredSender[] = [];
  /** What "Als Paket erkennen" did per mail, to take it back. */
  private detected = new Map<string, { shipmentId: string | null; created: boolean; learnedId: string | null }>();

  constructor(
    lang: Lang,
    pixelPartsMail: string | null,
    private changed: () => void,
    now = Date.now(),
  ) {
    this.items = sampleShipments(lang, now, pixelPartsMail);
  }

  /** Like the server's query: not hidden (or only the hidden ones), last changed first. */
  list(hidden = false): Shipment[] {
    return this.items
      .filter((s) => s.hidden === hidden)
      .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
      .map((s) => structuredClone(s));
  }

  create(input: ShipmentInput): string {
    const number = input.number.replace(/\s+/g, "");
    if (!number) throw new BackendError("invalid_input", "number");
    if (this.items.some((s) => s.carrier === input.carrier && s.number === number)) {
      throw new BackendError("invalid_input", "alreadyExists");
    }
    const now = new Date().toISOString();
    const id = `n${this.next++}`;
    this.items.push({
      id,
      carrier: input.carrier,
      number,
      trackingUrl: null,
      shopTrackingUrl: null,
      title: input.title?.trim() || null,
      merchant: null,
      orderRef: null,
      status: "shipped",
      statusAt: now,
      expected: null,
      deliveredAt: null,
      pickup: null,
      hidden: false,
      emailIds: input.emailId ? [input.emailId] : [],
      events: [
        {
          at: now,
          status: "shipped",
          text: "",
          location: null,
          source: "client",
          clientName: "Webmail",
          emailId: input.emailId ?? null,
        },
      ],
      lookedUpAt: null,
      lookupError: null,
      merged: [],
      receipts: [],
      created: now,
      updated: now,
    });
    this.changed();
    return id;
  }

  update(id: string, patch: ShipmentPatch) {
    const item = this.find(id);
    if (patch.title !== undefined) item.title = patch.title?.trim() || null;
    if (patch.hidden !== undefined) item.hidden = patch.hidden;
    if (patch.addEvents?.length || patch.removeEvents?.length) {
      const gone = (e: ShipmentEvent) =>
        e.source === "client" && !!patch.removeEvents?.some((r) => r.at === e.at && r.status === e.status);
      const added = (patch.addEvents ?? []).map((e): ShipmentEvent => ({
        ...e,
        text: "",
        location: null,
        source: "client",
        clientName: "Webmail",
        emailId: null,
      }));
      item.events = [...item.events.filter((e) => !gone(e)), ...added];
      // As the server does: the status follows the events in the order they came.
      let first = true;
      for (const event of item.events) {
        if (!event.status) continue;
        if (first || (Date.parse(event.at) >= Date.parse(item.statusAt ?? "") && movesTo(item.status, event.status))) {
          item.status = event.status;
          item.statusAt = event.at;
          if (first) item.deliveredAt = null;
          if (event.status === "delivered") item.deliveredAt = event.at;
          first = false;
        }
      }
    }
    for (const otherId of patch.mergeIds ?? []) {
      if (otherId === id) throw new BackendError("invalid_input", "self");
      const other = this.find(otherId);
      this.items = this.items.filter((s) => s !== other);
      this.mergedAway.set(otherId, other);
      const { carrier, number, trackingUrl, merchant, orderRef } = other;
      item.merged = [...(item.merged ?? []), { id: otherId, carrier, number, trackingUrl, merchant, orderRef }];
      item.events = [...item.events, ...other.events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      item.emailIds = [...item.emailIds, ...other.emailIds];
    }
    for (const otherId of patch.unmergeIds ?? []) {
      const summary = item.merged?.find((m) => m.id === otherId);
      if (!summary) continue;
      item.merged = item.merged!.filter((m) => m !== summary);
      // The sample's merged parcel has nothing kept; it comes back with what the card showed.
      const other = this.mergedAway.get(otherId) ?? {
        ...structuredClone(item),
        ...summary,
        title: null,
        shopTrackingUrl: null,
        emailIds: [],
        events: [],
        merged: [],
      };
      this.mergedAway.delete(otherId);
      item.events = item.events.filter((e) => !other.events.includes(e));
      item.emailIds = item.emailIds.filter((e) => !other.emailIds.includes(e));
      this.items.push(other);
    }
    item.updated = new Date().toISOString();
    this.changed();
  }

  ignoredSenders(): IgnoredSender[] {
    return structuredClone(this.ignored);
  }

  removeIgnored(ids: string[]) {
    this.ignored = this.ignored.filter((s) => !ids.includes(s.id));
  }

  /**
   * Like `Shipment/detect`: looks for a parcel number in the mail's text whoever sent it, and puts
   * the mail into the parcel with that number or a new one.
   */
  detect(mail: { id: string; text: string; sender: string; merchant: string }, learnSender: boolean): ShipmentDetected {
    this.undo(mail.id);
    let learnedId: string | null = null;
    if (learnSender && !this.learned.some((s) => s.sender === mail.sender)) {
      learnedId = `l${this.next++}`;
      this.learned.push({ id: learnedId, sender: mail.sender });
    }
    const found = findParcelNumber(mail.text);
    let shipmentId: string | null = null;
    let created = false;
    if (found) {
      const same = this.items.find((s) => s.carrier === found.carrier && s.number === found.number);
      if (same) {
        if (!same.emailIds.includes(mail.id)) same.emailIds = [...same.emailIds, mail.id];
        shipmentId = same.id;
      } else {
        shipmentId = this.create({ ...found, emailId: mail.id });
        this.find(shipmentId).merchant = mail.merchant;
        created = true;
      }
    }
    this.detected.set(mail.id, { shipmentId, created, learnedId });
    this.changed();
    return {
      shipmentId,
      created,
      learnedSender: learnedId ? mail.sender : null,
      carrier: null,
      merchant: shipmentId ? null : mail.merchant,
    };
  }

  undo(emailId: string, forgetSender = true) {
    const done = this.detected.get(emailId);
    if (!done) return;
    this.detected.delete(emailId);
    if (forgetSender && done.learnedId) this.learned = this.learned.filter((s) => s.id !== done.learnedId);
    const item = this.items.find((s) => s.id === done.shipmentId);
    if (item && done.created) this.items = this.items.filter((s) => s !== item);
    else if (item) item.emailIds = item.emailIds.filter((id) => id !== emailId);
    this.changed();
  }

  learnedSenders(): IgnoredSender[] {
    return structuredClone(this.learned);
  }

  removeLearned(ids: string[]) {
    this.learned = this.learned.filter((s) => !ids.includes(s.id));
  }

  /** Like `Shipment/refresh`: at most once in five minutes, only for the carriers "asked". */
  refresh(id: string, now = Date.now()): ShipmentNotRefreshed | null {
    const item = this.items.find((s) => s.id === id);
    if (!item) return "notFound";
    if (!item.number || !DEMO_LOOKUP_CARRIERS.includes(item.carrier) || !isActive(item)) return "notSupported";
    if (item.lookedUpAt && now - Date.parse(item.lookedUpAt) < 5 * 60 * 1000) return "tooSoon";
    item.lookedUpAt = new Date(now).toISOString();
    item.lookupError = null;
    item.updated = item.lookedUpAt;
    this.changed();
    return null;
  }

  remove(id: string, ignoreSenders = false) {
    const item = this.find(id);
    // The demo's parcels have no real senders; one made up from the shop stands in.
    const sender = `versand@${(item.merchant ?? item.carrier).toLowerCase().replace(/[^a-z0-9]+/g, "-")}.example`;
    if (ignoreSenders && !this.ignored.some((s) => s.sender === sender)) {
      this.ignored.push({ id: `i${this.next++}`, sender });
    }
    this.items = this.items.filter((s) => s.id !== id);
    this.changed();
  }

  private find(id: string): Shipment {
    const item = this.items.find((s) => s.id === id);
    if (!item) throw new BackendError("not_found", id);
    return item;
  }
}

/** The demo's stand-in for the server's extraction: a few well-known number shapes. */
export function findParcelNumber(text: string): { carrier: ShipmentCarrier; number: string } | null {
  const shapes: [ShipmentCarrier, RegExp][] = [
    ["dhl", /\b(JJD\d{12,18}|00340\d{15})\b/],
    ["ups", /\b(1Z[0-9A-Z]{16})\b/],
    ["hermes", /\b(H\d{13})\b/],
    ["dhl", /\b(\d{12})\b/],
  ];
  for (const [carrier, shape] of shapes) {
    const number = shape.exec(text)?.[1];
    if (number) return { carrier, number };
  }
  return null;
}
