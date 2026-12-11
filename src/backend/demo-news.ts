// Made-up feeds for the demo, on reserved domains only. They start over with every reload.

import { matchesRules } from "@/lib/news";
import { BackendError } from "./backend";
import type {
  NewsAddOutcome,
  NewsCollection,
  NewsCollectionInput,
  NewsFilter,
  NewsItem,
  NewsSource,
  NewsSourceInput,
  NewsSourcePatch,
} from "./types";

type Lang = "de" | "en";

const HOUR = 60 * 60 * 1000;

const source = (id: string, patch: Partial<NewsSource>): NewsSource => ({
  id,
  kind: "feed",
  matcher: null,
  url: null,
  title: null,
  feedTitle: null,
  siteUrl: null,
  iconUrl: null,
  notify: false,
  fullText: false,
  position: 0,
  folder: null,
  lastFetchAt: new Date().toISOString(),
  lastError: null,
  failures: 0,
  ...patch,
});

function sampleSources(de: boolean): NewsSource[] {
  return [
    source("ns1", {
      url: "https://blog.example.com/feed.xml",
      feedTitle: de ? "Katzen-Blog" : "Cat blog",
      siteUrl: "https://blog.example.com/",
      folder: de ? "Freizeit" : "Leisure",
      notify: true,
      position: 1,
    }),
    source("ns2", {
      url: "https://tech.example.net/rss",
      feedTitle: "Tech Notes",
      siteUrl: "https://tech.example.net/",
      folder: "Tech",
      fullText: true,
      position: 2,
    }),
    source("ns3", {
      url: "https://status.example.org/atom.xml",
      feedTitle: de ? "Statusseite" : "Status page",
      folder: "Tech",
      lastError: de ? "Der Server antwortet nicht (Zeitüberschreitung)." : "The server doesn't answer (timeout).",
      failures: 3,
      position: 3,
    }),
  ];
}

function sampleItems(de: boolean, now: number): (NewsItem & { contentHtml: string })[] {
  const at = (hours: number) => new Date(now - hours * HOUR).toISOString();
  const item = (
    id: string,
    sourceId: string,
    hours: number,
    title: string,
    summary: string,
    patch: Partial<NewsItem> = {},
  ) => ({
    id,
    sourceId,
    emailId: null,
    title,
    link: `https://${sourceId === "ns1" ? "blog.example.com" : sourceId === "ns2" ? "tech.example.net" : "status.example.org"}/${id}`,
    author: null,
    publishedAt: at(hours),
    receivedAt: at(hours),
    summary,
    imageUrl: null,
    hasFullText: sourceId === "ns2",
    isRead: false,
    isStarred: false,
    contentHtml: `<p>${summary}</p><p>${de ? "Hier steht der ganze Beitrag, wie ihn der Feed mitschickt." : "The whole post goes here, as the feed sends it."}</p>`,
    ...patch,
  });
  return de
    ? [
        item("ni1", "ns1", 1, "Warum Katzen Kartons lieben", "Eine kleine Studie über Kisten, Wärme und Neugier.", {
          author: "Mia",
        }),
        item("ni2", "ns2", 3, "Rust 2027: was neu ist", "Die wichtigsten Änderungen der neuen Edition im Überblick."),
        item("ni3", "ns3", 5, "Wartung am Samstag", "Am Samstag zwischen 6 und 7 Uhr ist der Dienst kurz weg."),
        item("ni4", "ns2", 26, "SQLite im Browser", "Wie OPFS lokale Datenbanken im Browser schnell macht.", {
          isStarred: true,
        }),
        item("ni5", "ns1", 30, "Die besten Kratzbäume", "Fünf Modelle im Test, vom Mini bis zum Deckenhohen.", {
          isRead: true,
        }),
        item("ni6", "ns2", 50, "Passkeys überall", "Warum Passwörter langsam verschwinden.", { isRead: true }),
      ]
    : [
        item("ni1", "ns1", 1, "Why cats love boxes", "A small study on boxes, warmth and curiosity.", {
          author: "Mia",
        }),
        item("ni2", "ns2", 3, "Rust 2027: what's new", "The main changes of the new edition at a glance."),
        item("ni3", "ns3", 5, "Maintenance on Saturday", "On Saturday between 6 and 7 am the service is down briefly."),
        item("ni4", "ns2", 26, "SQLite in the browser", "How OPFS makes local databases in the browser fast.", {
          isStarred: true,
        }),
        item("ni5", "ns1", 30, "The best cat trees", "Five models tested, from tiny to ceiling-high.", {
          isRead: true,
        }),
        item("ni6", "ns2", 50, "Passkeys everywhere", "Why passwords are slowly going away.", { isRead: true }),
      ];
}

/** The demo's News: three feeds and a collection, kept in memory. */
export class DemoNews {
  private sources: NewsSource[];
  private items: (NewsItem & { contentHtml: string })[];
  private collections: NewsCollection[];
  private next = 10;

  constructor(
    lang: Lang,
    private readonly changed: () => void,
  ) {
    const de = lang === "de";
    this.sources = sampleSources(de);
    this.items = sampleItems(de, Date.now());
    this.collections = [
      {
        id: "nc1",
        name: de ? "Sicherheit & Rust" : "Security & Rust",
        sourceIds: null,
        rules: { any: ["rust", "passkey"], all: [], exclude: [], searchIn: "titleAndContent" },
        notify: false,
        position: 1,
      },
    ];
  }

  listSources() {
    return structuredClone(this.sources);
  }

  listCollections() {
    return structuredClone(this.collections);
  }

  query(filter: NewsFilter, position: number) {
    const collection = this.collections.find((c) => c.id === filter.collectionId);
    const text = filter.text?.trim().toLowerCase();
    const hits = this.items.filter(
      (item) =>
        (!filter.sourceId || item.sourceId === filter.sourceId) &&
        (!collection ||
          ((!collection.sourceIds || collection.sourceIds.includes(item.sourceId)) &&
            matchesRules(item, collection.rules))) &&
        (!filter.isUnread || !item.isRead) &&
        (!filter.isStarred || item.isStarred) &&
        (!text || `${item.title} ${item.summary}`.toLowerCase().includes(text)),
    );
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const items = hits.slice(position, position + 50).map(({ contentHtml, ...item }) => ({ ...item }));
    return { items, total: hits.length };
  }

  content(id: string) {
    const item = this.items.find((i) => i.id === id);
    if (!item) throw new BackendError("not_found", "The item is gone.");
    return { contentHtml: item.contentHtml, fullTextHtml: item.hasFullText ? item.contentHtml : null };
  }

  set(ids: string[], patch: { isRead?: boolean; isStarred?: boolean }) {
    for (const item of this.items) if (ids.includes(item.id)) Object.assign(item, patch);
    this.changed();
  }

  markAllRead(scope: { sourceId?: string; collectionId?: string }) {
    const ids = this.query({ ...scope, isUnread: true }, 0).items.map((i) => i.id);
    this.set(ids, { isRead: true });
    return ids;
  }

  add(input: NewsSourceInput): NewsAddOutcome {
    if (input.kind === "feed") {
      let url: URL;
      try {
        url = new URL(/^https?:\/\//.test(input.url.trim()) ? input.url.trim() : `https://${input.url.trim()}`);
      } catch {
        throw new BackendError("not_found", "No feed there.");
      }
      // A page that names two feeds, like many blogs do.
      if (!/\.(xml|rss|atom|json)$|\/(feed|rss)\/?$/.test(url.pathname)) {
        return {
          feeds: [
            { url: new URL("/feed.xml", url).href, title: url.hostname, siteUrl: url.origin + "/" },
            { url: new URL("/atom.xml", url).href, title: `${url.hostname} (Atom)`, siteUrl: null },
          ],
        };
      }
      if (this.sources.some((s) => s.url === url.href)) throw new BackendError("invalid_input", "alreadyExists");
    }
    const id = `ns${this.next++}`;
    this.sources.push(
      source(id, {
        ...(input.kind === "feed"
          ? { url: input.url, feedTitle: new URL(input.url).hostname, folder: input.folder ?? null }
          : { kind: "mail", matcher: input.matcher, feedTitle: input.matcher.value }),
        title: input.title ?? null,
        lastFetchAt: null,
        position: this.sources.length + 1,
      }),
    );
    this.changed();
    return { id };
  }

  update(id: string, patch: NewsSourcePatch) {
    const found = this.sources.find((s) => s.id === id);
    if (!found) throw new BackendError("not_found", "The source is gone.");
    Object.assign(found, patch);
    this.changed();
  }

  remove(id: string) {
    this.sources = this.sources.filter((s) => s.id !== id);
    this.items = this.items.filter((i) => i.sourceId !== id);
    this.changed();
  }

  saveCollection(id: string | null, input: NewsCollectionInput) {
    if (id) {
      const found = this.collections.find((c) => c.id === id);
      if (!found) throw new BackendError("not_found", "The collection is gone.");
      Object.assign(found, structuredClone(input));
    } else {
      id = `nc${this.next++}`;
      this.collections.push({ ...structuredClone(input), id, position: this.collections.length + 1 });
    }
    this.changed();
    return id;
  }

  removeCollection(id: string) {
    this.collections = this.collections.filter((c) => c.id !== id);
    this.changed();
  }

  /** The rules a mail from `from` offers, the narrowest first. */
  suggest(from: string) {
    const domain = from.split("@")[1] ?? from;
    const taken = (type: string, value: string) =>
      this.sources.find((s) => s.matcher?.type === type && s.matcher.value === value)?.id ?? null;
    return [
      { type: "sender" as const, value: from.toLowerCase(), sourceId: taken("sender", from.toLowerCase()) },
      { type: "domain" as const, value: domain.toLowerCase(), sourceId: taken("domain", domain.toLowerCase()) },
    ];
  }

  opml() {
    const lines = this.sources
      .filter((s) => s.url)
      .map((s) => `    <outline type="rss" text="${s.title ?? s.feedTitle ?? ""}" xmlUrl="${s.url}"/>`);
    return new Blob(
      [`<?xml version="1.0"?>\n<opml version="2.0">\n  <body>\n${lines.join("\n")}\n  </body>\n</opml>\n`],
      {
        type: "text/x-opml",
      },
    );
  }
}
