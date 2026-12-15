/**
 * Filing mail in UwUDocs over UwUMail's JMAP extension `urn:uwumail:jmap:uwudocs` (`UwUDocs/get`,
 * `/set`, `/send`). The server holds the link and sends the files; see its docs/jmap-uwudocs.md.
 */

import type { JmapSession } from "./client";
import type { UwuDocsStatus } from "../types";

export const UWUDOCS = "urn:uwumail:jmap:uwudocs";

/** On when the session names the extension for the own account. */
export function uwudocsSupported(session: Pick<JmapSession, "capabilities" | "accounts" | "accountId">): boolean {
  const account = session.accounts[session.accountId];
  return UWUDOCS in session.capabilities && !!account && UWUDOCS in account.accountCapabilities;
}

const textOrNull = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** A time as ISO string; the server may send it as one or as Unix seconds. */
function timeOf(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return new Date(value * 1000).toISOString();
  return textOrNull(value);
}

/** The first entry of `UwUDocs/get` (or the object itself); anything unreadable is "not connected". */
export function toUwuDocsStatus(value: unknown): UwuDocsStatus {
  const list = typeof value === "object" && value !== null && Array.isArray((value as { list?: unknown }).list);
  const raw = (list ? (value as { list: unknown[] }).list[0] : value) as Record<string, unknown> | undefined;
  const own = typeof raw === "object" && raw !== null ? raw : {};
  return {
    connected: own.connected === true,
    url: textOrNull(own.url),
    autoReceipts: own.autoReceipts === true,
    lastError: textOrNull(own.lastError),
    lastSentAt: timeOf(own.lastSentAt),
  };
}
