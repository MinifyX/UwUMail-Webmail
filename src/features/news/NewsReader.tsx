import { Button, EmptyState, IconButton, ICONS, Segmented } from "@uwusuite/design";
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { backend } from "@/backend/backend";
import type { NewsItem } from "@/backend/types";
import { dropLocalPictures, proxyCspSource, proxyRemoteImages, type ImageProxy } from "@/lib/remoteImages";
import { LoadFailed } from "@/components/LoadFailed";
import { NyuScene } from "@/components/nyu/scenes";
import { useT } from "@/i18n";
import { formatLongDate } from "@/lib/format";
import { itemDate, sourceName } from "@/lib/news";
import { useAccounts, useThread } from "@/lib/queries";
import { useResolvedTheme } from "@/lib/theme";
import { MessageView } from "../mail/MessageView";
import { MAIL_FRAME_SANDBOX, sanitize } from "../mail/MessageBody";
import { hideLinkStatus, keepFrameOnMail, watchLinks } from "../mail/linkEvents";
import { useNewsActions, useNewsContent, useNewsSources } from "./useNews";

/** `value` as an absolute address, relative ones against `base`; null when that isn't possible. */
function absolute(value: string, base: string | null): string | null {
  try {
    return new URL(value.trim(), base ?? undefined).href;
  } catch {
    return null;
  }
}

/**
 * The page a feed item is shown in: the server's cleaned HTML, cleaned once more, in a frame that
 * runs nothing and loads pictures only through the server's picture proxy, the way the mail reader
 * does. Relative addresses are resolved against the article's page (or dropped without one), and
 * nothing may load from the webmail's own origin. Links go through the mail reader's link question
 * (watchLinks in FeedFrame) and open in a new tab, without a referrer.
 */
export function feedDocument(
  html: string,
  dark: boolean,
  origin: string,
  link: string | null,
  imageProxy: ImageProxy | null,
): string {
  const doc = new DOMParser().parseFromString(`<body>${sanitize(html, ["style"])}</body>`, "text/html");
  const base = link && /^https?:/i.test(link) ? absolute(link, null) : null;
  const proxyPath = imageProxy ? proxyCspSource(imageProxy, origin) : null;
  for (const img of doc.querySelectorAll("img[src]")) {
    // The server already sent it through the proxy: back to the picture's own address, so it goes
    // through the same checks as any other. shortcut: assumes the proxy takes it as `?url=`.
    const url = absolute(img.getAttribute("src")!, origin);
    const original = url && proxyPath && url.startsWith(proxyPath) ? new URL(url).searchParams.get("url") : null;
    if (original) img.setAttribute("src", original);
  }
  for (const element of doc.querySelectorAll("[href], [src]")) {
    for (const name of ["href", "src"]) {
      const value = element.getAttribute(name);
      if (value === null) continue;
      const resolved = absolute(value, base);
      if (resolved === null) element.removeAttribute(name);
      else element.setAttribute(name, resolved);
    }
  }
  for (const a of doc.querySelectorAll("a")) a.setAttribute("rel", "noopener noreferrer");
  const foreign = dropLocalPictures(doc.body.innerHTML, origin);
  const body = imageProxy ? proxyRemoteImages(foreign, imageProxy) : foreign;
  // Named outright: Firefox reads 'self' in a srcdoc frame's policy as no origin at all.
  const csp = `default-src 'none'; script-src 'none'; img-src data:${proxyPath ? ` ${proxyPath}` : ""}; style-src 'unsafe-inline'`;
  const ink = dark ? "#f8f2f6" : "#1c1420";
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${csp}">
<meta charset="utf-8"><meta name="referrer" content="no-referrer"><base target="_blank">
<style>:root{color-scheme:${dark ? "dark" : "light"}}
html,body{margin:0;padding:0;height:auto;overflow:hidden}
body{display:flow-root}
body{color:${ink};background:transparent;font:16px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:break-word}
a{color:${dark ? "#ff9dbf" : "#c8165f"}}
img,video,figure{max-width:100%;height:auto}
figure{margin:16px 0}
pre{white-space:pre-wrap}
blockquote{margin:12px 0;padding-left:12px;border-left:3px solid ${dark ? "#4d2338" : "#ffd0e2"}}</style></head>
<body>${body}</body></html>`;
}

/** The frame grows with its content, so the reader around it scrolls as one page. */
function FeedFrame({ html, title, link }: { html: string; title: string; link: string | null }) {
  const dark = useResolvedTheme() === "dark";
  const imageProxy = useMemo(() => backend().imageProxy(), []);
  const srcDoc = useMemo(
    () => feedDocument(html, dark, window.location.origin, link, imageProxy),
    [html, dark, link, imageProxy],
  );
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(40);
  // The body, not the document: the document is at least as tall as the frame already is.
  const measure = () => {
    const body = frame.current?.contentDocument?.body;
    if (body) setHeight(Math.ceil(body.getBoundingClientRect().height));
  };
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    let observer: ResizeObserver | null = null;
    const onLoad = () => {
      measure();
      const doc = node.contentDocument;
      if (doc) {
        watchLinks(node, doc);
        keepFrameOnMail(doc);
      }
      const body = doc?.body;
      if (body && "ResizeObserver" in window) {
        observer = new ResizeObserver(measure);
        observer.observe(body);
      }
    };
    node.addEventListener("load", onLoad);
    return () => {
      node.removeEventListener("load", onLoad);
      observer?.disconnect();
      hideLinkStatus();
    };
  }, [srcDoc]);
  return (
    <iframe
      ref={frame}
      key={srcDoc}
      title={title}
      srcDoc={srcDoc}
      // As a mail: links ask first (watchLinks), the article itself runs nothing, see MAIL_FRAME_SANDBOX.
      sandbox={MAIL_FRAME_SANDBOX}
      style={{ height }}
      className="block w-full border-0"
    />
  );
}

/** A newsletter: the mail itself, with its picture protection and unsubscribe. */
function NewsletterMail({ emailId }: { emailId: string }) {
  const { t } = useT();
  const { data, isPending, isError, refetch } = useThread(backend().mailThreadId(emailId));
  const { data: accounts = [] } = useAccounts();
  const message = data?.messages.find((m) => m.id === emailId) ?? data?.messages[0];
  if (isPending) return <p className="p-6 text-meta text-muted">{t("news.loading")}</p>;
  if (isError && !data) return <LoadFailed text={t("news.contentFailed")} retry={refetch} />;
  if (!message) return <p className="p-6 text-meta text-muted">{t("news.mailGone")}</p>;
  return <MessageView message={message} accounts={accounts} collapsed={false} onExpand={() => undefined} />;
}

export function NewsReader({
  item,
  className,
  onBack,
}: {
  item: NewsItem | null;
  className?: string;
  onBack?: () => void;
}) {
  const { t, i18n } = useT();
  const actions = useNewsActions();
  const { data: sources = [] } = useNewsSources();
  const isFeed = item !== null && item.emailId === null;
  const { data: content, isError, refetch } = useNewsContent(isFeed ? item.id : null);
  // The article's full text instead of the feed's, for the item it was picked on.
  const [fullFor, setFullFor] = useState<string | null>(null);
  const fullText = item !== null && fullFor === item.id;

  // Opening it reads it, once per item.
  const id = item?.id;
  useEffect(() => {
    if (item && !item.isRead) void actions.setRead(item, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!item) {
    return (
      <section className={clsx("flex h-full items-center justify-center bg-surface", className)}>
        <EmptyState art={<NyuScene name="pick" />} title={t("news.pick.title")} body={t("news.pick.body")} />
      </section>
    );
  }

  const source = sources.find((s) => s.id === item.sourceId);
  const html = fullText && content?.fullTextHtml ? content.fullTextHtml : (content?.contentHtml ?? "");

  return (
    <section className={clsx("@container flex h-full min-w-0 flex-col bg-surface", className)} aria-label={item.title}>
      <header className="flex items-center gap-1 border-b border-hairline px-3 py-2">
        {/* Back to the list where the list isn't beside it. */}
        {onBack && <IconButton icon={ICONS.back} label={t("reader.back")} onClick={onBack} className="lg:hidden" />}
        <span className="flex-1" />
        <IconButton
          icon={ICONS.favorite}
          label={item.isStarred ? t("news.unstar") : t("news.star")}
          aria-pressed={item.isStarred}
          className={clsx(item.isStarred && "text-accent-ink")}
          onClick={() => void actions.toggleStar(item)}
        />
        <IconButton
          icon={ICONS.unread}
          label={item.isRead ? t("news.markUnread") : t("news.markRead")}
          onClick={() => void actions.setRead(item, !item.isRead)}
        />
        {item.link && (
          <IconButton
            icon={ICONS.openExternal}
            label={t("news.openInBrowser")}
            onClick={() => window.open(item.link!, "_blank", "noopener,noreferrer")}
          />
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {isFeed ? (
          <article className="mx-auto flex max-w-[720px] flex-col gap-4 px-5 pt-5 pb-10">
            <header className="flex flex-col gap-1.5">
              <p className="text-meta font-semibold text-accent-ink">{source ? sourceName(source) : ""}</p>
              <h1 className="text-title leading-tight font-extrabold tracking-[-0.01em] text-balance">
                {item.title || t("news.untitled")}
              </h1>
              <p className="text-meta text-muted">
                {[item.author, formatLongDate(itemDate(item), i18n.language)].filter(Boolean).join(" · ")}
              </p>
            </header>
            {item.hasFullText && (
              <Segmented
                label={t("news.show")}
                value={fullText ? "full" : "feed"}
                onChange={(value) => setFullFor(value === "full" ? item.id : null)}
                options={[
                  { value: "feed", label: t("news.feedText") },
                  { value: "full", label: t("news.fullText") },
                ]}
                className="self-start"
              />
            )}
            {isError ? (
              <LoadFailed text={t("news.contentFailed")} retry={refetch} />
            ) : content ? (
              html ? (
                <FeedFrame html={html} title={item.title} link={item.link} />
              ) : (
                <p className="text-reading">{item.summary}</p>
              )
            ) : (
              <p className="text-meta text-muted">{t("news.loading")}</p>
            )}
            {item.link && (
              <Button
                icon={ICONS.openExternal}
                className="self-start"
                onClick={() => window.open(item.link!, "_blank", "noopener,noreferrer")}
              >
                {t("news.openInBrowser")}
              </Button>
            )}
          </article>
        ) : (
          <NewsletterMail emailId={item.emailId!} />
        )}
      </div>
    </section>
  );
}
