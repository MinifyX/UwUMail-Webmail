/**
 * Filing mail in a document service (UwUDocs, Paperless-ngx or Papra) over UwUMail's JMAP
 * extension `urn:uwumail:jmap:uwudocs` (`UwUDocs/get`, `/set`, `/send`). The server holds the
 * link and sends the files; see its docs/jmap-uwudocs.md.
 */

import type { JmapSession } from "./client";
import type { FilingKind, UwuDocsStatus } from "../types";

export const UWUDOCS = "urn:uwumail:jmap:uwudocs";

/** On when the session names the extension for the own account. */
export function uwudocsSupported(session: Pick<JmapSession, "capabilities" | "accounts" | "accountId">): boolean {
  const account = session.accounts[session.accountId];
  return UWUDOCS in session.capabilities && !!account && UWUDOCS in account.accountCapabilities;
}

const isKind = (value: unknown): value is FilingKind =>
  value === "uwudocs" || value === "paperless" || value === "papra";

/** The services the server can file in; one that doesn't say knows only UwUDocs. */
export function filingKinds(session: Pick<JmapSession, "capabilities">): FilingKind[] {
  const { kinds } = (session.capabilities[UWUDOCS] ?? {}) as { kinds?: unknown };
  return Array.isArray(kinds) ? kinds.filter(isKind) : ["uwudocs"];
}

const textOrNull = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** A time as ISO string; the server may send it as one or as Unix seconds. */
function timeOf(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return new Date(value * 1000).toISOString();
  return textOrNull(value);
}

/** The first entry of `UwUDocs/get` (or the object itself); anything unreadable is "not connected". */
export function toUwuDocsStatus(value: unknown, kinds: FilingKind[]): UwuDocsStatus {
  const list = typeof value === "object" && value !== null && Array.isArray((value as { list?: unknown }).list);
  const raw = (list ? (value as { list: unknown[] }).list[0] : value) as Record<string, unknown> | undefined;
  const own = typeof raw === "object" && raw !== null ? raw : {};
  const connected = own.connected === true;
  return {
    kinds,
    connected,
    kind: connected ? (isKind(own.kind) ? own.kind : "uwudocs") : null,
    url: textOrNull(own.url),
    organizationId: textOrNull(own.organizationId),
    lastError: textOrNull(own.lastError),
    lastSentAt: timeOf(own.lastSentAt),
  };
}
