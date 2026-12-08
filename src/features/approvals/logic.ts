/**
 * Approvals of AI assistants: what the dialog and the banner decide without React, so it can be
 * tested on its own.
 */

import type { McpApproval, McpApprovalDetails, McpApprovalStatus, McpOptions } from "@/backend/types";

/** A JMAP Id (RFC 8620, 1.2): 1 to 255 of A-Z, a-z, 0-9, "-" and "_". */
const JMAP_ID = /^[A-Za-z0-9_-]{1,255}$/;

export function isApprovalId(value: unknown): value is string {
  return typeof value === "string" && JMAP_ID.test(value);
}

/** The query parameter a notification click (or a link) opens an approval with: `?approval=q17`. */
export const APPROVAL_PARAM = "approval";

/**
 * The approval an address names, and the address without it, so a reload doesn't open it again.
 * `?approval` alone (or `?approval=`) opens the list; null when it names none.
 */
export function approvalFromSearch(search: string): { id: string | null; rest: string } | null {
  const params = new URLSearchParams(search);
  if (!params.has(APPROVAL_PARAM)) return null;
  const value = params.get(APPROVAL_PARAM) ?? "";
  params.delete(APPROVAL_PARAM);
  const rest = params.toString();
  return { id: isApprovalId(value) ? value : null, rest: rest ? `?${rest}` : "" };
}

/** Whether a yes can be given here: still pending, and assistants are on (declining works without). */
export function canApprove(approval: Pick<McpApproval, "status">, options: McpOptions | null | undefined): boolean {
  return approval.status === "pending" && options?.enabled === true;
}

/**
 * Whether the details can be shown completely, so that a yes means something: not for a kind this
 * webmail doesn't know, nor for an event change whose changes can't be read. Only a no is offered then.
 */
export function detailsApprovable(details: McpApprovalDetails): boolean {
  if (details.kind === "unknown") return false;
  if ("changes" in details && details.changes === "unreadable") return false;
  return true;
}

export function canDecline(approval: Pick<McpApproval, "status">): boolean {
  return approval.status === "pending";
}

/** Pending first (soonest to run out first), then the decided ones, newest first. */
export function sortApprovals(list: readonly McpApproval[]): McpApproval[] {
  return [...list].sort((a, b) => {
    const pendingA = a.status === "pending";
    const pendingB = b.status === "pending";
    if (pendingA !== pendingB) return pendingA ? -1 : 1;
    if (pendingA) return a.expiresAt.localeCompare(b.expiresAt);
    return (b.decidedAt ?? b.createdAt).localeCompare(a.decidedAt ?? a.createdAt);
  });
}

/**
 * A pending approval whose time ran out shows as expired before the server says so (it does with
 * the next StateChange); nothing can be decided then anyway.
 */
export function effectiveStatus(approval: Pick<McpApproval, "status" | "expiresAt">, now: number): McpApprovalStatus {
  if (approval.status !== "pending") return approval.status;
  const expires = Date.parse(approval.expiresAt);
  return Number.isFinite(expires) && expires <= now ? "expired" : "pending";
}

/** The tone of a status badge. */
export function statusTone(status: McpApprovalStatus): "pending" | "good" | "neutral" | "bad" {
  switch (status) {
    case "pending":
      return "pending";
    case "approved":
      return "good";
    case "declined":
    case "expired":
      return "neutral";
    default:
      return "bad";
  }
}

/** Outcomes the server names that have their own words here; others are shown as they come. */
export const KNOWN_OUTCOMES = [
  "approval_changed",
  "scope_removed",
  "quota",
  "not_found",
  "disabled",
  "send_failed",
] as const;

export function outcomeKey(outcome: string | null): string | null {
  if (!outcome) return null;
  return (KNOWN_OUTCOMES as readonly string[]).includes(outcome) ? `approvals.outcome.${outcome}` : null;
}

/** Minutes of an ISO 8601 duration like `PT1H30M` or `P1D`; null for anything else. */
export function durationMinutes(duration: string | null): number | null {
  if (!duration) return null;
  const match = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(duration);
  if (!match || duration === "P" || duration.endsWith("T")) return null;
  const [, weeks, days, hours, minutes, seconds] = match.map((part) => Number(part ?? 0));
  return weeks! * 7 * 1440 + days! * 1440 + hours! * 60 + minutes! + Math.floor(seconds! / 60);
}

/** When an event of an approval ends: its start plus its duration; null without either. */
export function eventEnd(start: string | null, duration: string | null): Date | null {
  const minutes = durationMinutes(duration);
  if (!start || minutes === null) return null;
  const begin = Date.parse(start);
  return Number.isFinite(begin) ? new Date(begin + minutes * 60_000) : null;
}

/** How many characters of one value of a change are shown; a whole description can be long. */
export const CHANGE_VALUE_MAX = 300;

/**
 * One value of an event change as plain text: a string as it is, anything else as compact JSON
 * (`null`, `30`, `{"a":1}`; an empty string as `""`), cut to `max` characters with an ellipsis. `shortened` says it was cut.
 */
export function changeValue(value: unknown, max = CHANGE_VALUE_MAX): { text: string; shortened: boolean } {
  let full: string;
  // An empty string would vanish from the line; it shows as "".
  if (typeof value === "string") full = value || '""';
  else {
    try {
      full = JSON.stringify(value) ?? String(value);
    } catch {
      full = String(value);
    }
  }
  // Count characters, not UTF-16 units, so an emoji is never cut in half.
  const chars = Array.from(full.slice(0, max * 2 + 2));
  if (chars.length <= max) return { text: full, shortened: false };
  return { text: `${chars.slice(0, max).join("")}…`, shortened: true };
}
