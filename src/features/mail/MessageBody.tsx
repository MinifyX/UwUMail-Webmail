import clsx from "clsx";
import DOMPurify from "dompurify";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ImageSizeProbe, Message } from "@/backend/types";
import { translate, useT } from "@/i18n";
import { markMail, type Mark } from "@/lib/dates";
import { isWebKit } from "@/lib/device";
import type { FontChoice, SenderFonts } from "@/lib/fonts";
import { escapeHtml, plainToHtml } from "@/lib/format";
import { replaceContentIds } from "@/lib/inlineImages";
import { fontVariables, rewriteElementFonts } from "@/lib/mailFonts";
import { dropLocalPictures, proxyCspSource, proxyRemoteImages, type ImageProxy } from "@/lib/remoteImages";
import { SAFE_LINK_MARKER, unwrapSafeLink, unwrapSafeLinkElement } from "@/lib/safeLinks";
import type { MailAppearance } from "@/state/settings";
import { hideLinkStatus, keepFrameOnMail, watchLinks } from "./linkEvents";
import { darkenImages, type RemoteImageLoader } from "./darkImages";
import { darkenDocument, decide, declaresDarkMode, forceColorSchemeQueries, measure } from "./darkMode";
import { FIT_ID, fitAndZoom } from "./mailZoom";
import { forwardFrameKeys } from "./readerKeys";
import { useMailFonts } from "./useMailFonts";
import { deferRemotePictures, loadRemotePictures, PICTURE_STYLES, type PictureProgress } from "./remotePictures";
import type { Anchor } from "../calendar/state";

const URL_PATTERN = /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"'\]]/g;

/** Web addresses in escaped plain text as links; a Microsoft Safe Link shows and links its real target. */
export function linkify(html: string) {
  return html.replace(URL_PATTERN, (escaped) => {
    const safe = unwrapSafeLink(unescapeHtml(escaped));
    if (!safe) return `<a href="${escaped}">${escaped}</a>`;
    const target = escapeHtml(safe.target);
    return `<a href="${target}" ${SAFE_LINK_MARKER}="${escapeHtml(safe.host)}">${target}</a>`;
  });
}

function unescapeHtml(text: string) {
  return text.replace(/&(amp|lt|gt|quot);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[name]!);
}

/**
 * The reader's own markers (`data-uwu-date`, `data-uwu-pending`, `data-uwu-src`, …) tell the app
 * what to do with an element: open a date, load a picture. A mail never gets to set them, whatever
 * later step it reaches (security-audit W-39).
 */
const OWN_MARKER = /^data-uwu-/;
const MATHML = "http://www.w3.org/1998/Math/MathML";
const XLINK = "http://www.w3.org/1999/xlink";
const purifier = DOMPurify();
purifier.addHook("uponSanitizeAttribute", (_node, data) => {
  if (OWN_MARKER.test(data.attrName)) data.keepAttr = false;
});
/** Link attributes that could point into the mail's own parts (`cid:`) or the webmail's files (`blob:`). */
const LINK_ATTRIBUTES = ["href", "xlink:href", "action", "formaction", "data"];
const OWN_FILES = /^(cid|blob):/i;

/** Such links would open a file on the webmail's origin; pictures keep their `cid:` sources (lib/inlineImages). */
function dropOwnFileLinks(node: Element) {
  for (const name of LINK_ATTRIBUTES) {
    const value = node.getAttribute(name);
    if (value === null) continue;
    // Browsers skip leading whitespace and controls and ignore tabs and newlines in a scheme.
    const scheme = [...value].filter((char) => char.charCodeAt(0) > 0x20).join("");
    if (OWN_FILES.test(scheme)) node.removeAttribute(name);
  }
}

// Microsoft Safe Links show and open their real target (lib/safeLinks). Runs after the mail's own
// markers are gone, so only the reader sets this one.
purifier.addHook("afterSanitizeAttributes", (node) => {
  dropOwnFileLinks(node);
  if (node.nodeName === "A" || node.nodeName === "AREA") unwrapSafeLinkElement(node);
  // Safari follows `href` on any MathML element, and the reader's link handler only catches
  // a/area, so such a link would open in the frame without the link question (security-audit W-45).
  if (node.namespaceURI === MATHML) {
    node.removeAttribute("href");
    node.removeAttributeNS(XLINK, "href");
  }
  // Same output whatever the font settings say; the frame decides (see lib/mailFonts).
  rewriteElementFonts(node);
});

/**
 * The engine already sanitizes HTML. We sanitize again here because the demo
 * backend can also produce message bodies. `alsoForbid` drops more elements with their content.
 */
export function sanitize(html: string, alsoForbid: string[] = []) {
  return purifier.sanitize(html, {
    WHOLE_DOCUMENT: false,
    FORBID_TAGS: [
      ...alsoForbid,
      "script",
      "iframe",
      "object",
      "embed",
      "form",
      "input",
      "button",
      "textarea",
      "select",
      "meta",
      "link",
      "base",
    ],
    FORBID_ATTR: ["srcdoc", "formaction", "ping"],
    // Without this, a leading <style> (the first thing in most newsletters) is
    // parsed into <head> and silently dropped.
    FORCE_BODY: true,
  });
}

export const ROOT_ID = "uwu-mail-root";

/**
 * The sandbox of a frame that shows a mail. `allow-same-origin` lets the webmail measure the
 * height, recolor for dark mode and read the document. Together with `allow-scripts` the sandbox
 * would isolate nothing on the webmail's origin (security-audit F-2), so that is added only for
 * WebKit (Safari on macOS, every browser on iOS): in a frame without it, WebKit never calls the
 * listeners the webmail puts on the mail's document, so a click on a link went past the link
 * question and opened the page inside the frame, and dates and shortcuts did nothing either. The
 * mail itself still runs nothing there: the sanitizer drops scripts and event attributes, the
 * document's own policy (`default-src 'none'; script-src 'none'`, the first thing in its head)
 * blocks whatever would be left, and the webmail's policy (`script-src 'self'`) applies on top.
 */
export function mailFrameSandbox(webKit: boolean) {
  return webKit ? "allow-same-origin allow-scripts" : "allow-same-origin";
}

export const MAIL_FRAME_SANDBOX = mailFrameSandbox(isWebKit);

/** Whether a mail frame shows something else than its mail, e.g. a page a link opened in it. */
export function frameStrayed(frame: HTMLIFrameElement): boolean {
  const doc = frame.contentDocument;
  // Another origin's page can't be read at all; about:blank is where a frame starts out.
  return !doc || (doc.URL !== "about:srcdoc" && doc.URL !== "about:blank");
}

/** How often a frame is put back on its mail before the reader gives up (a page fighting back). */
const MAX_RETURNS = 3;

const readable = new WeakMap<Message, string>();

/**
 * The mail's body as the reader shows it, before pictures and colors: sanitized HTML, or the plain
 * text as paragraphs with its web addresses as links. The date finder reads this very markup, so
 * the places it reports fit when they are marked in it (see lib/dates).
 */
export function readableBody(message: Message): string {
  let html = readable.get(message);
  if (html === undefined) {
    html =
      message.bodyHtml !== null
        ? sanitize(message.bodyHtml)
        : linkify(plainToHtml(message.bodyText ?? "", (lines) => translate("reader.showQuote", { count: lines })));
    readable.set(message, html);
  }
  return html;
}

/** How a found date looks in the mail: a quiet dotted line, a tint when pointed at or focused. */
const DATE_STYLE = `.uwu-date{text-decoration:underline dotted 1.5px;text-decoration-color:#ff4d8d;text-underline-offset:3px;cursor:pointer;border-radius:3px}
.uwu-date:hover,.uwu-date:focus-visible{background:rgba(255,77,141,.16);outline:none}
.uwu-date:focus-visible{box-shadow:0 0 0 2px #ff4d8d}`;

/** The frame height UwUMail pretends to have when a mail sizes things by the viewport. */
const NOMINAL_VIEWPORT_HEIGHT = 900;

/**
 * A number with a height-based viewport unit. A match only starts where no number goes on before
 * it, and a number can be split one way only, so a long run of digits costs linear time instead of
 * freezing the tab (security-audit WM-1).
 */
const VIEWPORT_HEIGHT = /(?<![\d.])(-?(?:\d+(?:\.\d+)?|\.\d+))(dvh|svh|lvh|vh|vmin|vmax)\b/gi;

/**
 * The frame is always as tall as the mail, so `100vh` inside it means "as tall
 * as myself" and grows forever. Height-based viewport units become fixed pixels.
 */
export function fixViewportHeightUnits(html: string): string {
  return html.replace(VIEWPORT_HEIGHT, (_, amount: string) => {
    const pixels = (parseFloat(amount) * NOMINAL_VIEWPORT_HEIGHT) / 100;
    return `${Math.round(pixels * 100) / 100}px`;
  });
}

/**
 * The sanitized mail with its remote pictures sent through the server when they may load and the
 * server can fetch them, and the image sources the frame's CSP allows for that.
 */
function withRemoteImages(html: string, allowRemote: boolean, imageProxy: ImageProxy | null | undefined) {
  if (!allowRemote) return { html, remote: "" };
  const origin = window.location.origin;
  // Nothing the mail names may load from the webmail's own server with the session: relative
  // addresses and ones on this origin go first (security-audit W-40).
  const foreign = dropLocalPictures(html, origin);
  // The proxy's path on our own origin only: whatever was not sent through the server can't reach
  // its sender, and no other page of this origin loads. Named outright: Firefox reads 'self' in the
  // frame's <meta> policy as about:srcdoc, which is no origin at all.
  if (imageProxy) {
    const source = proxyCspSource(imageProxy, origin);
    return { html: proxyRemoteImages(foreign, imageProxy), remote: source ? ` ${source}` : "" };
  }
  return { html: foreign, remote: " https: http:" };
}

/** The font the frame uses, and what becomes of the sender's fonts (see lib/mailFonts). */
export interface MailFonts {
  font: FontChoice;
  senderFonts: SenderFonts;
  /** The chosen font's @font-face rules, pointing at its files ("" for the system font). */
  faces: string;
  /** Those files, for the frame's `font-src`: each one exactly, so a mail can't load anything else. */
  sources: string;
}

const SYSTEM_FONTS: MailFonts = { font: "system", senderFonts: "replace", faces: "", sources: "" };

/**
 * `dark` for plain text means app colors; for HTML it means the mail's own
 * dark mode styles (only used when the mail declares them). With `deferPictures`,
 * allowed remote `<img>`s start out as placeholders for `loadRemotePictures`. `phone` is the
 * phone's reader: HTML mail goes edge to edge and is wrapped for `fitAndZoom`.
 */
export function buildDocument(
  message: Message,
  allowRemote: boolean,
  variant: "light" | "dark",
  inlineImages: ReadonlyMap<string, string> = new Map(),
  imageProxy?: ImageProxy | null,
  deferPictures = false,
  dateMarks: readonly Mark[] = [],
  fonts: MailFonts = SYSTEM_FONTS,
  phone = false,
) {
  const isHtml = message.bodyHtml !== null;
  // Only HTML mail is fitted: plain text wraps on its own and keeps its size.
  const fit = phone && isHtml;
  const dark = variant === "dark";
  const defer = isHtml && allowRemote && deferPictures;
  // Found dates are wrapped first, in the same markup they were found in.
  const marked =
    dateMarks.length > 0 ? markMail(readableBody(message), message.subject, dateMarks) : readableBody(message);
  // Before pictures are deferred: what would load from our own origin is gone first (W-40).
  const sanitized = isHtml ? (allowRemote ? dropLocalPictures(marked, window.location.origin) : marked) : "";
  const pictures = withRemoteImages(
    defer ? deferRemotePictures(sanitized, imageProxy) : sanitized,
    allowRemote,
    imageProxy,
  );
  const body = isHtml
    ? fixViewportHeightUnits(
        // cid: links survive the sanitizer, our own blob URLs wouldn't: swap them afterwards.
        forceColorSchemeQueries(replaceContentIds(pictures.html, inlineImages), dark),
      )
    : marked;
  const imageSources = `data: cid: blob:${pictures.remote}`;
  const csp = `default-src 'none'; script-src 'none'; img-src ${imageSources}; style-src 'unsafe-inline'; font-src ${fonts.sources || "'none'"}; media-src data:`;
  // The frame never scrolls itself (the reader around it does), so html/body
  // must not stretch to the frame height. Otherwise measuring and resizing
  // would feed each other. The color-scheme must match the frame element's,
  // or the engine paints an opaque white canvas behind dark content.
  const frame = `${fonts.faces ? `${fonts.faces}\n` : ""}:root{color-scheme:${dark ? "dark" : "light"};${fontVariables(fonts.faces ? fonts.font : "system", fonts.senderFonts)}}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
html,body{margin:0!important;padding:0!important;height:auto!important;min-height:0!important;overflow:hidden!important${fit ? ";touch-action:pan-x pan-y" : ""}}
#${ROOT_ID}{display:flow-root;overflow-x:auto}${fit ? `\n#${FIT_ID}{display:flow-root;width:fit-content;min-width:100%}` : ""}${dateMarks.length > 0 ? `\n${DATE_STYLE}` : ""}`;
  // HTML mail brings its own design: keep the sender's sizes and weights and only give it paper,
  // some breathing room and a font where it names none (the engine's default would be Times). On
  // the phone it goes edge to edge, like in other mail apps. A long link must not widen the mail
  // (anywhere, unlike break-word, lowers min-content): it would be shrunk to fit instead of wrapping.
  const html = `body{background:${dark ? "#1c171f" : "#ffffff"};color:${dark ? "#f8f2f6" : "#1c1420"};font-family:var(--uwu-font)}
${phone ? `#${FIT_ID}{overflow-wrap:anywhere}` : `#${ROOT_ID}{padding:16px}`}
td,th{overflow-wrap:anywhere}
a{color:${dark ? "#ff9dbf" : "#c8165f"}}`;
  const text = `body{color:${dark ? "#f8f2f6" : "#1c1420"};background:${dark ? "transparent" : "#ffffff"};font:15px/1.6 var(--uwu-font)}
#${ROOT_ID}{overflow-wrap:break-word;${dark ? "" : "padding:16px"}}
a{color:${dark ? "#ff9dbf" : "#c8165f"}}
p{margin:0 0 12px}
blockquote{margin:8px 0;padding-left:12px;border-left:3px solid ${dark ? "#4d2338" : "#ffd0e2"};color:${dark ? "#b3a8b3" : "#716672"}}
blockquote p:last-child{margin-bottom:0}
summary{cursor:pointer;width:fit-content;margin:8px 0;font-size:13px;color:${dark ? "#b3a8b3" : "#716672"}}
details[open]>summary{margin-bottom:0}`;
  // The policy comes first, before anything else in the document: in WebKit the frame may run
  // scripts (see MAIL_FRAME_SANDBOX), so this is what keeps the mail from running any of its own.
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${csp}">
<meta charset="utf-8">
<style>${frame}
${isHtml ? html : text}${defer ? `\n${PICTURE_STYLES}` : ""}</style></head><body><div id="${ROOT_ID}">${fit ? `<div id="${FIT_ID}">${body}</div>` : body}</div></body></html>`;
}

export interface PrintLabels {
  from: string;
  to: string;
  cc: string;
  date: string;
}

/**
 * A page for printing one mail: its header and the body, sanitized like in the reader, light,
 * without remote content unless it's allowed for this mail.
 */
export function buildPrintDocument(
  message: Message,
  allowRemote: boolean,
  inlineImages: ReadonlyMap<string, string>,
  labels: PrintLabels,
  date: string,
  imageProxy?: ImageProxy | null,
) {
  const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const people = (list: Message["to"]) =>
    escape(list.map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(", "));
  // The mail shares this one document with the app's own trusted header. The sanitizer drops its
  // <style> blocks -- only a selector there can reach the header's h1/table to hide it -- and the
  // body sits in its own stacking/paint box so an absolutely-positioned element cannot overlay the
  // header above it (security-audit W-3). Inline styles, which is what mail uses in practice, are kept.
  const pictures = withRemoteImages(
    message.bodyHtml !== null ? sanitize(message.bodyHtml, ["style"]) : "",
    allowRemote,
    imageProxy,
  );
  const rendered =
    message.bodyHtml !== null
      ? replaceContentIds(pictures.html, inlineImages)
      : `<div style="white-space:pre-wrap">${plainToHtml(message.bodyText ?? "")}</div>`;
  const body = `<section style="position:relative;isolation:isolate;contain:content">${rendered}</section>`;
  const imageSources = `data: blob:${pictures.remote}`;
  const rows = [
    [labels.from, people([message.from])],
    [labels.to, people(message.to)],
    ...(message.cc.length > 0 ? [[labels.cc, people(message.cc)]] : []),
    [labels.date, escape(date)],
  ]
    .map(([label, value]) => `<tr><th>${escape(label!)}</th><td>${value}</td></tr>`)
    .join("");
  // The policy first, as in buildDocument: the print frame may run scripts in WebKit, the mail may not.
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; img-src ${imageSources}; style-src 'unsafe-inline'; font-src data:">
<meta charset="utf-8">
<title>${escape(message.subject)}</title>
<style>@page{margin:16mm}body{margin:0;color:#1c1420;background:#fff;font:14px/1.5 system-ui,sans-serif}
h1{font-size:20px;margin:0 0 8px}table.head{border-collapse:collapse;margin:0 0 12px;font-size:12.5px}
table.head th{text-align:left;color:#716672;font-weight:600;padding:1px 12px 1px 0;vertical-align:top}
hr{border:0;border-top:1px solid #e6dde3;margin:0 0 16px}img{max-width:100%}</style></head>
<body><h1>${escape(message.subject)}</h1><table class="head">${rows}</table><hr>${body}</body></html>`;
}

/**
 * A feedback loop between frame size and layout grows by (almost) the same
 * amount on every frame. Images loading one after another don't look like that.
 * Records the step and reports whether the last ten steps form such a loop.
 */
export function isRunaway(
  history: { time: number; delta: number }[],
  last: number,
  next: number,
  now = performance.now(),
) {
  if (last <= 0 || next <= last) {
    history.length = 0;
    return false;
  }
  const delta = next - last;
  const previous = history[history.length - 1];
  if (previous && (now - previous.time > 120 || Math.abs(previous.delta - delta) > 2)) history.length = 0;
  history.push({ time: now, delta });
  return history.length >= 10;
}

/** What a mail looks like before any measuring. `auto` still needs the rendered mail to decide. */
export type Appearance =
  | { kind: "light"; why: "app" | "choice" }
  | { kind: "dark"; why: "app" | "native" | "choice" }
  | { kind: "darken"; why: "choice" }
  | { kind: "auto" };

export function resolveAppearance(message: Message, appDark: boolean, preference: MailAppearance): Appearance {
  if (!appDark) return { kind: "light", why: "app" };
  if (message.bodyHtml === null) {
    return preference === "light" ? { kind: "light", why: "choice" } : { kind: "dark", why: "app" };
  }
  if (preference === "light") return { kind: "light", why: "choice" };
  if (declaresDarkMode(message.bodyHtml)) return { kind: "dark", why: "native" };
  return preference === "dark" ? { kind: "darken", why: "choice" } : { kind: "auto" };
}

interface MessageBodyProps {
  message: Message;
  allowRemote: boolean;
  appearance: Appearance;
  /** Reports the result of the automatic decision. */
  onAutoDecision?: (dark: boolean) => void;
  /** Blob URLs of embedded images by Content-ID. */
  inlineImages?: ReadonlyMap<string, string>;
  /** Recolor light images while the mail is shown dark. */
  darkImages?: boolean;
  /** Reads remote images for that, where the page itself may not. */
  loadRemoteImage?: RemoteImageLoader;
  /** Sends allowed remote pictures through the server, so their senders never see the reader. */
  imageProxy?: ImageProxy | null;
  /** Asks the server for the sizes of remote pictures, so they wait in their place; see remotePictures.ts. */
  imageSizes?: ImageSizeProbe | null;
  /** Dates found in the text, underlined and clickable (see features/dates). */
  dateMarks?: readonly Mark[];
  /** A found date was clicked or pressed (its mark's index), or somewhere else in the mail (null). */
  onDate?: (index: number | null, anchor: Anchor) => void;
  /** The phone's reader: HTML edge to edge, a wide mail shrunk to fit and zoomed with two fingers. */
  phone?: boolean;
}

const NO_MARKS: readonly Mark[] = [];

/**
 * Clicks and Enter/Space on the found dates, reported with where the date sits on the page. The
 * mail runs no scripts of its own; this listens from the app, through the same-origin document.
 */
function watchDates(frame: HTMLIFrameElement, doc: Document, report: (index: number | null, anchor: Anchor) => void) {
  const anchorOf = (element: Element): Anchor => {
    const outer = frame.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    return { left: outer.left + inner.left, top: outer.top + inner.top, width: inner.width, height: inner.height };
  };
  const dateOf = (target: EventTarget | null) =>
    typeof (target as Element | null)?.closest === "function"
      ? (target as Element).closest<HTMLElement>("[data-uwu-date]")
      : null;
  const activate = (date: HTMLElement) => {
    const index = Number(date.dataset.uwuDate);
    if (Number.isInteger(index)) report(index, anchorOf(date));
  };
  doc.addEventListener("click", (event) => {
    const date = dateOf(event.target);
    // A selection that ends on a date is someone copying text, not a click.
    if (!date || !doc.getSelection()?.isCollapsed) {
      report(null, anchorOf(doc.body));
      return;
    }
    event.preventDefault();
    activate(date);
  });
  doc.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const date = dateOf(event.target);
    if (!date) return;
    // A held key opens the date once; its repeats would reach what the popover focuses (W-40).
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    // Space would scroll the reader and Enter open things elsewhere.
    event.preventDefault();
    event.stopPropagation();
    activate(date);
  });
}

export function MessageBody({
  message,
  allowRemote,
  appearance,
  onAutoDecision,
  inlineImages,
  darkImages = false,
  loadRemoteImage,
  imageProxy,
  imageSizes = null,
  dateMarks = NO_MARKS,
  onDate,
  phone = false,
}: MessageBodyProps) {
  const { t } = useT();
  const [height, setHeight] = useState(120);
  const variant = appearance.kind === "dark" ? "dark" : "light";
  const fonts = useMailFonts();
  const html = useMemo(
    () => buildDocument(message, allowRemote, variant, inlineImages, imageProxy, true, dateMarks, fonts, phone),
    [message, allowRemote, variant, inlineImages, imageProxy, dateMarks, fonts, phone],
  );
  // Remount the frame whenever the look changes: recoloring happens in the
  // loaded document, so an unchanged srcdoc alone wouldn't undo it. Embedded
  // images arriving count as a change too.
  const signature = `${message.id}|${appearance.kind}|${allowRemote}|${inlineImages?.size ?? 0}|${darkImages}|${fonts.font}|${fonts.senderFonts}|${phone}`;
  const needsPass = appearance.kind === "auto" || appearance.kind === "darken";
  const [finished, setFinished] = useState<{ signature: string; dark: boolean } | null>(null);
  const done = finished?.signature === signature ? finished : null;
  const onAutoDecisionRef = useRef(onAutoDecision);
  const onDateRef = useRef(onDate);
  useEffect(() => {
    onAutoDecisionRef.current = onAutoDecision;
    onDateRef.current = onDate;
  });
  const [progress, setProgress] = useState<(PictureProgress & { signature: string }) | null>(null);
  // A mail that goes away under the pointer never reports the pointer leaving its link.
  useEffect(() => hideLinkStatus, [signature]);
  /** Stops what the shown document started: picture loading, recoloring, measuring. */
  const teardown = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      teardown.current?.();
      teardown.current = null;
    },
    [signature],
  );
  /** Documents already set up, so the early start and the load event never both do it. */
  const prepared = useRef(new WeakSet<Document>());
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const returns = useRef({ signature: "", count: 0 });

  /** The frame loaded something: its mail, to set up, or something else, to replace by the mail. */
  const onLoad = (frame: HTMLIFrameElement) => {
    if (!frameStrayed(frame)) {
      setUp(frame);
      return;
    }
    if (returns.current.signature !== signature) returns.current = { signature, count: 0 };
    if (returns.current.count >= MAX_RETURNS) return;
    returns.current.count += 1;
    // React wouldn't set an unchanged srcdoc again; setting it loads the mail anew.
    frame.srcdoc = html;
  };

  const setUp = (frame: HTMLIFrameElement) => {
    const doc = frame.contentDocument;
    const root = doc?.getElementById(ROOT_ID);
    if (!doc || !root || prepared.current.has(doc)) return;
    prepared.current.add(doc);
    teardown.current?.();
    const stops: (() => void)[] = [];
    teardown.current = () => {
      for (const stop of stops) stop();
    };

    let shownDark = variant === "dark";
    if (needsPass) {
      const dark = appearance.kind === "darken" || decide(measure(root)) === "darken";
      if (dark) darkenDocument(root);
      if (appearance.kind === "auto") onAutoDecisionRef.current?.(dark);
      setFinished({ signature, dark });
      shownDark = dark;
    }
    // Also for mails with their own dark mode: their images are usually still made for white paper.
    if (darkImages && shownDark && message.bodyHtml !== null) {
      stops.push(darkenImages(root, allowRemote ? loadRemoteImage : undefined));
    }
    // After darkenImages, which follows each picture from the moment it gets its real address. Only
    // where remote pictures may load at all: the probe makes the server fetch each address.
    if (allowRemote && message.bodyHtml !== null) {
      stops.push(loadRemotePictures(root, imageSizes, (next) => setProgress({ ...next, signature })));
    }

    let pending = 0;
    let last = 0;
    let frozen = false;
    const growth: { time: number; delta: number }[] = [];
    // Measure the content wrapper, not the document: the document is never
    // smaller than the frame, so it would only ever grow. Updates wait for the
    // next frame, which also avoids ResizeObserver loop errors.
    const observer = new ResizeObserver(() => updateHeight());
    const updateHeight = () => {
      if (frozen) return;
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        const next = Math.max(Math.ceil(root.getBoundingClientRect().height), 24);
        if (Math.abs(next - last) <= 1) return;
        if (isRunaway(growth, last, next)) {
          // Some layout keeps growing with its own frame. Stop following it
          // rather than stretching the mail forever.
          frozen = true;
          observer.disconnect();
          return;
        }
        last = next;
        setHeight(next);
      });
    };
    // A zoom changes the height on purpose; that growth is no runaway layout.
    if (phone && message.bodyHtml !== null) stops.push(fitAndZoom(doc, root, () => (growth.length = 0)));
    updateHeight();
    observer.observe(root);
    stops.push(() => {
      observer.disconnect();
      cancelAnimationFrame(pending);
    });
    // Images load after the document; their size changes the height too.
    doc.addEventListener("load", updateHeight, true);
    // Before the shortcuts: Enter and Space on a date are the date's.
    if (dateMarks.length > 0) watchDates(frame, doc, (index, anchor) => onDateRef.current?.(index, anchor));
    // ↑/↓ and the other shortcuts keep working while the focus is inside the mail.
    forwardFrameKeys(frame, doc);
    watchLinks(frame, doc);
    keepFrameOnMail(doc);
  };

  // A srcdoc frame's load event waits for every picture in it, and one dead host held the whole
  // mail back. So the document is set up as soon as it is parsed; the load event stays as a
  // fallback. Always the latest `setUp`, which knows the current look.
  const setUpRef = useRef(setUp);
  useEffect(() => {
    setUpRef.current = setUp;
  });
  useEffect(() => {
    let frame = 0;
    const until = performance.now() + 10_000;
    const check = () => {
      const element = frameRef.current;
      const doc = element?.contentDocument;
      if (
        element &&
        doc &&
        doc.URL === "about:srcdoc" &&
        doc.readyState !== "loading" &&
        doc.getElementById(ROOT_ID) &&
        !prepared.current.has(doc)
      ) {
        setUpRef.current(element);
        return;
      }
      if (performance.now() < until) frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [html, signature]);

  const scheme = variant === "dark" || done?.dark ? "dark" : "light";
  // Hide until recolored, so dark mode never flashes white paper.
  const hidden = needsPass && !done;
  const loading = progress?.signature === signature && progress.done < progress.total ? progress : null;
  const label = loading ? t("reader.remoteProgress", { done: loading.done, total: loading.total }) : "";

  return (
    <div className="relative">
      {loading && (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={loading.total}
          aria-valuenow={loading.done}
          aria-valuetext={label}
          aria-label={label}
          // Over the top of the mail rather than above it, so nothing moves when it comes and goes;
          // a moment late, so pictures that come quickly don't flash it.
          className="pointer-events-none absolute inset-x-0 top-0 z-10 animate-fade [animation-delay:300ms] [animation-fill-mode:both]"
        >
          <div className="h-[3px] overflow-hidden rounded-t-2xl bg-accent-tint">
            <div
              className="h-full bg-accent-solid transition-[width] duration-200"
              style={{ width: `${(loading.done / loading.total) * 100}%` }}
            />
          </div>
          <span className="absolute top-2 right-2 rounded-full border border-hairline bg-surface/90 px-2 py-0.5 text-caption font-semibold text-muted tabular-nums shadow-sm">
            {label}
          </span>
        </div>
      )}
      <iframe
        key={signature}
        ref={frameRef}
        title={message.subject}
        // See MAIL_FRAME_SANDBOX: the webmail's listeners need allow-scripts in WebKit only, the
        // mail's own code is kept out by the sanitizer and the document's policy.
        sandbox={MAIL_FRAME_SANDBOX}
        srcDoc={html}
        onLoad={(event) => onLoad(event.currentTarget)}
        style={{ height, colorScheme: scheme, opacity: hidden ? 0 : 1 }}
        className={clsx(
          "block w-full border-0 transition-opacity duration-150",
          !(phone && message.bodyHtml !== null) && "rounded-2xl",
        )}
      />
    </div>
  );
}
