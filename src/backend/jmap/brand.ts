/** Pictures for shop mail that comes through a sending service such as Shopify or Sendcloud. */

import type { Address } from "../types";

/** Mail providers never get a logo lookup, see the app's sender pictures. */
export const MAIL_PROVIDERS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "gmx.de",
  "gmx.net",
  "web.de",
  "t-online.de",
  "freenet.de",
  "posteo.de",
  "mailbox.org",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "zoho.com",
]);

/** Services shops and newsletters send through: their address says nothing about whose mail it is. */
const SENDING_SERVICES = [
  "activecampaign.com",
  "amazonses.com",
  "brevo.com",
  "ccsend.com",
  "createsend.com",
  "getresponse.com",
  "hubspotemail.net",
  "klaviyomail.com",
  "mailchimpapp.net",
  "mailerlite.com",
  "mailgun.net",
  "mailgun.org",
  "mailjet.com",
  "mandrillapp.com",
  "mcdlv.net",
  "mcsv.net",
  "mlsend.com",
  "mtasv.net",
  "postmarkapp.com",
  "rsgsv.net",
  "sendcloud.com",
  "sendcloud.sc",
  "sendgrid.net",
  "sendinblue.com",
  "shopifyemail.com",
  "sparkpostmail.com",
];

/** Second-level labels under country codes, as in `example.co.uk`. */
const SECOND_LEVEL = new Set(["co", "com", "net", "org", "or", "ne", "ac", "gv", "gov"]);

const within = (host: string, domains: Iterable<string>) => {
  for (const domain of domains) if (host === domain || host.endsWith(`.${domain}`)) return true;
  return false;
};

/**
 * The address whose picture stands for a mail from a sending service: its Reply-To at the shop's
 * own domain, e.g. `call@shop.example` for "Shop® Store" <store+1@g.shopifyemail.com>. Only when the
 * sender's name carries that domain's name, so a Reply-To alone can't borrow another brand's logo.
 * Undefined for everything else, which keeps the sender's own address. Same rule as the app's
 * `brand_address`.
 */
export function brandAddress(from: Address, replyTo: readonly Address[]): string | undefined {
  const host = (email: string) => email.trim().toLowerCase().split("@")[1]?.replace(/\.$/, "") ?? "";
  if (!within(host(from.email), SENDING_SERVICES)) return undefined;
  const name = (from.name ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  for (const address of replyTo) {
    const domain = host(address.email);
    if (!/^[a-z0-9.-]+$/.test(domain) || within(domain, MAIL_PROVIDERS) || within(domain, SENDING_SERVICES)) continue;
    // shortcut: a short list instead of the public suffix list; enough to find the shop's name.
    const labels = domain.split(".").slice(0, -1);
    if (labels.length > 1 && domain.split(".").at(-1)!.length === 2 && SECOND_LEVEL.has(labels.at(-1)!)) labels.pop();
    const label = (labels.at(-1) ?? "").replace(/-/g, "");
    if (label.length >= 3 && name.includes(label)) return address.email.trim().toLowerCase();
  }
  return undefined;
}
