/**
 * Space over UwUMail's JMAP extension `urn:uwumail:jmap:space` (`SpaceNote`, `Journal`,
 * `SpaceTask`, `Space/capture`). See the server's docs/jmap-space.md.
 */

import { BackendError } from "../backend";
import { call, CORE, one, responseOf, type JmapSession } from "./client";
import type {
  JournalEntry,
  JournalInput,
  SpaceBucket,
  SpaceNote,
  SpaceNoteFilter,
  SpaceNoteInput,
  SpaceSupport,
  SpaceTask,
  SpaceTaskInput,
} from "../types";

export const SPACE = "urn:uwumail:jmap:space";
const USING = [CORE, SPACE];

/** As many as one list asks for; the server allows up to 5,000 ids per query. */
const LIMIT = 1000;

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
    state: value.state === "inbox" ? "inbox" : "note",
    text: text(value.text),
    tags: Array.isArray(value.tags) ? value.tags.filter((t): t is string => typeof t === "string") : [],
    pinned: value.pinned === true,
    sourceNoteId: textOrNull(value.sourceNoteId),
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
    updatedAt: text(value.updatedAt),
  };
}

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
        [`${type}/query`, { accountId, filter, sort, limit: LIMIT }, "q"],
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

  notes(filter: SpaceNoteFilter): Promise<SpaceNote[]> {
    const condition: Json = {};
    if (filter.state) condition.state = filter.state;
    if (filter.tag) condition.tag = filter.tag;
    const search = filter.text?.trim();
    if (search) condition.text = search;
    return this.list("SpaceNote", condition, [{ property: "createdAt", isAscending: false }], toSpaceNote);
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
