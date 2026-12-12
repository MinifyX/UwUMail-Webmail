/**
 * News over UwUMail's JMAP extension `urn:uwumail:jmap:news` (`NewsSource`, `NewsCollection`,
 * `NewsItem`, `NewsOpml`). The server fetches every feed; this only asks it. See the server's
 * docs/news.md.
 */

import { webUrl } from "@/lib/links";
import { BackendError } from "../backend";
import { call, CORE, downloadBlob, one, onOwnOrigin, responseOf, uploadBlob, type JmapSession } from "./client";
import type {
  NewsAddOutcome,
  NewsCollection,
  NewsCollectionInput,
  NewsContent,
  NewsFeedChoice,
  NewsFilter,
  NewsImportResult,
  NewsItem,
  NewsMatcher,
  NewsMatcherSuggestion,
  NewsRules,
  NewsSource,
  NewsSourceInput,
  NewsSourcePatch,
  NewsSupport,
} from "../types";

export const NEWS = "urn:uwumail:jmap:news";
const USING = [CORE, NEWS];

/** The UserSettings key of how long items are kept, in days. */
export const NEWS_RETENTION_SETTING = "newsRetentionDays";

/** Items one list asks for at a time. */
export const NEWS_PAGE = 50;

const ITEM_PROPERTIES = [
  "sourceId",
  "emailId",
  "title",
  "link",
  "author",
  "publishedAt",
  "receivedAt",
  "summary",
  "imageUrl",
  "hasFullText",
  "isRead",
  "isStarred",
];

type Json = Record<string, unknown>;
type SetError = { type: string; description?: string; feeds?: unknown };
interface SetResponse {
  created?: Record<string, { id: string }>;
  notCreated?: Record<string, SetError>;
  notUpdated?: Record<string, SetError>;
  notDestroyed?: Record<string, SetError>;
}

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const textOrNull = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);
const numberOr = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** A picture through the server's proxy (relative to the server), kept on our own origin; others are dropped. */
export function proxied(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null;
  if (value.startsWith("data:image/")) return value;
  return value.startsWith("/") && !value.startsWith("//") ? onOwnOrigin(value) : null;
}

/** Null while the admin has News off: then nothing about it shows. */
export function newsSupport(session: Pick<JmapSession, "capabilities" | "accounts" | "accountId">): NewsSupport | null {
  if (!(NEWS in session.capabilities)) return null;
  const capability = session.accounts[session.accountId]?.accountCapabilities[NEWS];
  if (!isObject(capability)) return null;
  const days = Array.isArray(capability.retentionDays)
    ? capability.retentionDays.filter((d): d is number => typeof d === "number")
    : [];
  return {
    maxSources: numberOr(capability.maxSources, 500),
    maxCollections: numberOr(capability.maxCollections, 200),
    retentionDays: days.length ? days : [7, 14, 30, 60, 90, 180, 365],
    defaultRetentionDays: numberOr(capability.defaultRetentionDays, 90),
  };
}

const MATCHER_TYPES: readonly NewsMatcher["type"][] = ["listId", "sender", "domain"];

function matcherOf(value: unknown): NewsMatcher | null {
  if (!isObject(value) || typeof value.value !== "string") return null;
  const type = MATCHER_TYPES.find((t) => t === value.type);
  return type ? { type, value: value.value } : null;
}

export function toNewsSource(value: unknown): NewsSource | null {
  if (!isObject(value) || typeof value.id !== "string") return null;
  return {
    id: value.id,
    kind: value.kind === "mail" ? "mail" : "feed",
    matcher: matcherOf(value.matcher),
    url: webUrl(value.url),
    title: textOrNull(value.title),
    feedTitle: textOrNull(value.feedTitle),
    siteUrl: webUrl(value.siteUrl),
    iconUrl: proxied(value.iconUrl),
    notify: value.notify === true,
    fullText: value.fullText === true,
    position: numberOr(value.position, 0),
    folder: textOrNull(value.folder),
    lastFetchAt: textOrNull(value.lastFetchAt),
    lastError: textOrNull(value.lastError),
    failures: numberOr(value.failures, 0),
  };
}

function rulesOf(value: unknown): NewsRules {
  const rules = isObject(value) ? value : {};
  return {
    any: strings(rules.any),
    all: strings(rules.all),
    exclude: strings(rules.exclude),
    searchIn: rules.searchIn === "title" ? "title" : "titleAndContent",
  };
}

export function toNewsCollection(value: unknown): NewsCollection | null {
  if (!isObject(value) || typeof value.id !== "string") return null;
  return {
    id: value.id,
    name: typeof value.name === "string" ? value.name : "",
    sourceIds: Array.isArray(value.sourceIds) ? strings(value.sourceIds) : null,
    rules: rulesOf(value.rules),
    notify: value.notify === true,
    position: numberOr(value.position, 0),
  };
}

export function toNewsItem(value: unknown): NewsItem | null {
  if (!isObject(value) || typeof value.id !== "string" || typeof value.sourceId !== "string") return null;
  return {
    id: value.id,
    sourceId: value.sourceId,
    emailId: textOrNull(value.emailId),
    title: typeof value.title === "string" ? value.title : "",
    link: webUrl(value.link),
    author: textOrNull(value.author),
    publishedAt: textOrNull(value.publishedAt),
    receivedAt: textOrNull(value.receivedAt) ?? new Date(0).toISOString(),
    summary: typeof value.summary === "string" ? value.summary : "",
    imageUrl: proxied(value.imageUrl),
    hasFullText: value.hasFullText === true,
    isRead: value.isRead === true,
    isStarred: value.isStarred === true,
  };
}

function choicesOf(value: unknown): NewsFeedChoice[] {
  return (Array.isArray(value) ? value : []).flatMap((feed) => {
    const url = isObject(feed) ? webUrl(feed.url) : null;
    return url && isObject(feed) ? [{ url, title: textOrNull(feed.title), siteUrl: webUrl(feed.siteUrl) }] : [];
  });
}

/** A refused set, in the codes the views explain; the server's words stay in the message. */
export function newsSetError(problem: SetError): BackendError {
  const description = problem.description ?? problem.type;
  switch (problem.type) {
    case "notFound":
    case "feedNotFound":
      return new BackendError("not_found", description);
    case "invalidProperties":
    case "alreadyExists":
      return new BackendError("invalid_input", problem.type === "alreadyExists" ? "alreadyExists" : description);
    case "overQuota":
    case "forbidden":
      return new BackendError("forbidden", description);
    default:
      return new BackendError("internal", description);
  }
}

/** The query's filter: only the conditions that are set. */
export function newsQueryFilter(filter: NewsFilter): Json {
  const out: Json = {};
  if (filter.sourceId) out.sourceId = filter.sourceId;
  if (filter.collectionId) out.collectionId = filter.collectionId;
  if (filter.isUnread) out.isUnread = true;
  if (filter.isStarred) out.isStarred = true;
  const text = filter.text?.trim();
  if (text) out.text = text;
  return out;
}

const byPosition = <T extends { position: number }>(a: T, b: T) => a.position - b.position;

/** The calls behind the News section, each one for the account `accountId`. */
export class NewsApi {
  constructor(private readonly accountId: () => string) {}

  private one<T>(name: string, args: Json): Promise<T> {
    return one<T>(name, { accountId: this.accountId(), ...args }, USING);
  }

  async sources(): Promise<NewsSource[]> {
    const { list } = await this.one<{ list: unknown[] }>("NewsSource/get", { ids: null });
    return list
      .map(toNewsSource)
      .filter((s): s is NewsSource => s !== null)
      .sort(byPosition);
  }

  async collections(): Promise<NewsCollection[]> {
    const { list } = await this.one<{ list: unknown[] }>("NewsCollection/get", { ids: null });
    return list
      .map(toNewsCollection)
      .filter((c): c is NewsCollection => c !== null)
      .sort(byPosition);
  }

  /** A page of items, newest first, and how many there are in all. */
  async items(filter: NewsFilter, position: number): Promise<{ items: NewsItem[]; total: number | null }> {
    const accountId = this.accountId();
    const body = await call(
      [
        [
          "NewsItem/query",
          {
            accountId,
            filter: newsQueryFilter(filter),
            sort: [{ property: "publishedAt", isAscending: false }],
            position,
            limit: NEWS_PAGE,
            calculateTotal: true,
          },
          "q",
        ],
        [
          "NewsItem/get",
          {
            accountId,
            "#ids": { resultOf: "q", name: "NewsItem/query", path: "/ids" },
            properties: ITEM_PROPERTIES,
          },
          "g",
        ],
      ],
      USING,
    );
    const { ids, total } = responseOf<{ ids: string[]; total?: number }>(body, "q");
    const byId = new Map(
      responseOf<{ list: unknown[] }>(body, "g")
        .list.map(toNewsItem)
        .filter((item): item is NewsItem => item !== null)
        .map((item) => [item.id, item]),
    );
    // In the query's order: the get answers in any.
    const items = ids.map((id) => byId.get(id)).filter((item): item is NewsItem => item !== undefined);
    return { items, total: typeof total === "number" ? total : null };
  }

  /** How many items match, without loading any of them. */
  async count(filter: NewsFilter): Promise<number | null> {
    const body = await call(
      [
        [
          "NewsItem/query",
          { accountId: this.accountId(), filter: newsQueryFilter(filter), limit: 0, calculateTotal: true },
          "q",
        ],
      ],
      USING,
    );
    const { total } = responseOf<{ total?: number }>(body, "q");
    return typeof total === "number" ? total : null;
  }

  async content(id: string): Promise<NewsContent> {
    const { list } = await this.one<{ list: Json[] }>("NewsItem/get", {
      ids: [id],
      properties: ["contentHtml", "fullTextHtml"],
    });
    const item = list[0];
    if (!item) throw new BackendError("not_found", "The item is gone.");
    return {
      contentHtml: typeof item.contentHtml === "string" ? item.contentHtml : "",
      fullTextHtml: textOrNull(item.fullTextHtml),
    };
  }

  async setItems(ids: string[], patch: { isRead?: boolean; isStarred?: boolean }): Promise<void> {
    if (ids.length === 0) return;
    const response = await this.one<SetResponse>("NewsItem/set", {
      update: Object.fromEntries(ids.map((id) => [id, patch])),
    });
    const problem = Object.values(response.notUpdated ?? {})[0];
    if (problem) throw newsSetError(problem);
  }

  async markAllRead(scope: { sourceId?: string; collectionId?: string }): Promise<string[]> {
    const before = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const response = await this.one<{ markedIds?: unknown }>("NewsItem/markAllRead", { ...scope, before });
    return strings(response.markedIds);
  }

  private async set(args: Json): Promise<SetResponse> {
    return this.one<SetResponse>("NewsSource/set", args);
  }

  async addSource(input: NewsSourceInput): Promise<NewsAddOutcome> {
    const create: Json =
      input.kind === "feed"
        ? { url: input.url.trim(), ...(input.folder ? { folder: input.folder } : {}) }
        : { kind: "mail", matcher: input.matcher };
    const title = input.title?.trim();
    if (title) create.title = title;
    const response = await this.set({ create: { new: create } });
    const problem = response.notCreated?.new;
    if (problem?.type === "multipleFeeds") return { feeds: choicesOf(problem.feeds) };
    if (problem) throw newsSetError(problem);
    const id = response.created?.new?.id;
    if (!id) throw new BackendError("internal", "The server didn't add the source.");
    return { id };
  }

  async updateSource(id: string, patch: NewsSourcePatch): Promise<void> {
    const update: Json = {};
    if (patch.title !== undefined) update.title = patch.title?.trim() || null;
    if (patch.folder !== undefined) update.folder = patch.folder?.trim() || null;
    if (patch.notify !== undefined) update.notify = patch.notify;
    if (patch.fullText !== undefined) update.fullText = patch.fullText;
    const problem = (await this.set({ update: { [id]: update } })).notUpdated?.[id];
    if (problem) throw newsSetError(problem);
  }

  async removeSource(id: string): Promise<void> {
    const problem = (await this.set({ destroy: [id] })).notDestroyed?.[id];
    if (problem) throw newsSetError(problem);
  }

  async saveCollection(id: string | null, input: NewsCollectionInput): Promise<string> {
    const value = { ...input, name: input.name.trim() };
    const response = await this.one<SetResponse>(
      "NewsCollection/set",
      id ? { update: { [id]: value } } : { create: { new: value } },
    );
    const problem = id ? response.notUpdated?.[id] : response.notCreated?.new;
    if (problem) throw newsSetError(problem);
    const saved = id ?? response.created?.new?.id;
    if (!saved) throw new BackendError("internal", "The server didn't save the collection.");
    return saved;
  }

  async removeCollection(id: string): Promise<void> {
    const problem = (await this.one<SetResponse>("NewsCollection/set", { destroy: [id] })).notDestroyed?.[id];
    if (problem) throw newsSetError(problem);
  }

  async suggest(emailId: string): Promise<NewsMatcherSuggestion[]> {
    const response = await this.one<{ matchers?: unknown }>("NewsSource/suggest", { emailId });
    return (Array.isArray(response.matchers) ? response.matchers : []).flatMap((entry) => {
      const matcher = matcherOf(entry);
      return matcher && isObject(entry) ? [{ ...matcher, sourceId: textOrNull(entry.sourceId) }] : [];
    });
  }

  async importOpml(file: Blob): Promise<NewsImportResult> {
    const { blobId } = await uploadBlob(file, "text/x-opml");
    const response = await this.one<{ created?: unknown; notCreated?: unknown }>("NewsOpml/import", { blobId });
    return {
      created: strings(response.created).length,
      skipped: isObject(response.notCreated) ? Object.keys(response.notCreated).length : 0,
    };
  }

  async exportOpml(): Promise<Blob> {
    const { blobId } = await this.one<{ blobId: string }>("NewsOpml/export", {});
    return downloadBlob(blobId, "news.opml");
  }
}
