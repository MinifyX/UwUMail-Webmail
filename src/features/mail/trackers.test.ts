import { describe, expect, it } from "vitest";
import type { Message } from "@/backend/types";
import { i18n } from "@/i18n";
import { isPlaceholder } from "./imageSizes";
import { buildDocument } from "./MessageBody";
import { BUILTIN_TRACKERS, blocksTrackers, matchesTracker, stripTrackers, type BlockTrackers } from "./trackers";

// Same table as the server's trackers.rs tests and the client's copy.
describe("matchesTracker", () => {
  const extra = ["pixel.example.net", "news.example.org/t/"];
  const patterns = [...BUILTIN_TRACKERS, ...extra];

  it.each([
    "https://u1.ct.sendgrid.net/wf/open?upn=x",
    "https://links.shop.example/wf/open?upn=x",
    "https://shop.us1.list-manage.com/track/open.php?u=1",
    "https://mandrillapp.com/track/open.php?u=1",
    "https://a.r.us-east-1.awstrack.me/I0/0100/a",
    "https://click.e.shop.example/open.aspx?x",
    "https://t.sidekickopen01.com/e1t/o/5/a",
    "https://email.mg1.substack.com/o/eJx",
    "https://e.customeriomail.com/e/o/eyJ",
    "https://x.r.sh.d.sendibt3.com/tr/op/a",
    "https://pixel.example.net/a.gif",
    "https://a.pixel.example.net/b",
    "https://news.example.org/t/1.gif",
  ])("blocks %s", (url) => {
    expect(matchesTracker(url, patterns)).toBe(true);
  });

  it.each([
    "https://u1.ct.sendgrid.net/ls/click?upn=x",
    "https://shop.us1.list-manage.com/track/click?u=1",
    "https://a.r.us-east-1.awstrack.me/L0/https:%2F%2Fshop.example",
    "https://t.sidekickopen01.com/e1t/c/5/a",
    "https://cdn.shop.example/images/logo.png",
    "https://notpixel.example.net/a.gif",
    "https://news.example.org/tx/1.gif",
    "ftp://pixel.example.net/a",
  ])("leaves %s", (url) => {
    expect(matchesTracker(url, patterns)).toBe(false);
  });

  it("needs the extra list for admin patterns", () => {
    expect(matchesTracker("https://pixel.example.net/a.gif", BUILTIN_TRACKERS)).toBe(false);
  });
});

describe("blocksTrackers", () => {
  const policy = (block: boolean, enforced = false) => ({ block, enforced, extra: [] });

  it("follows the server by default, on without one", () => {
    expect(blocksTrackers(null, "server")).toBe(true);
    expect(blocksTrackers(policy(false), "server")).toBe(false);
    expect(blocksTrackers(policy(true), "server")).toBe(true);
  });

  it("lets the user choose", () => {
    expect(blocksTrackers(policy(false), "on")).toBe(true);
    expect(blocksTrackers(policy(true), "off")).toBe(false);
    expect(blocksTrackers(null, "off")).toBe(false);
  });

  it("ignores the choice while the server enforces", () => {
    expect(blocksTrackers(policy(false, true), "off")).toBe(true);
  });
});

describe("stripTrackers", () => {
  const img = (attributes: string, src = "https://cdn.shop.example/p.gif") =>
    `<p>Hi</p><img src="${src}" ${attributes}>`;

  it.each([
    'width="1" height="1"',
    'style="width:1px;height:1px"',
    'width="0"',
    'style="display:none"',
    'style="Visibility : Hidden"',
    "hidden",
  ])("strips a declared tiny or hidden picture: %s", (attributes) => {
    expect(stripTrackers(img(attributes), []).count).toBe(1);
  });

  it.each(["", 'width="1" height="20"', 'style="display:none" width="600"'])(
    "keeps a picture that is no pixel: %s",
    (attributes) => {
      const html = img(attributes);
      expect(stripTrackers(html, [])).toEqual({ html, count: 0 });
    },
  );

  it("leaves data: and cid: pictures alone", () => {
    for (const src of ["data:image/gif;base64,R0lGOD", "cid:logo@shop.example"]) {
      const html = img('width="1" height="1"', src);
      expect(stripTrackers(html, ["pixel.example.net"])).toEqual({ html, count: 0 });
    }
  });

  it("matches a srcset candidate and the admin list", () => {
    const html =
      '<img srcset="https://u1.ct.sendgrid.net/wf/open?upn=x 1x, https://cdn.shop.example/a.png 2x" loading="lazy">' +
      '<img src="https://pixel.example.net/a.gif">' +
      '<img src="https://cdn.shop.example/logo.png">';
    const { html: out, count } = stripTrackers(html, ["pixel.example.net"]);
    expect(count).toBe(2);
    const root = document.createElement("div");
    root.innerHTML = out;
    const images = root.querySelectorAll("img");
    expect(images).toHaveLength(3);
    expect(isPlaceholder(images[0]!.getAttribute("src"))).toBe(true);
    expect(images[0]!.hasAttribute("srcset")).toBe(false);
    expect(images[0]!.hasAttribute("loading")).toBe(false);
    expect(isPlaceholder(images[1]!.getAttribute("src"))).toBe(true);
    expect(images[2]!.getAttribute("src")).toBe("https://cdn.shop.example/logo.png");
  });
});

describe("a tracker in the reader", () => {
  const proxy = (url: string) => `/jmap/image/a1?url=${encodeURIComponent(url)}`;
  const body = '<p>Sale</p><img src="https://cdn.shop.example/open.gif" width="1" height="1">';
  const read = (choice: BlockTrackers) => {
    const message = mail(body);
    const html = blocksTrackers(null, choice) ? stripTrackers(body, []).html : body;
    return buildDocument({ ...message, bodyHtml: html }, true, "light", new Map(), proxy, true);
  };

  it("is never proxied or probed, and the hint counts it", async () => {
    expect(read("server")).not.toContain("cdn.shop.example");
    await i18n.changeLanguage("de");
    expect(i18n.t("reader.trackersBlocked", { count: 1 })).toBe("1 Tracker blockiert");
  });

  it("loads like any picture when blocking is off", () => {
    expect(read("off")).toContain(encodeURIComponent("https://cdn.shop.example/open.gif"));
  });
});

function mail(bodyHtml: string): Message {
  return {
    id: "m1",
    threadId: "t1",
    accountId: "a1",
    folderId: "f1",
    from: { email: "news@shop.example" },
    to: [],
    cc: [],
    replyTo: [],
    subject: "News",
    date: "2026-09-14T10:00:00Z",
    flags: { seen: false, flagged: false, answered: false, draft: false },
    snippet: "",
    bodyHtml,
    bodyText: null,
    hasRemoteContent: true,
    attachments: [],
  };
}

describe("patterns from the server", () => {
  it("never lets a bare or short `*` take every picture", () => {
    expect(matchesTracker("https://cdn.shop.example/logo.png", ["*", "*/", "*/o"])).toBe(false);
  });
});
