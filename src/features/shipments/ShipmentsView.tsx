import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Hint,
  Icon,
  IconButton,
  ICONS,
  Menu,
  Select,
  Tag,
  TextInput,
} from "@uwusuite/design";
import clsx from "clsx";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { backend } from "@/backend/backend";
import type { Shipment, ShipmentCarrier, ShipmentEvent } from "@/backend/types";
import { CARRIERS } from "@/backend/jmap/shipments";
import { LoadFailed } from "@/components/LoadFailed";
import { NyuScene } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { addDays, todayKey } from "@/lib/calendarDates";
import { useIsPhone } from "@/lib/device";
import {
  agoText,
  dayOf,
  finishedAt,
  groupShipments,
  isActive,
  markable,
  provenanceOf,
  STEPS,
  stepOf,
} from "@/lib/shipments";
import { useUi } from "@/state/ui";
import { ThreadReader } from "../mail/ThreadReader";
import {
  useHiddenShipments,
  useShipmentActions,
  useShipmentFocus,
  useShipments,
  useShipmentsSupport,
} from "./useShipments";

type T = ReturnType<typeof useT>["t"];

/** A bare date as the local day it names, anything else as the instant it is. */
function toDate(value: string): Date {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(value);
}

const isBareDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

function dayText(value: string, t: T, locale: string): string {
  const day = dayOf(value);
  const today = todayKey();
  if (day === today) return t("shipments.day.today");
  if (day === addDays(today, 1)) return t("shipments.day.tomorrow");
  return toDate(value).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
}

const timeText = (value: string, locale: string) =>
  toDate(value).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

/** "Today, 10:15–12:15", "Tomorrow", "Thu, 19 Nov, from 14:00". */
function whenText(expected: NonNullable<Shipment["expected"]>, t: T, locale: string): string {
  const day = dayText(expected.from, t, locale);
  if (expected.allDay || isBareDate(expected.from)) return day;
  const from = timeText(expected.from, locale);
  return expected.to
    ? t("shipments.window", { day, from, to: timeText(expected.to, locale) })
    : t("shipments.from", { day, from });
}

/** Wide windows show the mail next to the parcel (the reading column, from 80rem); else Mail opens. */
let readerBeside = false;
const WIDE = "(min-width: 80rem)";

function openMail(emailId: string) {
  const ui = useUi.getState();
  if (!(readerBeside && window.matchMedia(WIDE).matches)) ui.setSection("mail");
  ui.selectThread(backend().mailThreadId(emailId));
}

const TEXT_LINK =
  "cursor-pointer text-accent-ink underline decoration-accent/40 underline-offset-2 hover:decoration-accent focus-visible:rounded-sm focus-visible:shadow-focus focus-visible:outline-none";

/** "Aus E-Mail" (opening it), "Vom Assistenten gelesen", "Beim Paketdienst abgefragt", "Von Home Assistant". */
function Provenance({ event }: { event: ShipmentEvent }) {
  const { t } = useT();
  const { key, name, emailId } = provenanceOf(event);
  const mailLink = emailId && (
    <button type="button" className={TEXT_LINK} onClick={() => openMail(emailId)}>
      {t("shipments.source.mail")}
    </button>
  );
  if (event.source === "mail" && mailLink) return mailLink;
  return (
    <>
      {t(key, { name })}
      {mailLink && <> · {mailLink}</>}
    </>
  );
}

/** A link out of the webmail, styled like a small button. */
const LINK =
  "inline-flex h-9 items-center gap-1.5 rounded-control border border-control px-3 text-meta font-semibold hover:bg-accent-tint/50 focus-visible:shadow-focus focus-visible:outline-hidden";

const cardTitle = (shipment: Shipment, t: T) =>
  shipment.title ?? shipment.merchant ?? t(`shipments.carrier.${shipment.carrier}`);

/** The parcels, in "Today", "On the way" and the last week's deliveries. */
export function ShipmentsView() {
  const { t } = useT();
  const phone = useIsPhone();
  const { data: shipments, isLoading, isError, refetch } = useShipments();
  const { data: hidden = [] } = useHiddenShipments();
  const [adding, setAdding] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const groups = groupShipments(shipments ?? []);
  const empty = !isLoading && groups.today.length + groups.onTheWay.length + groups.delivered.length === 0;
  // In place of the groups; `empty` alone would say "no parcels" where they only could not load.
  const placeholder =
    isError && !shipments ? (
      <LoadFailed text={t("shipments.loadFailed")} retry={refetch} />
    ) : empty ? (
      <EmptyState
        art={<NyuScene name="emptyFolder" />}
        title={t("shipments.empty.title")}
        body={t("shipments.empty.body")}
      />
    ) : null;

  const header = (
    <header className="flex items-center gap-2">
      <h1 className="min-w-0 flex-1 truncate text-large leading-tight font-extrabold tracking-[-0.02em]">
        {t("nav.section.shipments")}
      </h1>
      <Button icon={ICONS.add} size="sm" onClick={() => setAdding(true)}>
        {t("shipments.add")}
      </Button>
    </header>
  );

  if (!phone)
    return (
      <Columns
        header={header}
        groups={groups}
        hidden={hidden}
        placeholder={placeholder}
        adding={<AddShipment open={adding} onClose={() => setAdding(false)} />}
      />
    );

  const body = (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-4 pb-8 sm:px-6">
      {header}
      {placeholder ?? (
        <>
          <Group title={t("shipments.group.today")} items={groups.today} />
          <Group title={t("shipments.group.onTheWay")} items={groups.onTheWay} />
          <Group title={t("shipments.group.delivered")} items={groups.delivered} />
        </>
      )}
      {hidden.length > 0 && (
        <div className="flex flex-col gap-3">
          <Button
            size="sm"
            variant="ghost"
            icon={showHidden ? ICONS.hide : ICONS.show}
            className="self-center"
            aria-expanded={showHidden}
            onClick={() => setShowHidden((v) => !v)}
          >
            {t(showHidden ? "shipments.hiddenHide" : "shipments.hiddenShow", { n: hidden.length })}
          </Button>
          {showHidden && <Group title={t("shipments.group.hidden")} items={hidden} />}
        </div>
      )}
      <AddShipment open={adding} onClose={() => setAdding(false)} />
    </div>
  );

  return (
    <section aria-label={t("nav.section.shipments")} className="h-full overflow-y-auto bg-surface">
      {body}
    </section>
  );
}

type Groups = ReturnType<typeof groupShipments>;

/**
 * Desktop: the parcels as a list, the chosen one with its history, buttons and mails, and on wide
 * windows the mail beside it, like the inbox.
 */
function Columns({
  header,
  groups,
  hidden,
  placeholder,
  adding,
}: {
  header: ReactNode;
  groups: Groups;
  hidden: Shipment[];
  placeholder: ReactNode;
  adding: ReactNode;
}) {
  const { t } = useT();
  const all = [...groups.today, ...groups.onTheWay, ...groups.delivered, ...hidden];
  const [chosen, setChosen] = useState<string | null>(null);
  const focusId = useShipmentFocus((s) => s.id);
  // A parcel chip in a mail picks one; the card clears the focus once shown, so keep the pick.
  if (focusId && focusId !== chosen) setChosen(focusId);
  const shipment = all.find((each) => each.id === (focusId ?? chosen)) ?? all[0];
  const [showHidden, setShowHidden] = useState(false);

  useEffect(() => {
    readerBeside = true;
    return () => {
      readerBeside = false;
    };
  }, []);
  const choose = (next: Shipment) => {
    useShipmentFocus.getState().set(null);
    setChosen(next.id);
  };
  // The shown parcel's newest mail beside it, where there is room.
  const newest = shipment?.emailIds.at(-1);
  useEffect(() => {
    if (newest && window.matchMedia(WIDE).matches) useUi.getState().selectThread(backend().mailThreadId(newest));
  }, [newest]);

  return (
    <div className="flex min-h-0 flex-1 pr-3 pb-3">
      <section
        aria-label={t("nav.section.shipments")}
        className="flex min-w-0 flex-1 overflow-hidden rounded-card border border-hairline bg-surface"
      >
        <div className="flex w-[22rem] shrink-0 flex-col gap-4 overflow-y-auto border-r border-hairline px-4 pt-4 pb-6">
          {header}
          {placeholder ?? (
            <>
              <RowGroup title={t("shipments.group.today")} items={groups.today} chosen={shipment} onChoose={choose} />
              <RowGroup
                title={t("shipments.group.onTheWay")}
                items={groups.onTheWay}
                chosen={shipment}
                onChoose={choose}
              />
              <RowGroup
                title={t("shipments.group.delivered")}
                items={groups.delivered}
                chosen={shipment}
                onChoose={choose}
              />
            </>
          )}
          {hidden.length > 0 && (
            <>
              <Button
                size="sm"
                variant="ghost"
                icon={showHidden ? ICONS.hide : ICONS.show}
                className="self-center"
                aria-expanded={showHidden}
                onClick={() => setShowHidden((v) => !v)}
              >
                {t(showHidden ? "shipments.hiddenHide" : "shipments.hiddenShow", { n: hidden.length })}
              </Button>
              {showHidden && (
                <RowGroup title={t("shipments.group.hidden")} items={hidden} chosen={shipment} onChoose={choose} />
              )}
            </>
          )}
        </div>
        <div className="min-w-0 flex-1 overflow-y-auto p-4 xl:max-w-xl xl:border-r xl:border-hairline">
          {shipment && <ShipmentCard key={shipment.id} shipment={shipment} detail />}
        </div>
        <ThreadReader variant="simple" className="hidden min-w-0 flex-1 overflow-hidden xl:flex" />
      </section>
      {adding}
    </div>
  );
}

/** One group of the desktop list: a compact row per parcel. */
function RowGroup({
  title,
  items,
  chosen,
  onChoose,
}: {
  title: string;
  items: Shipment[];
  chosen: Shipment | undefined;
  onChoose: (shipment: Shipment) => void;
}) {
  const { t, i18n } = useT();
  const id = useId();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h2 id={id} className="px-2 text-meta font-semibold text-muted">
        {title} <span className="font-normal">({items.length})</span>
      </h2>
      <ul className="flex flex-col gap-1">
        {items.map((shipment) => {
          const active = isActive(shipment);
          const when =
            active && shipment.expected
              ? whenText(shipment.expected, t, i18n.language)
              : !active
                ? t(`shipments.finished.${shipment.status}`, { date: dayText(finishedAt(shipment), t, i18n.language) })
                : null;
          return (
            <li key={shipment.id}>
              <button
                type="button"
                aria-current={chosen?.id === shipment.id ? "true" : undefined}
                onClick={() => onChoose(shipment)}
                className={clsx(
                  "flex w-full items-start gap-3 rounded-control px-2 py-2 text-left hover:bg-accent-tint/50 focus-visible:shadow-focus focus-visible:outline-hidden",
                  chosen?.id === shipment.id && "bg-accent-tint",
                )}
              >
                <span
                  aria-hidden
                  className="grid size-9 shrink-0 place-items-center rounded-control bg-canvas text-muted"
                >
                  <Icon icon={ICONS.parcel} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold">{cardTitle(shipment, t)}</span>
                  <span className="mt-1 flex min-w-0 items-center gap-2">
                    <StatusTag shipment={shipment} />
                    <span className="truncate text-meta text-muted">
                      {when ?? t(`shipments.carrier.${shipment.carrier}`)}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The mails of a parcel, newest first, like a small inbox; the open one is marked. */
function ShipmentMails({ shipment }: { shipment: Shipment }) {
  const { t, i18n } = useT();
  const id = useId();
  const open = useUi((s) => s.selectedThreadId);
  const mails = new Map<string, ShipmentEvent>();
  for (const event of shipment.events) if (event.emailId) mails.set(event.emailId, event);
  if (mails.size === 0) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h4 id={id} className="text-meta font-semibold text-muted">
        {t("shipments.mails", { n: mails.size })}
      </h4>
      <ul className="flex flex-col overflow-hidden rounded-control border border-hairline">
        {[...mails].reverse().map(([emailId, event]) => {
          const current = open === backend().mailThreadId(emailId);
          return (
            <li key={emailId} className="border-hairline not-last:border-b">
              <button
                type="button"
                aria-current={current ? "true" : undefined}
                onClick={() => openMail(emailId)}
                className={clsx(
                  "flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent-tint/50 focus-visible:shadow-focus focus-visible:outline-hidden",
                  current && "bg-accent-tint",
                )}
              >
                <Icon icon={ICONS.mail} size="sm" className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate text-reading">
                  {event.text || (event.status ? t(`shipments.status.${event.status}`) : t("shipments.toMail"))}
                </span>
                <time dateTime={event.at} className="shrink-0 text-caption text-muted">
                  {new Date(event.at).toLocaleDateString(i18n.language, { day: "numeric", month: "short" })}
                </time>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Group({ title, items }: { title: string; items: Shipment[] }) {
  const id = useId();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-meta font-semibold text-muted">
        {title} <span className="font-normal">({items.length})</span>
      </h2>
      <ul className="flex flex-col gap-3">
        {items.map((shipment) => (
          <li key={shipment.id}>
            <ShipmentCard shipment={shipment} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function StatusTag({ shipment }: { shipment: Shipment }) {
  const { t } = useT();
  const tone =
    shipment.status === "delivered"
      ? "success"
      : shipment.status === "deliveryFailed" || shipment.status === "returned"
        ? "warning"
        : shipment.status === "cancelled"
          ? "danger"
          : "neutral";
  return <Tag tone={tone}>{t(`shipments.status.${shipment.status}`)}</Tag>;
}

/** Ordered → shipped → on its way → out for delivery → delivered, the current step named. */
function Progress({ shipment }: { shipment: Shipment }) {
  const { t } = useT();
  const step = stepOf(shipment.status);
  const failed = shipment.status === "deliveryFailed";
  return (
    <ol className="grid grid-cols-5 gap-1.5" aria-label={t("shipments.progress")}>
      {STEPS.map((status, index) => {
        const current = index === step;
        return (
          <li key={status} aria-current={current ? "step" : undefined} className="flex min-w-0 flex-col gap-1">
            <span
              aria-hidden
              className={clsx(
                "h-1.5 rounded-full",
                index > step ? "bg-hairline" : current && failed ? "bg-warning" : "bg-success",
              )}
            />
            <span
              className={clsx(
                // On phones the status tag above already names the step; the bars alone fit.
                "text-caption hyphens-auto max-sm:sr-only",
                current ? "font-semibold text-ink" : "text-muted",
              )}
            >
              {current && (shipment.status === "readyForPickup" || failed)
                ? t(`shipments.status.${shipment.status}`)
                : t(`shipments.status.${status}`)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ShipmentCard({ shipment, detail = false }: { shipment: Shipment; detail?: boolean }) {
  const { t, i18n } = useT();
  const locale = i18n.language;
  const actions = useShipmentActions();
  const focusId = useShipmentFocus((s) => s.id);
  const ref = useRef<HTMLElement>(null);
  const headingId = useId();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [merging, setMerging] = useState(false);
  const active = isActive(shipment);
  const latest = shipment.events.at(-1);
  const marks = markable(shipment.status);
  const { data: support } = useShipmentsSupport();
  const lookup = active && !!shipment.number && !!support?.lookupCarriers.includes(shipment.carrier);
  const [lookingUp, setLookingUp] = useState(false);
  const lookUp = async () => {
    setLookingUp(true);
    await actions.lookUp(shipment.id);
    setLookingUp(false);
  };

  useEffect(() => {
    if (focusId !== shipment.id || !ref.current) return;
    ref.current.scrollIntoView({ block: "center" });
    ref.current.focus({ preventScroll: true });
    useShipmentFocus.getState().set(null);
  }, [focusId, shipment.id]);

  const sub = [
    t(`shipments.carrier.${shipment.carrier}`),
    shipment.title && shipment.merchant,
    shipment.orderRef && t("shipments.order", { ref: shipment.orderRef }),
  ].filter(Boolean);

  return (
    <article
      ref={ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-card border border-hairline bg-surface p-4 focus-visible:shadow-focus focus-visible:outline-hidden"
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-control bg-canvas text-muted">
          <Icon icon={ICONS.parcel} size="lg" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={headingId} className="line-clamp-2 text-body font-semibold break-words">
            {cardTitle(shipment, t)}
          </h3>
          <p className="truncate text-meta text-muted">{sub.join(" · ")}</p>
        </div>
        {/* Phone: own line under the title, so a long status never squeezes the name. */}
        <span className="max-sm:order-last max-sm:basis-full max-sm:pl-[52px]">
          <StatusTag shipment={shipment} />
        </span>
        <Menu
          align="end"
          items={[
            ...(marks.length > 0
              ? [
                  { heading: t("shipments.mark") },
                  ...marks.map((status) => ({
                    label: t(`shipments.status.${status}`),
                    onSelect: () => void actions.mark(shipment.id, status),
                  })),
                  "separator" as const,
                ]
              : []),
            { label: t("shipments.rename"), icon: ICONS.edit, onSelect: () => setRenaming(true) },
            ...(shipment.hidden
              ? []
              : [{ label: t("shipments.hide"), icon: ICONS.hide, onSelect: () => void actions.hide(shipment.id) }]),
            // Servers before 0.40 send no `merged` and can't merge.
            ...(shipment.merged
              ? [{ label: t("shipments.merge.action"), icon: ICONS.link, onSelect: () => setMerging(true) }]
              : []),
            "separator",
            { label: t("shipments.delete"), icon: ICONS.block, danger: true, onSelect: () => setDeleting(true) },
          ]}
          trigger={(menu) => (
            <IconButton
              icon={ICONS.more}
              size="sm"
              label={t("shipments.actions", { name: cardTitle(shipment, t) })}
              onClick={menu.toggle}
              aria-haspopup={menu["aria-haspopup"]}
              aria-expanded={menu["aria-expanded"]}
              aria-controls={menu["aria-controls"]}
            />
          )}
        />
      </div>

      {active && shipment.status !== "readyForPickup" && shipment.expected && (
        <p className="text-reading">
          <span className="text-muted">{t("shipments.expected")}</span>{" "}
          <span className="font-semibold">{whenText(shipment.expected, t, locale)}</span>
        </p>
      )}
      {!active && (
        <p className="text-meta text-muted">
          {t(`shipments.finished.${shipment.status}`, { date: dayText(finishedAt(shipment), t, locale) })}
        </p>
      )}

      {shipment.status === "returned" || shipment.status === "cancelled" ? null : <Progress shipment={shipment} />}

      {shipment.status === "readyForPickup" && shipment.pickup && (
        <Hint tone="info">
          <p className="font-semibold">
            {t(`shipments.pickup.${shipment.pickup.kind}`)}: {shipment.pickup.name}
          </p>
          {shipment.pickup.address && <p>{shipment.pickup.address}</p>}
          {shipment.pickup.until && (
            <p className="font-semibold">
              {t("shipments.pickup.until", {
                date: toDate(shipment.pickup.until).toLocaleDateString(locale, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                }),
              })}
            </p>
          )}
        </Hint>
      )}
      {shipment.status === "deliveryFailed" && <Hint tone="warning">{latest?.text || t("shipments.failedHint")}</Hint>}

      {shipment.number && (
        <p className="text-meta text-muted">
          {t("shipments.number")} <span className="selectable font-mono text-ink">{shipment.number}</span>
        </p>
      )}
      {(shipment.lookedUpAt || shipment.lookupError) && (
        <p className="text-caption text-muted">
          {shipment.lookedUpAt && (
            <>
              {t("shipments.lookup.at")}{" "}
              <time dateTime={shipment.lookedUpAt}>{agoText(shipment.lookedUpAt, locale)}</time>
            </>
          )}
          {shipment.lookedUpAt && shipment.lookupError && " · "}
          {shipment.lookupError && t(`shipments.lookup.error.${shipment.lookupError}`)}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {shipment.trackingUrl && (
          <a href={shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
            <Icon icon={ICONS.openExternal} size="sm" />
            {t("shipments.track")}
            <span className="sr-only">{t("shipments.newTab")}</span>
          </a>
        )}
        {shipment.shopTrackingUrl && (
          <a href={shipment.shopTrackingUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
            <Icon icon={ICONS.openExternal} size="sm" />
            {t("shipments.shop")}
            <span className="sr-only">{t("shipments.newTab")}</span>
          </a>
        )}
        {lookup && (
          <Button size="sm" icon={ICONS.refresh} busy={lookingUp} onClick={() => void lookUp()}>
            {t("shipments.lookup.now")}
          </Button>
        )}
        {shipment.hidden && (
          <Button size="sm" icon={ICONS.show} onClick={() => void actions.unhide(shipment.id)}>
            {t("shipments.unhide")}
          </Button>
        )}
      </div>

      {!!shipment.merged?.length && <MergedList shipment={shipment} />}

      <ShipmentMails shipment={shipment} />

      {shipment.events.length > 0 && (
        <details className="uwu-disclosure group text-meta" open={detail || undefined}>
          <summary className="cursor-pointer rounded-control font-semibold text-muted hover:text-ink">
            {t("shipments.history", { n: shipment.events.length })}
          </summary>
          <ol className="mt-2 flex flex-col gap-2 border-l border-hairline pl-3">
            {[...shipment.events].reverse().map((event, index) => (
              <li key={`${event.at}-${index}`}>
                <p className="text-ink">
                  {event.text || (event.status ? t(`shipments.status.${event.status}`) : "")}
                  {event.location && <span className="text-muted"> · {event.location}</span>}
                </p>
                <p className="text-caption text-muted">
                  <time dateTime={event.at}>
                    {new Date(event.at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
                  </time>{" "}
                  · <Provenance event={event} />
                </p>
              </li>
            ))}
          </ol>
        </details>
      )}

      {renaming && <RenameShipment shipment={shipment} onClose={() => setRenaming(false)} />}
      {deleting && <NotAParcel shipment={shipment} onClose={() => setDeleting(false)} />}
      {merging && <MergeShipment shipment={shipment} onClose={() => setMerging(false)} />}
    </article>
  );
}

/** The parcels put into this card, each with a way to take it out again. */
function MergedList({ shipment }: { shipment: Shipment }) {
  const { t } = useT();
  const actions = useShipmentActions();
  const [busy, setBusy] = useState<string | null>(null);
  const unmerge = async (otherId: string) => {
    setBusy(otherId);
    await actions.unmerge(shipment.id, otherId);
    setBusy(null);
  };
  return (
    <div className="flex flex-col gap-1.5 text-meta">
      <p className="font-semibold text-muted">{t("shipments.merge.list")}</p>
      <ul className="flex flex-col gap-1.5 border-l border-hairline pl-3">
        {shipment.merged!.map((other) => (
          <li key={other.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 flex-1 basis-56 break-words text-muted">
              {t(`shipments.carrier.${other.carrier}`)}
              {other.number && (
                <>
                  {" · "}
                  {other.trackingUrl ? (
                    <a href={other.trackingUrl} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>
                      <span className="font-mono">{other.number}</span>
                      <span className="sr-only"> {t("shipments.newTab")}</span>
                    </a>
                  ) : (
                    <span className="selectable font-mono text-ink">{other.number}</span>
                  )}
                </>
              )}
              {other.merchant && ` · ${other.merchant}`}
              {other.orderRef && ` · ${t("shipments.order", { ref: other.orderRef })}`}
            </span>
            <Button
              size="sm"
              variant="ghost"
              icon={ICONS.unlink}
              busy={busy === other.id}
              onClick={() => void unmerge(other.id)}
            >
              {t("shipments.merge.undo")}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Picks another card of the list to put into this one. */
function MergeShipment({ shipment, onClose }: { shipment: Shipment; onClose: () => void }) {
  const { t } = useT();
  const actions = useShipmentActions();
  const { data: shipments = [] } = useShipments();
  const others = shipments.filter((s) => s.id !== shipment.id);
  const [otherId, setOtherId] = useState(others[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const formId = useId();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!otherId) return;
    setBusy(true);
    if (await actions.merge(shipment.id, otherId)) onClose();
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("shipments.merge.title")}
      width="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy} disabled={!otherId}>
            {t("shipments.merge.button")}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-3 px-6 pt-1 pb-5" onSubmit={(event) => void submit(event)}>
        <p className="text-reading">{t("shipments.merge.body", { name: cardTitle(shipment, t) })}</p>
        {others.length === 0 ? (
          <p className="text-meta text-muted">{t("shipments.merge.none")}</p>
        ) : (
          <Field label={t("shipments.merge.other")}>
            {(id) => (
              <Select id={id} value={otherId} onChange={(event) => setOtherId(event.target.value)}>
                {others.map((other) => (
                  <option key={other.id} value={other.id}>
                    {[cardTitle(other, t), t(`shipments.carrier.${other.carrier}`), other.number]
                      .filter(Boolean)
                      .join(" · ")}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
      </form>
    </Dialog>
  );
}

/** "Kein Paket": the card goes, and the server makes none again from its mail (or its senders'). */
function NotAParcel({ shipment, onClose }: { shipment: Shipment; onClose: () => void }) {
  const { t } = useT();
  const actions = useShipmentActions();
  const [senders, setSenders] = useState(false);
  const checkId = useId();
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("shipments.deleteTitle")}
      width="sm"
      tone="warning"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              void actions.remove(shipment.id, senders);
            }}
          >
            {t("shipments.delete")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-6 pt-1 pb-5">
        <p className="text-reading">{t("shipments.deleteBody", { name: cardTitle(shipment, t) })}</p>
        {/* Servers before 0.40 (no `merged`) don't know the sender list. */}
        {shipment.merged && (
          <div className="flex items-start gap-2.5">
            <input
              id={checkId}
              type="checkbox"
              checked={senders}
              onChange={(event) => setSenders(event.target.checked)}
              className="mt-1 size-4 shrink-0"
            />
            <label htmlFor={checkId} className="text-reading">
              {t("shipments.ignoreSenders")}
            </label>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function RenameShipment({ shipment, onClose }: { shipment: Shipment; onClose: () => void }) {
  const { t } = useT();
  const actions = useShipmentActions();
  const [title, setTitle] = useState(shipment.title ?? "");
  const [busy, setBusy] = useState(false);
  const formId = useId();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    if (await actions.rename(shipment.id, title.trim() || null)) onClose();
    setBusy(false);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("shipments.rename")}
      width="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id={formId} className="px-6 pt-1 pb-5" onSubmit={(event) => void submit(event)}>
        <Field label={t("shipments.name")} hint={t("shipments.nameHint")}>
          {(id, describedBy) => (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              value={title}
              maxLength={200}
              autoFocus
              placeholder={shipment.merchant ?? ""}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/** `prefill`: from "Als Paket erkennen" when the mail named no number; the parcel links that mail. */
export function AddShipment({
  open,
  onClose,
  prefill,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  prefill?: { emailId: string; title: string; carrier: ShipmentCarrier | null };
  onAdded?: (id: string | null) => void;
}) {
  const { t } = useT();
  const actions = useShipmentActions();
  const [carrier, setCarrier] = useState<ShipmentCarrier>(prefill?.carrier ?? "dhl");
  const [number, setNumber] = useState("");
  const [title, setTitle] = useState(prefill?.title ?? "");
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState(false);
  const formId = useId();
  const close = () => {
    setNumber("");
    setTitle("");
    setMissing(false);
    onClose();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!number.trim()) {
      setMissing(true);
      return;
    }
    setBusy(true);
    const added = await actions.add({ carrier, number, title, ...(prefill ? { emailId: prefill.emailId } : {}) });
    if (added !== false) {
      onAdded?.(added);
      close();
    }
    setBusy(false);
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("shipments.add")}
      width="sm"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} busy={busy}>
            {t("shipments.addButton")}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4 px-6 pt-1 pb-5"
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        <Field label={t("shipments.carrierLabel")}>
          {(id) => (
            <Select id={id} value={carrier} onChange={(event) => setCarrier(event.target.value as ShipmentCarrier)}>
              {CARRIERS.map((value) => (
                <option key={value} value={value}>
                  {t(`shipments.carrier.${value}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("shipments.number")} error={missing ? t("shipments.numberMissing") : undefined}>
          {(id, describedBy) => (
            <TextInput
              id={id}
              aria-describedby={describedBy}
              aria-invalid={missing || undefined}
              required
              value={number}
              maxLength={64}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setNumber(event.target.value);
                setMissing(false);
              }}
            />
          )}
        </Field>
        <Field label={t("shipments.nameOptional")}>
          {(id) => (
            <TextInput id={id} value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
