import { ICONS } from "@uwusuite/design";
import type { AppSection } from "@/state/ui";
import { useCalendarsAvailable } from "../calendar/useCalendarData";
import { useContactsAvailable } from "../contacts/useContactsData";
import { useShipmentsAvailable } from "../shipments/useShipments";
import { useReceiptsAvailable } from "../receipts/useReceipts";
import { useNewsAvailable } from "../news/useNews";
import { useSpaceAvailable } from "../space/useSpace";

export const SECTIONS: { id: AppSection; icon: typeof ICONS.mail }[] = [
  { id: "mail", icon: ICONS.mail },
  { id: "calendar", icon: ICONS.calendar },
  { id: "contacts", icon: ICONS.contacts },
  { id: "space", icon: ICONS.notebook },
  { id: "shipments", icon: ICONS.parcel },
  { id: "receipts", icon: ICONS.receipt },
  { id: "news", icon: ICONS.feed },
];

/** The sections the server offers besides mail. */
export function useAvailableSections(): AppSection[] {
  const { data: calendar = false } = useCalendarsAvailable();
  const { data: contacts = false } = useContactsAvailable();
  const { data: shipments = false } = useShipmentsAvailable();
  const { data: receipts = false } = useReceiptsAvailable();
  const { data: news = false } = useNewsAvailable();
  const { data: space = false } = useSpaceAvailable();
  const offered: Record<AppSection, boolean> = { mail: true, calendar, contacts, shipments, receipts, news, space };
  return SECTIONS.map((s) => s.id).filter((id) => offered[id]);
}
