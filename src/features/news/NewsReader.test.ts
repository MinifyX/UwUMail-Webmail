import "@/test/dom";
import { describe, expect, it } from "vitest";
import { feedDocument } from "./NewsReader";

const ORIGIN = "https://mail.example.com";
const proxy = (url: string) => `/jmap/image/a1?url=${encodeURIComponent(url)}`;
const body = (page: string) => new DOMParser().parseFromString(page, "text/html");

describe("feedDocument", () => {
  it("resolves relative addresses against the article and keeps pictures on the proxy", () => {
    const page = body(
      feedDocument(
        `<a href="/more">more</a><img src="${proxy("https://img.example.net/a.png")}"><img src="${ORIGIN}/jmap/session">`,
        false,
        ORIGIN,
        "https://blog.example.net/posts/1",
        proxy,
      ),
    );
    expect(page.querySelector("a")?.getAttribute("href")).toBe("https://blog.example.net/more");
    const [remote, local] = Array.from(page.querySelectorAll("img"));
    expect(remote?.getAttribute("src")).toBe(proxy("https://img.example.net/a.png"));
    expect(local?.hasAttribute("src")).toBe(false);
    const csp = page.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content");
    expect(csp).toContain(`img-src data: ${ORIGIN}/jmap/image/a1;`);
  });

  it("drops relative addresses without an article to resolve them against", () => {
    const page = body(feedDocument(`<a href="/more">more</a><img src="pic.png">`, false, ORIGIN, null, null));
    expect(page.querySelector("a")?.hasAttribute("href")).toBe(false);
    expect(page.querySelector("img")?.hasAttribute("src")).toBe(false);
    expect(page.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content")).toContain(
      "img-src data:;",
    );
  });
});
