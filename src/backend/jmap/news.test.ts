import { describe, expect, it } from "vitest";
import { matchesRules } from "@/lib/news";
import { NEWS, newsQueryFilter, newsSetError, newsSupport, proxied, toNewsItem, toNewsSource } from "./news";

function session(top: boolean, account: unknown) {
  return {
    accountId: "a1",
    capabilities: top ? { [NEWS]: {} } : {},
    accounts: {
      a1: {
        name: "mini@uwumail.example",
        isPersonal: true,
        isReadOnly: false,
        accountCapabilities: account === undefined ? {} : { [NEWS]: account },
      },
    },
  };
}

describe("JMAP news", () => {
  it("is there only while the session and the own account name it", () => {
    expect(newsSupport(session(false, undefined))).toBeNull();
    expect(newsSupport(session(true, undefined))).toBeNull();
    expect(newsSupport(session(false, { maxSources: 5 }))).toBeNull();
    expect(newsSupport(session(true, { maxSources: 5, retentionDays: [30, 90], defaultRetentionDays: 30 }))).toEqual({
      maxSources: 5,
      maxCollections: 200,
      retentionDays: [30, 90],
      defaultRetentionDays: 30,
    });
  });

  it("keeps only pictures through the server's proxy, and only web links", () => {
    expect(proxied("/jmap/image/a1?url=https%3A%2F%2Fcats.example.com%2Fa.png")).toBe(
      "/jmap/image/a1?url=https%3A%2F%2Fcats.example.com%2Fa.png",
    );
    expect(proxied("https://cats.example.com/a.png")).toBeNull();
    expect(proxied("//cats.example.com/a.png")).toBeNull();
    const item = toNewsItem({
      id: "ni1",
      sourceId: "ns1",
      title: "Kisten",
      link: "javascript:alert(1)",
      imageUrl: "https://tracker.example.com/p.gif",
      isRead: true,
    });
    expect(item).toMatchObject({
      id: "ni1",
      link: null,
      imageUrl: null,
      isRead: true,
      isStarred: false,
      emailId: null,
    });
    expect(toNewsItem({ id: "ni2" })).toBeNull();
  });

  it("reads a newsletter source with its matcher", () => {
    const source = toNewsSource({
      id: "ns9",
      kind: "mail",
      matcher: { type: "listId", value: "news.shop.example.com" },
      failures: 2,
      lastError: "timeout",
    });
    expect(source).toMatchObject({ kind: "mail", matcher: { type: "listId", value: "news.shop.example.com" } });
    expect(toNewsSource({ id: "ns1", matcher: { type: "regex", value: ".*" } })?.matcher).toBeNull();
  });

  it("asks only for the conditions set", () => {
    expect(newsQueryFilter({ text: "  " })).toEqual({});
    expect(newsQueryFilter({ collectionId: "nc1", isUnread: true, isStarred: false, text: " rust " })).toEqual({
      collectionId: "nc1",
      isUnread: true,
      text: "rust",
    });
  });

  it("tells a feed that is there already from other refusals", () => {
    expect(newsSetError({ type: "alreadyExists" })).toMatchObject({ code: "invalid_input", message: "alreadyExists" });
    expect(newsSetError({ type: "feedNotFound", description: "no feed" }).code).toBe("not_found");
    expect(newsSetError({ type: "overQuota" }).code).toBe("forbidden");
  });

  it("previews a collection's rules like the server: any, all, none, case and accents ignored", () => {
    const item = { title: "Café und Rust", summary: "Passkeys im Browser" };
    const rules = { any: [], all: [], exclude: [], searchIn: "titleAndContent" as const };
    expect(matchesRules(item, rules)).toBe(true);
    expect(matchesRules(item, { ...rules, any: ["cafe", "go"] })).toBe(true);
    expect(matchesRules(item, { ...rules, all: ["rust", "passkey"] })).toBe(true);
    expect(matchesRules(item, { ...rules, all: ["rust", "passkey"], searchIn: "title" })).toBe(false);
    expect(matchesRules(item, { ...rules, any: ["rust"], exclude: ["BROWSER"] })).toBe(false);
  });
});
