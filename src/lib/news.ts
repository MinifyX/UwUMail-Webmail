import type { NewsItem, NewsRules, NewsSource } from "@/backend/types";

/** Lower case without accents, like the server compares words ("Café" finds "cafe"). */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Whether an item falls into a collection's rules: one of `any`, every one of `all`, none of
 * `exclude`; all empty takes everything. The editor's preview; the server decides for the list.
 */
export function matchesRules(item: Pick<NewsItem, "title" | "summary">, rules: NewsRules): boolean {
  const haystack = fold(rules.searchIn === "title" ? item.title : `${item.title}\n${item.summary}`);
  const has = (word: string) => haystack.includes(fold(word.trim()));
  const words = (list: string[]) => list.map((w) => w.trim()).filter(Boolean);
  const any = words(rules.any);
  return (any.length === 0 || any.some(has)) && words(rules.all).every(has) && !words(rules.exclude).some(has);
}

/** "rust, passkey" as the list of words the rules keep. */
export function wordList(text: string): string[] {
  return text
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean);
}

export function sourceName(source: Pick<NewsSource, "title" | "feedTitle" | "url" | "matcher">): string {
  return source.title ?? source.feedTitle ?? source.matcher?.value ?? (source.url ? hostOf(source.url) : "");
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** The sources without a folder first, then each folder by name, each in the person's order. */
export function groupSources(sources: NewsSource[]): { folder: string | null; sources: NewsSource[] }[] {
  const groups = new Map<string | null, NewsSource[]>();
  for (const source of [...sources].sort((a, b) => a.position - b.position)) {
    const list = groups.get(source.folder) ?? [];
    list.push(source);
    groups.set(source.folder, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : a.localeCompare(b)))
    .map(([folder, list]) => ({ folder, sources: list }));
}

/** The date an item sorts by: its own, else when the server first saw it. */
export const itemDate = (item: Pick<NewsItem, "publishedAt" | "receivedAt">) => item.publishedAt ?? item.receivedAt;
