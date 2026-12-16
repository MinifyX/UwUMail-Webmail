/**
 * Turning JMAP Contacts objects (RFC 9610, cards in JSContact, RFC 9553) into the shapes the
 * contacts view works with, and back.
 *
 * The editor shows a part of a card. Saving sends a patch of just that part, and entries the
 * editor knows (an email, a phone number) keep what it doesn't show, like labels and preferences,
 * so a card a phone made over CardDAV comes back with everything it had.
 */

import { normalizeReminders, sameReminders } from "@/lib/birthdays";
import type {
  AddressBookInfo,
  BirthdayReminder,
  Contact,
  ContactEmail,
  ContactInput,
  ContactKind,
  ContactPhone,
  ContactPostal,
  ContactPrm,
  ContactProfile,
  ContactRecord,
  HowMet,
} from "../types";

export interface JmapAddressBook {
  id: string;
  name: string;
  sortOrder?: number;
  isDefault?: boolean;
  myRights?: { mayWrite?: boolean; mayDelete?: boolean } | null;
}

type Json = Record<string, unknown>;

/** A card as the server sends it, with the properties asked for. */
export interface JmapCard extends Json {
  id: string;
  addressBookIds?: Record<string, boolean>;
}

/** What the contacts view reads of a card; `vCard` and the rest stay on the server. */
export const CARD_PROPERTIES = [
  "id",
  "addressBookIds",
  "kind",
  "name",
  "organizations",
  "titles",
  "emails",
  "phones",
  "addresses",
  "anniversaries",
  "notes",
  "media",
  "uwuReminders",
];

/** What the PRM adds, asked for only with `urn:uwumail:jmap:prm` (an older server refuses them). */
export const PRM_CARD_PROPERTIES = [
  "nicknames",
  "speakToAs",
  "onlineServices",
  "links",
  "uwuFavorite",
  "uwuArchived",
  "uwuTags",
  "uwuStayInTouchDays",
  "uwuHowMet",
  "uwuFood",
  "uwuLastContact",
  "uwuStayInTouchDue",
  "uwuVcardBlobId",
];

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const entries = (value: unknown): [string, Json][] =>
  isObject(value) ? Object.entries(value).filter((entry): entry is [string, Json] => isObject(entry[1])) : [];

export function toAddressBookInfo(book: JmapAddressBook, accountId: string): AddressBookInfo {
  return {
    id: book.id,
    accountId,
    name: book.name,
    isDefault: book.isDefault === true,
    sortOrder: book.sortOrder ?? 0,
    mayDelete: book.myRights?.mayDelete !== false,
  };
}

// ------------------------------------------------------------------------------------------------
// Reading

function kindOf(entry: Json): ContactKind {
  const contexts = isObject(entry.contexts) ? entry.contexts : {};
  if (contexts.work === true) return "work";
  if (contexts.private === true) return "home";
  return "other";
}

function phoneKindOf(entry: Json): ContactPhone["kind"] {
  const features = isObject(entry.features) ? entry.features : {};
  return features.mobile === true ? "mobile" : kindOf(entry);
}

/** Address component kinds that make up the street line, in JSContact's words. */
const STREET_KINDS = new Set([
  "name",
  "number",
  "block",
  "building",
  "floor",
  "apartment",
  "room",
  "extension",
  "direction",
  "subdistrict",
  "district",
  "postOfficeBox",
]);

function components(value: unknown): { kind: string; value: string }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isObject)
    .map((part) => ({ kind: text(part.kind), value: text(part.value) }))
    .filter((part) => part.kind !== "separator" && part.value !== "");
}

function toPostal(id: string, entry: Json): ContactPostal {
  const parts = components(entry.components);
  const of = (kind: string) =>
    parts
      .filter((part) => part.kind === kind)
      .map((part) => part.value)
      .join(" ");
  const street = parts
    .filter((part) => STREET_KINDS.has(part.kind))
    .map((part) => part.value)
    .join(" ");
  return {
    id,
    // Without components, the whole address is in `full`.
    street: parts.length === 0 ? text(entry.full) : street,
    postcode: of("postcode"),
    locality: of("locality"),
    region: of("region"),
    country: of("country"),
    kind: kindOf(entry),
  };
}

function two(value: unknown): string {
  return typeof value === "number" ? String(value).padStart(2, "0") : "";
}

/** The card's date of a kind (birth, wedding) and its key; a birthday without a year is "--MM-DD". */
function dateOf(card: Json, kind: "birth" | "wedding"): { key: string; date: string } | null {
  for (const [key, entry] of entries(card.anniversaries)) {
    if (entry.kind !== kind || !isObject(entry.date)) continue;
    const date = entry.date;
    if (typeof date.utc === "string") return { key, date: date.utc.slice(0, 10) };
    if (typeof date.month !== "number" || typeof date.day !== "number") continue;
    const year = typeof date.year === "number" ? String(date.year).padStart(4, "0") : "-";
    return { key, date: `${year}-${two(date.month)}-${two(date.day)}` };
  }
  return null;
}

function birthdayOf(card: Json): { key: string; date: string } | null {
  return dateOf(card, "birth");
}

/** The card's birthday reminders (the server's `uwuReminders`), the ones that make sense. */
function remindersOf(card: Json): BirthdayReminder[] {
  if (!Array.isArray(card.uwuReminders)) return [];
  return normalizeReminders(
    card.uwuReminders
      .filter(isObject)
      .map((entry) => ({ daysBefore: entry.daysBefore, time: entry.time }))
      .filter(
        (entry): entry is BirthdayReminder =>
          typeof entry.daysBefore === "number" &&
          Number.isInteger(entry.daysBefore) &&
          entry.daysBefore >= 0 &&
          entry.daysBefore <= 28 &&
          typeof entry.time === "string" &&
          /^([01]\d|2[0-3]):[0-5]\d$/.test(entry.time),
      ),
  );
}

function firstText(map: unknown, field: string): { key: string; value: string } | null {
  const first = entries(map)[0];
  return first ? { key: first[0], value: text(first[1][field]) } : null;
}

/** Given and surname of a card; a card with only a full name has it split at its last space. */
function nameParts(card: Json): { given: string; surname: string; full: string } {
  const name = isObject(card.name) ? card.name : {};
  const parts = components(name.components);
  const of = (kind: string) =>
    parts
      .filter((part) => part.kind === kind)
      .map((part) => part.value)
      .join(" ");
  const full = text(name.full).trim();
  if (parts.length === 0 && full) {
    const space = full.lastIndexOf(" ");
    return space < 0
      ? { given: full, surname: "", full }
      : { given: full.slice(0, space), surname: full.slice(space + 1), full };
  }
  return { given: of("given"), surname: of("surname"), full };
}

/**
 * Whether a picture's URI is one the webmail shows: a picture inside the card, or a web link the
 * server fetches for it (see contactPhotoSource). Anything else is left alone.
 */
function showablePhoto(uri: string): boolean {
  return /^data:image\//i.test(uri) || /^https:\/\/[^\s]+$/i.test(uri);
}

/**
 * Where the browser loads a contact photo from: a `data:` picture as it is, an `https:` link only
 * through the server's picture proxy — loaded directly, it would tell that site who looks at the
 * contact, and when. Null when it can't be shown that way.
 */
export function contactPhotoSource(uri: string, proxy: ((url: string) => string | null) | null): string | null {
  const trimmed = uri.trim();
  if (/^data:image\//i.test(trimmed)) return trimmed;
  if (!/^https:\/\/[^\s]+$/i.test(trimmed) || !proxy) return null;
  const proxied = proxy(trimmed);
  // The proxy is on the page's own origin; anything else would be the link itself again.
  return proxied && proxied.startsWith("/") && !proxied.startsWith("//") ? proxied : null;
}

/** The card's picture and its key in `media`: the first photo the webmail can show. */
function photoEntry(card: Json): { key: string; uri: string } | null {
  for (const [key, entry] of entries(card.media)) {
    const uri = text(entry.uri).trim();
    if (entry.kind === "photo" && showablePhoto(uri)) return { key, uri };
  }
  return null;
}

function photoOf(card: Json): string | null {
  return photoEntry(card)?.uri ?? null;
}

export function toContactRecord(card: JmapCard, accountId: string): ContactRecord {
  const { given, surname, full } = nameParts(card);
  const organization = firstText(card.organizations, "name")?.value ?? "";
  const emails: ContactEmail[] = entries(card.emails).map(([id, entry]) => ({
    id,
    address: text(entry.address),
    kind: kindOf(entry),
  }));
  const displayName = full || [given, surname].filter(Boolean).join(" ") || organization || emails[0]?.address || "";
  return {
    id: card.id,
    accountId,
    addressBookId: Object.keys(card.addressBookIds ?? {}).find((id) => card.addressBookIds?.[id]) ?? "",
    displayName,
    given,
    surname,
    organization,
    title: firstText(card.titles, "name")?.value ?? "",
    emails,
    phones: entries(card.phones).map(([id, entry]) => ({ id, number: text(entry.number), kind: phoneKindOf(entry) })),
    addresses: entries(card.addresses).map(([id, entry]) => toPostal(id, entry)),
    birthday: birthdayOf(card)?.date ?? null,
    anniversary: dateOf(card, "wedding")?.date ?? null,
    reminders: remindersOf(card),
    note: firstText(card.notes, "note")?.value ?? "",
    photo: photoOf(card),
    isGroup: card.kind === "group",
    ...("uwuFavorite" in card ? { profile: profileOf(card), prm: prmOf(card) } : {}),
  };
}

const nullableText = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

function firstOrganization(card: Json): [string, Json] | undefined {
  return entries(card.organizations)[0];
}

function profileOf(card: Json): ContactProfile {
  const units = firstOrganization(card)?.[1].units;
  const speak = isObject(card.speakToAs) ? card.speakToAs : {};
  return {
    nicknames: entries(card.nicknames)
      .map(([, entry]) => text(entry.name))
      .filter(Boolean),
    pronouns: nullableText(entries(speak.pronouns)[0]?.[1].pronouns),
    socialProfiles: entries(card.onlineServices).map(([, entry]) => ({
      service: text(entry.service),
      user: text(entry.user),
      uri: text(entry.uri),
    })),
    websites: entries(card.links)
      .map(([, entry]) => text(entry.uri))
      .filter(Boolean),
    department: Array.isArray(units) && isObject(units[0]) ? nullableText(units[0].name) : null,
  };
}

function howMetOf(value: unknown): HowMet | null {
  if (!isObject(value)) return null;
  return {
    date: nullableText(value.date),
    context: nullableText(value.context),
    introducedBy: nullableText(value.introducedBy),
    introducedByName: nullableText(value.introducedByName),
  };
}

function prmOf(card: Json): ContactPrm {
  const last = card.uwuLastContact;
  const source = isObject(last) ? text(last.source) : "";
  return {
    favorite: card.uwuFavorite === true,
    archived: card.uwuArchived === true,
    tags: Array.isArray(card.uwuTags) ? card.uwuTags.filter((tag): tag is string => typeof tag === "string") : [],
    stayInTouchDays: typeof card.uwuStayInTouchDays === "number" ? card.uwuStayInTouchDays : null,
    howMet: howMetOf(card.uwuHowMet),
    food: nullableText(card.uwuFood),
    lastContact:
      isObject(last) && typeof last.date === "string" && ["mail", "event", "activity", "channel"].includes(source)
        ? {
            date: last.date,
            source: source as "mail" | "event" | "activity" | "channel",
            ...(source === "channel" && typeof last.channelId === "string" ? { channelId: last.channelId } : {}),
          }
        : null,
    stayInTouchDue: nullableText(card.uwuStayInTouchDue),
    vcardBlobId: nullableText(card.uwuVcardBlobId),
  };
}

/** The tags as the server takes them: trimmed, without empty ones or doubles, at most 50. */
export function cleanTags(tags: string[]): string[] {
  return [...new Set(tags.map((tag) => tag.trim().slice(0, 64)).filter(Boolean))].slice(0, 50);
}

/** How we met as the server takes it: null when nothing is said, one introducer at most. */
export function cleanHowMet(howMet: HowMet | null): HowMet | null {
  if (!howMet) return null;
  const clean = {
    date: howMet.date?.trim() || null,
    context: howMet.context?.trim() || null,
    introducedBy: howMet.introducedBy || null,
    introducedByName: howMet.introducedBy ? null : howMet.introducedByName?.trim() || null,
  };
  return Object.values(clean).some(Boolean) ? clean : null;
}

const numbered = (prefix: string, list: Json[]): Json | null =>
  list.length > 0 ? Object.fromEntries(list.map((entry, index) => [`${prefix}${index + 1}`, entry])) : null;

/** The vCard fields of the PRM into a create (`card` is {}) or a patch of `card`. */
function profilePatch(patch: Json, card: Json, profile: ContactProfile) {
  const before = profileOf(card);
  const nicknames = profile.nicknames.map((name) => name.trim()).filter(Boolean);
  if (!same(nicknames, before.nicknames))
    patch.nicknames = numbered(
      "n",
      nicknames.map((name) => ({ name })),
    );
  const pronouns = profile.pronouns?.trim() || null;
  if (pronouns !== before.pronouns) {
    const map = pronouns ? { p1: { pronouns } } : null;
    if (isObject(card.speakToAs)) patch["speakToAs/pronouns"] = map;
    else if (map) patch.speakToAs = { pronouns: map };
  }
  const social = profile.socialProfiles
    .map((entry) => ({ service: entry.service.trim(), user: entry.user.trim(), uri: entry.uri.trim() }))
    .filter((entry) => entry.user || entry.uri);
  if (!same(social, before.socialProfiles)) {
    patch.onlineServices = numbered(
      "s",
      social.map((entry) => Object.fromEntries(Object.entries(entry).filter(([, value]) => value))),
    );
  }
  const websites = profile.websites.map((uri) => uri.trim()).filter(Boolean);
  if (!same(websites, before.websites))
    patch.links = numbered(
      "l",
      websites.map((uri) => ({ uri })),
    );
  const department = profile.department?.trim() || null;
  if (department !== before.department) {
    const units = department ? [{ name: department }] : null;
    const whole = patch.organizations;
    const org = firstOrganization(card);
    if (isObject(whole)) {
      // The organization is new in this patch too.
      const first = Object.values(whole)[0];
      if (isObject(first)) first.units = units;
    } else if (org && isObject(patch[`organizations/${segment(org[0])}`])) {
      (patch[`organizations/${segment(org[0])}`] as Json).units = units;
    } else if (org && patch[`organizations/${segment(org[0])}`] === null) {
      if (units) patch[`organizations/${segment(org[0])}`] = { units };
    } else if (org) {
      patch[`organizations/${segment(org[0])}/units`] = units;
    } else if (units) {
      patch.organizations = { o1: { units } };
    }
  }
}

/** The addresses of cards as composer suggestions, one per email. */
export function contactSuggestions(cards: JmapCard[], accountId: string): Contact[] {
  return cards.flatMap((card) => {
    const contact = toContactRecord(card, accountId);
    return contact.emails
      .filter((email) => email.address)
      .map((email) => ({
        name: contact.displayName && contact.displayName !== email.address ? contact.displayName : undefined,
        email: email.address,
        timesContacted: 0,
      }));
  });
}

// ------------------------------------------------------------------------------------------------
// Writing

function contextsFor(kind: ContactKind): Json | undefined {
  if (kind === "work") return { work: true };
  if (kind === "home") return { private: true };
  return undefined;
}

/** An entry with a new kind; what else it had stays. */
function withKind(entry: Json, kind: ContactKind): Json {
  const next = { ...entry };
  const contexts = contextsFor(kind);
  if (contexts) next.contexts = contexts;
  else delete next.contexts;
  return next;
}

function freeKey(taken: Set<string>, prefix: string): string {
  for (let n = 1; ; n++) {
    const key = `${prefix}${n}`;
    if (!taken.has(key)) {
      taken.add(key);
      return key;
    }
  }
}

/** A map of entries from the editor's list: known ones from the card with the changes, new ones fresh. */
function entryMap<T extends { id: string }>(
  original: unknown,
  list: T[],
  prefix: string,
  keep: (item: T) => boolean,
  change: (entry: Json | null, item: T) => Json,
): Json | null {
  const before = new Map(entries(original));
  const taken = new Set(before.keys());
  const out: Json = {};
  for (const item of list.filter(keep)) {
    const existing = item.id ? before.get(item.id) : undefined;
    const key = existing ? item.id : freeKey(taken, prefix);
    out[key] = change(existing ?? null, item);
  }
  return Object.keys(out).length > 0 ? out : null;
}

function emailEntries(original: unknown, list: ContactEmail[]): Json | null {
  return entryMap(
    original,
    list,
    "e",
    (email) => email.address.trim() !== "",
    (entry, email) => {
      const base = entry ?? {};
      const next = kindOf(base) === email.kind && entry ? { ...base } : withKind(base, email.kind);
      next.address = email.address.trim();
      return next;
    },
  );
}

function phoneEntries(original: unknown, list: ContactPhone[]): Json | null {
  return entryMap(
    original,
    list,
    "p",
    (phone) => phone.number.trim() !== "",
    (entry, phone) => {
      const base = entry ?? {};
      let next: Json = { ...base };
      if (!entry || phoneKindOf(base) !== phone.kind) {
        const features = isObject(base.features) ? { ...base.features } : {};
        if (phone.kind === "mobile") {
          next.features = { ...features, mobile: true };
        } else {
          delete features.mobile;
          if (Object.keys(features).length > 0) next.features = features;
          else delete next.features;
          next = withKind(next, phone.kind);
        }
      }
      next.number = phone.number.trim();
      return next;
    },
  );
}

function postalEntries(original: unknown, list: ContactPostal[]): Json | null {
  const before = new Map(entries(original));
  return entryMap(
    original,
    list,
    "a",
    (postal) => [postal.street, postal.postcode, postal.locality, postal.region, postal.country].some((v) => v.trim()),
    (entry, postal) => {
      if (!entry)
        return { ...(contextsFor(postal.kind) ? { contexts: contextsFor(postal.kind) } : {}), ...parts(postal) };
      const was = toPostal(postal.id, before.get(postal.id) ?? entry);
      const same = (["street", "postcode", "locality", "region", "country"] as const).every(
        (field) => was[field] === postal[field].trim(),
      );
      const next = was.kind === postal.kind ? { ...entry } : withKind(entry, postal.kind);
      if (same) return next;
      delete next.full;
      delete next.isOrdered;
      delete next.defaultSeparator;
      return { ...next, ...parts(postal) };
    },
  );
}

function parts(postal: ContactPostal): Json {
  const list = [
    ["name", postal.street],
    ["postcode", postal.postcode],
    ["locality", postal.locality],
    ["region", postal.region],
    ["country", postal.country],
  ]
    .map(([kind, value]) => ({ kind: kind!, value: value!.trim() }))
    .filter((part) => part.value !== "");
  return { components: list };
}

/** The order name components are written in when the editor makes the name anew. */
const NAME_ORDER = ["title", "given", "given2", "surname", "surname2", "generation", "credential"];

function nameFor(original: unknown, given: string, surname: string, fallback: string): Json {
  const name = isObject(original) ? { ...original } : {};
  const kept = (Array.isArray(name.components) ? name.components : [])
    .filter(isObject)
    .filter((part) => part.kind !== "given" && part.kind !== "surname" && part.kind !== "separator");
  const added = [
    ...(given ? [{ kind: "given", value: given }] : []),
    ...(surname ? [{ kind: "surname", value: surname }] : []),
  ];
  const rank = (kind: unknown) => {
    const index = NAME_ORDER.indexOf(text(kind));
    return index < 0 ? NAME_ORDER.length : index;
  };
  const list = [...kept, ...added].sort((a, b) => rank(a.kind) - rank(b.kind));
  delete name.isOrdered;
  delete name.defaultSeparator;
  if (list.length > 0) name.components = list;
  else delete name.components;
  // vCard needs a full name (FN); it follows the parts, or what else names the contact.
  name.full =
    list
      .map((part) => text(part.value))
      .filter(Boolean)
      .join(" ") || fallback;
  return name;
}

function birthdayDate(date: string): Json | null {
  const match = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [, year, month, day] = match;
  return {
    "@type": "PartialDate",
    ...(year !== "-" ? { year: Number(year) } : {}),
    month: Number(month),
    day: Number(day),
  };
}

/**
 * A key from the server's card as one segment of a patch path (RFC 8620 §5.3, JSON Pointer): `~`
 * and `/` escaped, so a key can't address another path of the card (security-audit W-38).
 */
function segment(key: string): string {
  return key.replace(/~/g, "~0").replace(/\//g, "~1");
}

/** A single text entry (organization, title, note): changed in place, added or removed. */
function singleText(patch: Json, card: Json, property: string, field: string, value: string, prefix: string) {
  const first = firstText(card[property], field);
  const wanted = value.trim();
  if ((first?.value ?? "") === wanted) return;
  if (first && wanted) patch[`${property}/${segment(first.key)}/${field}`] = wanted;
  else if (first) patch[`${property}/${segment(first.key)}`] = null;
  else if (isObject(card[property])) patch[`${property}/${prefix}1`] = { [field]: wanted };
  else patch[property] = { [`${prefix}1`]: { [field]: wanted } };
}

/** A media entry for a picture the editor made; what the card's old entry said besides stays. */
function photoMedia(uri: string, before: Json = {}): Json {
  const next: Json = { ...before, kind: "photo", uri };
  const mediaType = /^data:([\w.+-]+\/[\w.+-]+)[;,]/i.exec(uri)?.[1]?.toLowerCase();
  if (mediaType) next.mediaType = mediaType;
  else delete next.mediaType;
  return next;
}

/**
 * Puts the editor's picture into the card: it replaces the photo the webmail showed, and every
 * other photo goes, so no older one wins elsewhere (the server's sender pictures take the first).
 * Media that aren't photos (logos, sounds) stay. `null` removes the photos.
 */
function photoPatch(patch: Json, card: Json, photo: string | null) {
  const photos = entries(card.media).filter(([, entry]) => entry.kind === "photo");
  const shown = photoEntry(card);
  if (photo === null) {
    for (const [key] of photos) patch[`media/${segment(key)}`] = null;
    return;
  }
  if (shown?.uri === photo && photos.length === 1) return;
  const replaced = shown ? photos.find(([key]) => key === shown.key) : photos[0];
  for (const [key] of photos) if (key !== replaced?.[0]) patch[`media/${segment(key)}`] = null;
  if (replaced) patch[`media/${segment(replaced[0])}`] = photoMedia(photo, replaced[1]);
  else if (isObject(card.media)) patch[`media/${freeKey(new Set(Object.keys(card.media)), "p")}`] = photoMedia(photo);
  else patch.media = { p1: photoMedia(photo) };
}

/** What names a contact when it has no name: its organization or its first address. */
function fallbackName(input: ContactInput): string {
  return input.organization.trim() || input.emails.find((e) => e.address.trim())?.address.trim() || "";
}

/** A new card from the editor. */
export function cardFromInput(input: ContactInput): Json {
  const given = input.given.trim();
  const surname = input.surname.trim();
  const card: Json = {
    "@type": "Card",
    version: "1.0",
    kind: "individual",
    addressBookIds: { [input.addressBookId]: true },
    name: nameFor(null, given, surname, fallbackName(input)),
  };
  const patch: Json = {};
  singleText(patch, {}, "organizations", "name", input.organization, "o");
  singleText(patch, {}, "titles", "name", input.title, "t");
  singleText(patch, {}, "notes", "note", input.note, "n");
  Object.assign(card, patch);
  const emails = emailEntries(null, input.emails);
  const phones = phoneEntries(null, input.phones);
  const addresses = postalEntries(null, input.addresses);
  if (emails) card.emails = emails;
  if (phones) card.phones = phones;
  if (addresses) card.addresses = addresses;
  const birthday = input.birthday ? birthdayDate(input.birthday) : null;
  const anniversary = input.anniversary ? birthdayDate(input.anniversary) : null;
  if (birthday || anniversary) {
    card.anniversaries = {
      ...(birthday ? { b1: { kind: "birth", date: birthday } } : {}),
      ...(anniversary ? { w1: { kind: "wedding", date: anniversary } } : {}),
    };
  }
  if (input.reminders?.length) card.uwuReminders = normalizeReminders(input.reminders);
  if (input.photo) card.media = { p1: photoMedia(input.photo) };
  if (input.profile) {
    const patch: Json = { ...(isObject(card.organizations) ? { organizations: card.organizations } : {}) };
    profilePatch(patch, {}, input.profile);
    for (const [key, value] of Object.entries(patch)) if (value !== null) card[key] = value;
  }
  if (input.prm) Object.assign(card, privatePatch({}, input.prm));
  return card;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The patch that turns `card` into what the editor saved; only what changed is in it. */
export function patchFromInput(card: JmapCard, input: ContactInput): Json {
  const before = toContactRecord(card, "");
  const patch: Json = {};
  const given = input.given.trim();
  const surname = input.surname.trim();
  if (given !== before.given || surname !== before.surname) {
    patch.name = nameFor(card.name, given, surname, fallbackName(input));
  }
  singleText(patch, card, "organizations", "name", input.organization, "o");
  singleText(patch, card, "titles", "name", input.title, "t");
  singleText(patch, card, "notes", "note", input.note, "n");
  for (const [property, next] of [
    ["emails", emailEntries(card.emails, input.emails)],
    ["phones", phoneEntries(card.phones, input.phones)],
    ["addresses", postalEntries(card.addresses, input.addresses)],
  ] as const) {
    if (!same(next, isObject(card[property]) && Object.keys(card[property]).length > 0 ? card[property] : null)) {
      patch[property] = next;
    }
  }
  const taken = new Set(isObject(card.anniversaries) ? Object.keys(card.anniversaries) : []);
  const hadDates = taken.size > 0;
  const datePatch = (kind: "birth" | "wedding", wanted: string | null, prefix: string) => {
    const current = dateOf(card, kind);
    const date = wanted ? birthdayDate(wanted) : null;
    if (current && date) patch[`anniversaries/${segment(current.key)}/date`] = date;
    else if (current) patch[`anniversaries/${segment(current.key)}`] = null;
    else if (date && hadDates) patch[`anniversaries/${freeKey(taken, prefix)}`] = { kind, date };
    else if (date) {
      // Both new at once go into one new map.
      const whole = (patch.anniversaries as Json | undefined) ?? {};
      whole[freeKey(taken, prefix)] = { kind, date };
      patch.anniversaries = whole;
    }
  };
  if (input.birthdayChanged && input.birthday !== before.birthday) datePatch("birth", input.birthday, "b");
  if (input.anniversaryChanged && (input.anniversary ?? null) !== (before.anniversary ?? null)) {
    datePatch("wedding", input.anniversary ?? null, "w");
  }
  if (input.reminders !== undefined && !sameReminders(input.reminders, before.reminders ?? [])) {
    patch.uwuReminders = input.reminders.length > 0 ? normalizeReminders(input.reminders) : null;
  }
  if (input.photo !== undefined) photoPatch(patch, card, input.photo);
  if (input.addressBookId && input.addressBookId !== before.addressBookId) {
    patch.addressBookIds = { [input.addressBookId]: true };
  }
  if (input.profile) profilePatch(patch, card, input.profile);
  if (input.prm) Object.assign(patch, privatePatch(card, input.prm));
  return patch;
}

/** The `uwu*` keys the editor changed; an empty card for a new one. */
function privatePatch(card: Json, wanted: NonNullable<ContactInput["prm"]>): Json {
  const patch: Json = {};
  const tags = cleanTags(wanted.tags);
  if (!same(tags, Array.isArray(card.uwuTags) ? card.uwuTags : [])) patch.uwuTags = tags;
  const howMet = cleanHowMet(wanted.howMet);
  if (!same(howMet, howMetOf(card.uwuHowMet))) patch.uwuHowMet = howMet;
  const food = wanted.food?.trim() || null;
  if (food !== nullableText(card.uwuFood)) patch.uwuFood = food;
  return patch;
}
