/**
 * Space over UwUMail's JMAP extension `urn:uwumail:jmap:space` (`SpaceNote`, `Journal`,
 * `SpaceTask`, `Space/capture`). See the server's docs/jmap-space.md.
 */

import { SPACE_LIST_LIMIT } from "@/lib/space";
import { JMAP_ID } from "@/push/shared";
import { BackendError } from "../backend";
import { assistError } from "./assist";
import { CALENDARS, call, CONTACTS, CORE, JmapMethodError, MAIL, one, responseOf, type JmapSession } from "./client";
import { toContactRecord, type JmapCard } from "./contacts";
import type {
  JournalEntry,
  JournalFilter,
  JournalInput,
  SpaceBucket,
  SpaceLink,
  SpaceLinkedItem,
  SpaceLinkInfo,
  SpaceLinkType,
  SpaceNote,
  SpaceNoteFilter,
  SpaceNoteInput,
  SpaceResult,
  SpaceReview,
  SpaceSortError,
  SpaceSupport,
  SpaceTask,
  SpaceTaskInput,
  YearReview,
} from "../types";

export const SPACE = "urn:uwumail:jmap:space";
const USING = [CORE, SPACE];
/** The server's maxObjectsInGet and maxObjectsInSet. */
const MAX_OBJECTS = 500;

type Json = Record<string, unknown>;
type SetError = { type: string; description?: string; existingId?: string };
interface SetResponse {
  created?: Record<string, { id: string }>;
  notCreated?: Record<string, SetError>;
  notUpdated?: Record<string, SetError>;
  notDestroyed?: Record<string, SetError>;
}

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const textOrNull = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const numberOr = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
const BUCKETS: readonly SpaceBucket[] = ["inbox", "today", "soon", "planned", "someday"];
const SORT_ERRORS: readonly SpaceSortError[] = ["nothingFound", "overQuota", "unavailable", "failed"];
const MADE = ["SpaceTask", "CalendarEvent", "SpaceNote", "Journal"] as const;
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const LINK_TYPES: readonly SpaceLinkType[] = ["contact", "email", "event", "document"];

/** `links` (or `suggestedLinks`): the known types with an id; the rest is left out. */
export function toLinks(value: unknown): SpaceLink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((link) => {
    if (!isObject(link) || typeof link.id !== "string" || link.id === "") return [];
    const type = LINK_TYPES.find((known) => known === link.type);
    return type ? [{ type, id: link.id }] : [];
  });
}

/** The evening review (docs/jmap-space.md#evening-review) of the own account only; null otherwise. */
export function spaceReview(object: Json, accountId: string): SpaceReview | null {
  if (object["@type"] !== "SpaceReview" || object.accountId !== accountId || typeof object.date !== "string")
    return null;
  const done = strings(object.done);
  return {
    date: object.date,
    done,
    doneCount: numberOr(object.doneCount, done.length),
    left: numberOr(object.left, 0),
  };
}

/** The December offer of a year review (docs/jmap-space.md#year-review) of the own account only; null otherwise. */
export function spaceYearReview(object: Json, accountId: string): { year: number } | null {
  if (object["@type"] !== "SpaceYearReview" || object.accountId !== accountId || !isYear(object.year)) return null;
  return { year: object.year };
}

export const isYear = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1970 && value <= 9999;

/** A journal entry's `review`, as far as it can be read; null when it isn't one. */
export function toYearReview(value: unknown): YearReview | null {
  if (!isObject(value)) return null;
  const years = Array.isArray(value.years) ? value.years.filter(isYear) : [];
  return {
    years,
    pending: value.pending === true,
    error: SORT_ERRORS.find((error) => error === value.error) ?? null,
    counts: (Array.isArray(value.counts) ? value.counts : []).flatMap((count) =>
      isObject(count) && isYear(count.year)
        ? [
            {
              year: count.year,
              done: numberOr(count.done, 0),
              notes: numberOr(count.notes, 0),
              entries: numberOr(count.entries, 0),
            },
          ]
        : [],
    ),
    summary: text(value.summary),
    themes: strings(value.themes),
    people: strings(value.people),
    highlights: strings(value.highlights),
    comparison: textOrNull(value.comparison),
  };
}

/** A pushed task reminder (docs/jmap-space.md#reminders) of the own account only; null otherwise. */
export function spaceReminder(object: Json, accountId: string): { taskId: string; title: string } | null {
  if (object.accountId !== accountId || typeof object.spaceTaskId !== "string" || !JMAP_ID.test(object.spaceTaskId))
    return null;
  return { taskId: object.spaceTaskId, title: text(object.title) };
}

/** One entry of a note's `results`; null for a kind this webmail doesn't know. Titles come later. */
export function toSpaceResult(value: unknown): SpaceResult | null {
  if (!isObject(value)) return null;
  if (value.type === "EventSuggestion" && typeof value.start === "string")
    return {
      type: "EventSuggestion",
      title: text(value.title),
      notes: text(value.notes),
      start: value.start,
      end: textOrNull(value.end),
      people: strings(value.people),
      suggestedLinks: toLinks(value.suggestedLinks),
    };
  const type = MADE.find((kind) => kind === value.type);
  if (!type || typeof value.id !== "string") return null;
  if (type === "SpaceTask") return { type, id: value.id, title: null, suggestedLinks: toLinks(value.suggestedLinks) };
  // The journal's result says the text it added; the others are looked up (`withTitles`).
  return { type, id: value.id, title: type === "Journal" ? textOrNull(value.text) : null };
}

/** Null without the capability (no CalDAV for the account): then nothing about Space shows. */
export function spaceSupport(
  session: Pick<JmapSession, "capabilities" | "accounts" | "accountId">,
): SpaceSupport | null {
  if (!(SPACE in session.capabilities)) return null;
  const capability = session.accounts[session.accountId]?.accountCapabilities[SPACE];
  if (!isObject(capability)) return null;
  const offered = strings(capability.linkTypes);
  return {
    maxTextChars: numberOr(capability.maxTextChars, 100_000),
    maxTitleChars: numberOr(capability.maxTitleChars, 1000),
    maxTags: numberOr(capability.maxTags, 50),
    maxTagChars: numberOr(capability.maxTagChars, 64),
    maxPhotos: numberOr(capability.maxPhotos, 0),
    maxPhotoBytes: numberOr(capability.maxPhotoBytes, 0),
    maxLinks: numberOr(capability.maxLinks, 0),
    // An older server (phase 2) takes no links: then nothing offers them.
    linkTypes: LINK_TYPES.filter((type) => offered.includes(type)),
  };
}

export function toSpaceNote(value: unknown): SpaceNote | null {
  if (!isObject(value) || typeof value.id !== "string") return null;
  return {
    id: value.id,
    state: value.state === "inbox" || value.state === "processed" ? value.state : "note",
    text: text(value.text),
    tags: strings(value.tags),
    pinned: value.pinned === true,
    links: toLinks(value.links),
    sourceNoteId: textOrNull(value.sourceNoteId),
    results: Array.isArray(value.results)
      ? value.results.map(toSpaceResult).filter((result): result is SpaceResult => result !== null)
      : [],
    sortError: SORT_ERRORS.find((error) => error === value.sortError) ?? null,
    createdAt: text(value.createdAt),
    updatedAt: text(value.updatedAt),
  };
}

export function toJournalEntry(value: unknown): JournalEntry | null {
  if (!isObject(value) || typeof value.id !== "string" || typeof value.date !== "string") return null;
  return {
    id: value.id,
    date: value.date,
    text: text(value.text),
    private: value.private === true,
    mood: typeof value.mood === "number" && value.mood >= 1 && value.mood <= 5 ? value.mood : null,
    prompt: textOrNull(value.prompt),
    photos: strings(value.photos),
    links: toLinks(value.links),
    review: toYearReview(value.review),
    createdAt: text(value.createdAt),
    updatedAt: text(value.updatedAt),
  };
}

export function toSpaceTask(value: unknown): SpaceTask | null {
  if (!isObject(value) || typeof value.id !== "string") return null;
  return {
    id: value.id,
    title: text(value.title),
    notes: text(value.notes),
    due: textOrNull(value.due),
    bucket: BUCKETS.find((b) => b === value.bucket) ?? "inbox",
    done: value.done === true,
    order: typeof value.order === "number" ? value.order : null,
    parentId: textOrNull(value.parentId),
    alert: textOrNull(value.alert),
    completedAt: textOrNull(value.completedAt),
    links: toLinks(value.links),
    updatedAt: text(value.updatedAt),
  };
}

/** The first line of a text, for a title. */
const firstLine = (value: string) => value.trim().split("\n")[0] ?? "";

/** A refused set, in the codes the views explain; the server's words stay in the message. */
export function spaceSetError(problem: SetError): BackendError {
  const description = problem.description ?? problem.type;
  switch (problem.type) {
    case "notFound":
      return new BackendError("not_found", description);
    case "alreadyExists":
      return new BackendError("invalid_input", "alreadyExists");
    case "invalidProperties":
      return new BackendError("invalid_input", description);
    case "overQuota":
    case "forbidden":
      return new BackendError("forbidden", description);
    default:
      return new BackendError("internal", description);
  }
}

/** The calls behind Space, each one for the account `accountId`. */
export class SpaceApi {
  constructor(private readonly accountId: () => string) {}

  private one<T>(name: string, args: Json): Promise<T> {
    return one<T>(name, { accountId: this.accountId(), ...args }, USING);
  }

  /** `/query` then `/get` of its ids, in the query's order. */
  private async list<T>(
    type: string,
    filter: Json,
    sort: Json[],
    parse: (value: unknown) => T | null,
    limit = SPACE_LIST_LIMIT,
  ): Promise<T[]> {
    const accountId = this.accountId();
    const body = await call(
      [
        [`${type}/query`, { accountId, filter, sort, limit }, "q"],
        [`${type}/get`, { accountId, "#ids": { resultOf: "q", name: `${type}/query`, path: "/ids" } }, "g"],
      ],
      USING,
    );
    const { ids } = responseOf<{ ids: string[] }>(body, "q");
    const byId = new Map<string, T>();
    for (const value of responseOf<{ list: unknown[] }>(body, "g").list) {
      const parsed = parse(value);
      if (parsed && isObject(value)) byId.set(value.id as string, parsed);
    }
    return ids.map((id) => byId.get(id)).filter((item): item is T => item !== undefined);
  }

  /** Creates or changes one object; returns its id. */
  private async save(type: string, id: string | null, value: Json): Promise<string> {
    const response = await this.one<SetResponse>(
      `${type}/set`,
      id ? { update: { [id]: value } } : { create: { new: value } },
    );
    const problem = id ? response.notUpdated?.[id] : response.notCreated?.new;
    if (problem) throw spaceSetError(problem);
    const saved = id ?? response.created?.new?.id;
    if (!saved) throw new BackendError("internal", `The server didn't save the ${type}.`);
    return saved;
  }

  private async remove(type: string, id: string): Promise<void> {
    const problem = (await this.one<SetResponse>(`${type}/set`, { destroy: [id] })).notDestroyed?.[id];
    if (problem) throw spaceSetError(problem);
  }

  async capture(value: string): Promise<string> {
    const { id } = await this.one<{ id: string }>("Space/capture", { text: value });
    return id;
  }

  async notes(filter: SpaceNoteFilter): Promise<SpaceNote[]> {
    const condition: Json = {};
    if (filter.state) condition.state = filter.state;
    if (filter.tag) condition.tag = filter.tag;
    const search = filter.text?.trim();
    if (search) condition.text = search;
    const notes = await this.list("SpaceNote", condition, [{ property: "createdAt", isAscending: false }], toSpaceNote);
    return this.withTitles(notes);
  }

  /**
   * Fills in the titles of what the AI made, in one request for all notes: tasks, notes and events
   * by their ids. What is gone since keeps `title: null`.
   */
  private async withTitles(notes: SpaceNote[]): Promise<SpaceNote[]> {
    const ids = { SpaceTask: new Set<string>(), SpaceNote: new Set<string>(), CalendarEvent: new Set<string>() };
    for (const note of notes)
      for (const result of note.results)
        if (result.type !== "EventSuggestion" && result.type !== "Journal") ids[result.type].add(result.id);
    const asked = (Object.keys(ids) as (keyof typeof ids)[]).filter((type) => ids[type].size > 0);
    if (asked.length === 0) return notes;
    const accountId = this.accountId();
    const properties = { SpaceTask: ["title"], SpaceNote: ["text"], CalendarEvent: ["title"] };
    const titles = new Map<string, string>();
    // One /get per type and page of maxObjectsInGet: 1,000 notes with 10 results each are 60 calls.
    const calls = asked.flatMap((type) => {
      const all = [...ids[type]];
      return Array.from({ length: Math.ceil(all.length / MAX_OBJECTS) }, (_, page) => ({
        type,
        callId: `${type}:${page}`,
        ids: all.slice(page * MAX_OBJECTS, (page + 1) * MAX_OBJECTS),
      }));
    });
    try {
      const body = await call(
        calls.map(({ type, callId, ids }) => [`${type}/get`, { accountId, ids, properties: properties[type] }, callId]),
        ids.CalendarEvent.size > 0 ? [...USING, CALENDARS] : USING,
      );
      for (const { type, callId } of calls)
        for (const value of responseOf<{ list: unknown[] }>(body, callId).list)
          if (isObject(value) && typeof value.id === "string")
            titles.set(`${type}:${value.id}`, type === "SpaceNote" ? firstLine(text(value.text)) : text(value.title));
    } catch {
      // Without titles the results still say what kind of thing was made.
      return notes;
    }
    return notes.map((note) => ({
      ...note,
      results: note.results.map((result) =>
        result.type === "EventSuggestion" || result.type === "Journal"
          ? result
          : { ...result, title: titles.get(`${result.type}:${result.id}`) ?? null },
      ),
    }));
  }

  /** `SpaceNote/process`; the ids the server sorts. */
  /** Sorts at most maxObjectsInSet notes; the rest wait for the next press. */
  async process(ids: string[]): Promise<string[]> {
    try {
      return strings(
        (await this.one<{ processing?: unknown }>("SpaceNote/process", { ids: ids.slice(0, MAX_OBJECTS) })).processing,
      );
    } catch (error) {
      if (error instanceof JmapMethodError && error.type === "assistUnavailable")
        throw new BackendError("not_supported", "assistUnavailable");
      throw error;
    }
  }

  async undo(id: string): Promise<void> {
    await this.one("SpaceNote/undo", { id });
  }

  saveNote(id: string | null, input: SpaceNoteInput): Promise<string> {
    return this.save("SpaceNote", id, { ...input });
  }

  removeNote(id: string): Promise<void> {
    return this.remove("SpaceNote", id);
  }

  journal(filter: JournalFilter): Promise<JournalEntry[]> {
    return this.list("Journal", { ...filter }, [{ property: "date", isAscending: false }], toJournalEntry);
  }

  /** `Space/review`; the id of the journal entry it is written into. Refusals come as `AssistError`. */
  async review(years: number[], language: string): Promise<string> {
    try {
      return (await this.one<{ jobId: string }>("Space/review", { years, language })).jobId;
    } catch (error) {
      throw assistError(error);
    }
  }

  saveJournal(id: string | null, input: JournalInput): Promise<string> {
    return this.save("Journal", id, { ...input });
  }

  removeJournal(id: string): Promise<void> {
    return this.remove("Journal", id);
  }

  /** The open ones in their order; the done ones newest change first, only the latest (for the review). */
  tasks(filter: { done?: boolean }): Promise<SpaceTask[]> {
    if (filter.done === true)
      return this.list("SpaceTask", { done: true }, [{ property: "updatedAt", isAscending: false }], toSpaceTask, 200);
    return this.list(
      "SpaceTask",
      filter.done === undefined ? {} : { done: filter.done },
      [{ property: "order", isAscending: true }],
      toSpaceTask,
    );
  }

  saveTask(id: string | null, input: SpaceTaskInput): Promise<string> {
    return this.save("SpaceTask", id, { ...input });
  }

  removeTask(id: string): Promise<void> {
    return this.remove("SpaceTask", id);
  }

  /** `SpaceTask/moveToTomorrow`; how many moved. */
  async moveToTomorrow(ids: string[] | null): Promise<number> {
    const { moved } = await this.one<{ moved?: Json }>("SpaceTask/moveToTomorrow", {
      ids: ids && ids.slice(0, MAX_OBJECTS),
    });
    return isObject(moved) ? Object.keys(moved).length : 0;
  }

  async prompt(date: string, language: string): Promise<string | null> {
    return textOrNull((await this.one<{ prompt?: unknown }>("Space/prompt", { date, language })).prompt);
  }

  /** `Space/linksFor`, then each item's title in a second request. */
  async linksFor(link: SpaceLink): Promise<SpaceLinkedItem[]> {
    const key = { contact: "contactId", email: "emailId", event: "eventId", document: "documentId" }[link.type];
    const { items } = await this.one<{ items?: unknown }>("Space/linksFor", { [key]: link.id });
    const found = (Array.isArray(items) ? items : []).flatMap((item): Omit<SpaceLinkedItem, "title">[] =>
      isObject(item) &&
      typeof item.id === "string" &&
      (item.type === "SpaceNote" || item.type === "Journal" || item.type === "SpaceTask")
        ? [{ type: item.type, id: item.id }]
        : [],
    );
    if (found.length === 0) return [];
    const accountId = this.accountId();
    const kinds = ["SpaceNote", "Journal", "SpaceTask"] as const;
    const properties = { SpaceNote: ["text"], Journal: ["date"], SpaceTask: ["title"] };
    const body = await call(
      kinds.map((type) => [
        `${type}/get`,
        {
          accountId,
          ids: found.filter((item) => item.type === type).map((item) => item.id),
          properties: properties[type],
        },
        type,
      ]),
      USING,
    );
    const titles = new Map<string, string>();
    for (const type of kinds)
      for (const value of responseOf<{ list: unknown[] }>(body, type).list)
        if (isObject(value) && typeof value.id === "string")
          titles.set(
            `${type}:${value.id}`,
            type === "SpaceNote"
              ? firstLine(text(value.text))
              : type === "Journal"
                ? text(value.date)
                : text(value.title),
          );
    // A link whose item is gone since (docs: "a client skips") is left out.
    return found.flatMap((item) => {
      const title = titles.get(`${item.type}:${item.id}`);
      return title === undefined ? [] : [{ ...item, title }];
    });
  }

  /** What each link points to, in one request: contacts by name, mails by subject, events by title. */
  async linkInfo(links: SpaceLink[]): Promise<SpaceLinkInfo[]> {
    const ids = (type: SpaceLink["type"]) => [...new Set(links.filter((l) => l.type === type).map((l) => l.id))];
    const accountId = this.accountId();
    const asked: [string, Json, string][] = [];
    const using = new Set(USING);
    if (ids("contact").length) {
      asked.push([
        "ContactCard/get",
        // Only what the display name is made of.
        { accountId, ids: ids("contact"), properties: ["name", "organizations", "emails"] },
        "contact",
      ]);
      using.add(CONTACTS);
    }
    if (ids("email").length) {
      asked.push(["Email/get", { accountId, ids: ids("email"), properties: ["subject"] }, "email"]);
      using.add(MAIL);
    }
    if (ids("event").length) {
      asked.push(["CalendarEvent/get", { accountId, ids: ids("event"), properties: ["title", "start"] }, "event"]);
      using.add(CALENDARS);
    }
    const found = new Map<string, Omit<SpaceLinkInfo, "type" | "id">>();
    if (asked.length > 0) {
      try {
        const body = await call(asked, [...using]);
        for (const [, , type] of asked)
          for (const value of responseOf<{ list: unknown[] }>(body, type).list) {
            if (!isObject(value) || typeof value.id !== "string") continue;
            if (type === "contact")
              found.set(`contact:${value.id}`, { title: toContactRecord(value as JmapCard, accountId).displayName });
            else if (type === "email") found.set(`email:${value.id}`, { title: text(value.subject) });
            else found.set(`event:${value.id}`, { title: text(value.title), start: text(value.start) });
          }
      } catch {
        // Without titles the links still show, as gone.
      }
    }
    return links.map((link) => ({
      ...link,
      // A document is shown by its id: this webmail has no UwUDocs view to look it up in.
      ...(found.get(`${link.type}:${link.id}`) ?? { title: link.type === "document" ? link.id : null }),
    }));
  }
}
