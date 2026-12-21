/**
 * Space over UwUMail's JMAP extension `urn:uwumail:jmap:space` (`SpaceNote`, `Journal`,
 * `SpaceTask`, `Space/capture`). See the server's docs/jmap-space.md.
 */

import { SPACE_LIST_LIMIT } from "@/lib/space";
import { JMAP_ID } from "@/push/shared";
import { BackendError } from "../backend";
import { CALENDARS, call, CORE, JmapMethodError, one, responseOf, type JmapSession } from "./client";
import type {
  JournalEntry,
  JournalInput,
  SpaceBucket,
  SpaceNote,
  SpaceNoteFilter,
  SpaceNoteInput,
  SpaceResult,
  SpaceSortError,
  SpaceSupport,
  SpaceTask,
  SpaceTaskInput,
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
    };
  const type = MADE.find((kind) => kind === value.type);
  if (!type || typeof value.id !== "string") return null;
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
  return {
    maxTextChars: numberOr(capability.maxTextChars, 100_000),
    maxTitleChars: numberOr(capability.maxTitleChars, 1000),
    maxTags: numberOr(capability.maxTags, 50),
    maxTagChars: numberOr(capability.maxTagChars, 64),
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
  private async list<T>(type: string, filter: Json, sort: Json[], parse: (value: unknown) => T | null): Promise<T[]> {
    const accountId = this.accountId();
    const body = await call(
      [
        [`${type}/query`, { accountId, filter, sort, limit: SPACE_LIST_LIMIT }, "q"],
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

  journal(range: { after?: string; before?: string }): Promise<JournalEntry[]> {
    return this.list("Journal", { ...range }, [{ property: "date", isAscending: false }], toJournalEntry);
  }

  saveJournal(id: string | null, input: JournalInput): Promise<string> {
    return this.save("Journal", id, { ...input });
  }

  removeJournal(id: string): Promise<void> {
    return this.remove("Journal", id);
  }

  tasks(filter: { done?: boolean }): Promise<SpaceTask[]> {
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
}
