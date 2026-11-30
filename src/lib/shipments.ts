import type { Shipment, ShipmentEvent, ShipmentStatus } from "@/backend/types";
import { todayKey } from "./calendarDates";

const DAY = 24 * 60 * 60 * 1000;

/** The steps the progress line shows, in order. */
export const STEPS: readonly ShipmentStatus[] = ["ordered", "shipped", "inTransit", "outForDelivery", "delivered"];

const DONE: ReadonlySet<ShipmentStatus> = new Set(["delivered", "returned", "cancelled"]);

/** Whether the parcel is still coming (or waiting to be picked up). */
export const isActive = (shipment: Shipment) => !DONE.has(shipment.status);

const ORDER: readonly ShipmentStatus[] = [
  "ordered",
  "shipped",
  "inTransit",
  "outForDelivery",
  "delivered",
  "readyForPickup",
  "deliveryFailed",
  "returned",
  "cancelled",
];

/**
 * Whether a parcel at `from` takes `to`, as the server rules (ShipmentStatus::moves_to): forward
 * only, except that a failed try, a return and a cancellation always count, a failed try is tried
 * again (and then delivered), and a parcel waiting for pickup can be delivered.
 */
export function movesTo(from: ShipmentStatus, to: ShipmentStatus): boolean {
  if (to === from) return false;
  return (
    ORDER.indexOf(to) > ORDER.indexOf(from) ||
    to === "deliveryFailed" ||
    to === "returned" ||
    to === "cancelled" ||
    (from === "deliveryFailed" && to !== "ordered") ||
    (from === "readyForPickup" && to === "delivered")
  );
}

/** The statuses a person may set by hand from here, in order. */
export const markable = (status: ShipmentStatus) => ORDER.filter((to) => movesTo(status, to));

/** Now as the server keeps it: whole seconds, so the same `at` takes the event back. */
export const markNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

/** The step of the progress line the parcel is at; a pickup or a failed try sits at the last mile. */
export function stepOf(status: ShipmentStatus): number {
  if (status === "readyForPickup" || status === "deliveryFailed") return 3;
  const index = STEPS.indexOf(status);
  return index < 0 ? 2 : index;
}

/** The local day of a date or a time; a bare date stays the day it names. */
export function dayOf(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayKey(new Date(value));
}

/** When the parcel was finished: delivered, sent back or cancelled. */
export const finishedAt = (shipment: Shipment) => shipment.deliveredAt ?? shipment.statusAt ?? shipment.updated;

export interface ShipmentGroups {
  today: Shipment[];
  onTheWay: Shipment[];
  delivered: Shipment[];
}

/** Today's parcels, the others still coming (soonest first), and the ones finished in the last 7 days. */
export function groupShipments(shipments: Shipment[], now: Date = new Date()): ShipmentGroups {
  const today = todayKey(now);
  const groups: ShipmentGroups = { today: [], onTheWay: [], delivered: [] };
  for (const shipment of shipments) {
    if (shipment.hidden) continue;
    if (!isActive(shipment)) {
      if (now.getTime() - Date.parse(finishedAt(shipment)) <= 7 * DAY) groups.delivered.push(shipment);
    } else if (shipment.status === "outForDelivery" || (shipment.expected && dayOf(shipment.expected.from) === today)) {
      groups.today.push(shipment);
    } else {
      groups.onTheWay.push(shipment);
    }
  }
  const expected = (s: Shipment) => (s.expected ? dayOf(s.expected.from) : "9999");
  groups.onTheWay.sort(
    (a, b) => expected(a).localeCompare(expected(b)) || Date.parse(b.updated) - Date.parse(a.updated),
  );
  groups.delivered.sort((a, b) => Date.parse(finishedAt(b)) - Date.parse(finishedAt(a)));
  return groups;
}

/** The parcel a mail belongs to, newest first, if any. */
export function shipmentOfMail(shipments: Shipment[], emailId: string): Shipment | null {
  return shipments.find((s) => !s.hidden && s.emailIds.includes(emailId)) ?? null;
}

/** "5 minutes ago", "yesterday": how long ago `at` was, in the reader's language. */
export function agoText(at: string, locale: string, now = Date.now()): string {
  const seconds = Math.round((Date.parse(at) - now) / 1000);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const abs = Math.abs(seconds);
  if (abs < 60) return format.format(0, "minute");
  if (abs < 3600) return format.format(Math.round(seconds / 60), "minute");
  if (abs < 86400) return format.format(Math.round(seconds / 3600), "hour");
  return format.format(Math.round(seconds / 86400), "day");
}

/**
 * Where an event came from, as the text key (with `name` for an app) and the mail it links to:
 * a mail or the assistant reading one, the carrier asked by the server, an app or the person.
 */
export function provenanceOf(event: ShipmentEvent): { key: string; name?: string; emailId: string | null } {
  if (event.source === "mail" || event.source === "ai") {
    return { key: `shipments.source.${event.source}`, emailId: event.emailId };
  }
  if (event.source === "carrier") return { key: "shipments.source.carrier", emailId: null };
  return event.clientName
    ? { key: "shipments.source.client", name: event.clientName, emailId: null }
    : { key: "shipments.source.hand", emailId: null };
}
