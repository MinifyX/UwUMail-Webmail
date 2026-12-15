// Tracking pixels, never fetched. Keep identical with UwUMail-Client/Webmail.
//
// A tracker is a remote `<img>` that declares itself tiny or hidden, or whose address matches a
// known open-pixel path (built in, plus the server admin's list). It gets a placeholder of its own
// size before anything is proxied or size-probed, so neither the server nor the browser ever asks
// for it. Links are never looked at: click tracking stays a working link.
//
// shortcut: CSS background trackers not stripped, add to proxyCss if seen in real mail

import {
  isRemote,
  isTrackingPixel,
  parseSrcset,
  placeholderFromMail,
  placeholderSource,
  sizeFromMail,
  type PartialSize,
} from "./imageSizes";

/** What the mail server says about trackers (session capability); null when it says nothing. */
export interface TrackerPolicy {
  block: boolean;
  enforced: boolean;
  extra: string[];
}

export type BlockTrackers = "server" | "on" | "off";

/**
 * Open-pixel paths of the big senders, never their click paths. Same list as the server's
 * `uwumail-smtp/src/trackers.rs`. Patterns: `host` or `host/path-prefix`, `*` as host only with
 * a path.
 */
export const BUILTIN_TRACKERS: readonly string[] = [
  "*/wf/open", // SendGrid (and Braze on SendGrid)
  "list-manage.com/track/open.php", // Mailchimp
  "mandrillapp.com/track/open.php", // Mandrill
  "awstrack.me/I0/", // Amazon SES
  "*/open.aspx", // Salesforce Marketing Cloud
  "*/e1t/o/", // HubSpot
  "*/e2t/o/", // HubSpot
  "substack.com/o/", // Substack (Mailgun)
  "customeriomail.com/e/o/", // Customer.io
  "*/tr/op/", // Brevo/Sendinblue
];

function matchesPattern(host: string, path: string, pattern: string): boolean {
  const slash = pattern.indexOf("/");
  const patternHost = slash < 0 ? pattern : pattern.slice(0, slash);
  const prefix = slash < 0 ? "" : pattern.slice(slash);
  if (patternHost !== "*" && host !== patternHost && !host.endsWith(`.${patternHost}`)) return false;
  return path.startsWith(prefix);
}

/** Whether an http(s) address matches any pattern: host or subdomain, then raw path prefix. */
export function matchesTracker(url: string, patterns: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  return patterns.some((pattern) => matchesPattern(host, parsed.pathname, pattern));
}

/** Whether this message's trackers stay unfetched: the server's enforcement beats the choice. */
export function blocksTrackers(policy: TrackerPolicy | null, choice: BlockTrackers): boolean {
  if (policy?.enforced) return true;
  if (choice === "on") return true;
  if (choice === "off") return false;
  return policy?.block ?? true;
}

const HIDDEN =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0*)?)\s*(?:!\s*important\s*)?(?:;|$)/i;

function isTracker(image: Element, mail: PartialSize, patterns: readonly string[]): boolean {
  const src = image.getAttribute("src");
  const srcset = image.getAttribute("srcset");
  const remote = [
    ...(isRemote(src) ? [src!] : []),
    ...(srcset
      ? parseSrcset(srcset)
          .map((candidate) => candidate.url)
          .filter(isRemote)
      : []),
  ];
  if (remote.length === 0) return false;
  // Undeclared size is no tracker here; remotePictures keeps one that turns out tiny invisible.
  if ((mail.width !== null || mail.height !== null) && isTrackingPixel(null, mail)) return true;
  // A hidden responsive picture (width="600") is a layout trick, not a pixel.
  const hidden = image.hasAttribute("hidden") || HIDDEN.test(image.getAttribute("style") ?? "");
  if (hidden && (mail.width ?? 0) <= 2 && (mail.height ?? 0) <= 2) return true;
  return remote.some((url) => matchesTracker(url, patterns));
}

/**
 * Puts a placeholder of its declared size in place of every tracker `<img>`. Parsed in a
 * `<template>`, where nothing loads. Returns the input itself when nothing matched.
 */
export function stripTrackers(html: string, extra: readonly string[]): { html: string; count: number } {
  const template = document.createElement("template");
  template.innerHTML = html;
  const patterns = [...BUILTIN_TRACKERS, ...extra];
  let count = 0;
  for (const image of Array.from(template.content.querySelectorAll("img"))) {
    const mail = sizeFromMail({
      width: image.getAttribute("width"),
      height: image.getAttribute("height"),
      style: image.getAttribute("style"),
    });
    if (!isTracker(image, mail, patterns)) continue;
    image.setAttribute("src", placeholderSource(placeholderFromMail(mail)));
    image.removeAttribute("srcset");
    image.removeAttribute("loading");
    count++;
  }
  return count ? { html: template.innerHTML, count } : { html, count: 0 };
}
