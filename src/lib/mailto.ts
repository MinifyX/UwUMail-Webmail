import type { Address, MailtoDraft } from "@/backend/types";

/**
 * The address part and the header fields of a `mailto:` link, decoded each on its own (RFC 6068):
 * names in lower case, and `+` is a plus, not the space of a web form. `to` is null where its
 * percent signs make no sense. Null for any other link.
 */
export function readMailto(link: string): { to: string | null; fields: Map<string, string[]> } | null {
  const match = /^mailto:([^?#]*)(?:\?([^#]*))?/i.exec(link.replace(/[\t\r\n]/g, "").trim());
  if (!match) return null;
  const fields = new Map<string, string[]>();
  for (const pair of match[2]?.split("&") ?? []) {
    const [, name, value] = /^([^=]*)=?(.*)$/s.exec(pair)!;
    const key = name!.toLowerCase();
    fields.set(key, [...(fields.get(key) ?? []), decode(value!) ?? value!]);
  }
  return { to: decode(match[1]!), fields };
}

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Several addresses in one text; a comma within quotes belongs to the address. */
function addresses(value: string): Address[] {
  return (value.match(/(?:"[^"]*"|[^,;"])+/g) ?? [])
    .map((part) => part.trim())
    .filter((part) => part.includes("@") && !/\s/.test(part))
    .map((email) => ({ email }));
}

/**
 * Reads a `mailto:` link into a draft, like the engine does (crates/uwumail-core/src/mailto.rs):
 * when a link in a mail is followed, and in the webmail when the server hands one over as `?mailto=…`.
 */
export function parseMailto(link: string): MailtoDraft | null {
  const read = readMailto(link);
  if (!read) return null;
  const all = (name: string) => read.fields.get(name) ?? [];
  return {
    to: [read.to ?? "", ...all("to")].flatMap(addresses),
    cc: all("cc").flatMap(addresses),
    bcc: all("bcc").flatMap(addresses),
    subject: all("subject")[0] ?? "",
    body: (all("body")[0] ?? "").replace(/\r\n/g, "\n"),
  };
}
