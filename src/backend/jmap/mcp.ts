/**
 * Approvals of AI assistants over UwUMail's JMAP extension (`urn:uwumail:jmap:mcp`): an assistant
 * connected over MCP asks to send a mail, delete mail, set the vacation reply and so on, and waits
 * for the person's yes. The server's docs/jmap-mcp.md is the contract.
 *
 * Everything an approval carries comes from the server, and much of it was written by others (a
 * subject, a mail's text): it is read here as plain strings and never as markup.
 */

import type { JmapAccount } from "./client";
import type {
  McpApproval,
  McpApprovalDetails,
  McpApprovalStatus,
  McpEventChange,
  McpOptions,
  McpRecipient,
} from "../types";

export const MCP = "urn:uwumail:jmap:mcp";

/** The keyword of drafts an assistant wrote. */
export const AI_DRAFT_KEYWORD = "$aidraft";

/** How long an approval waits when the server doesn't say: a day. */
const DEFAULT_TTL = 86_400;

type Raw = Record<string, unknown>;

const asObject = (value: unknown): Raw | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
const asString = (value: unknown): string | null => (typeof value === "string" ? value : null);
const text = (value: unknown): string => asString(value) ?? "";
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * What the session says about assistants for the own account: null when the server doesn't have
 * them (an older one) or doesn't name the capability for the account.
 */
export function mcpOptionsFrom(session: {
  capabilities: Record<string, unknown>;
  accounts: Record<string, Pick<JmapAccount, "accountCapabilities">>;
  accountId: string;
}): McpOptions | null {
  if (!(MCP in session.capabilities)) return null;
  const raw = asObject(session.accounts[session.accountId]?.accountCapabilities[MCP]);
  if (!raw) return null;
  const ttl = asNumber(raw.approvalTtlSecs);
  return { enabled: raw.enabled === true, approvalTtlSecs: ttl !== null && ttl > 0 ? ttl : DEFAULT_TTL };
}

const STATUSES: readonly McpApprovalStatus[] = ["pending", "approved", "declined", "expired", "changed", "failed"];

export function asStatus(value: unknown): McpApprovalStatus {
  // Anything this webmail doesn't know can't be decided here any more.
  return STATUSES.includes(value as McpApprovalStatus) ? (value as McpApprovalStatus) : "failed";
}

function recipient(value: unknown): McpRecipient | null {
  const raw = asObject(value);
  const email = asString(raw?.email);
  if (!raw || !email) return null;
  return { name: asString(raw.name)?.trim() || null, email, known: raw.known === true };
}

function recipients(value: unknown): McpRecipient[] {
  return asList(value).flatMap((entry) => {
    const found = recipient(entry);
    return found ? [found] : [];
  });
}

/** `from` of a mail to be deleted: a name, an address, or a list of them. */
function sender(value: unknown): string {
  if (typeof value === "string") return value;
  const first = Array.isArray(value) ? value[0] : value;
  const raw = asObject(first);
  if (!raw) return "";
  return asString(raw.name)?.trim() || text(raw.email);
}

/**
 * The changes of a changed event: null when there are none (`changes` missing or null), else every
 * entry `{ property, old, new }`. Anything else (not a list, an empty list, one entry without a
 * property or without `old` or `new`) is `unreadable`: a change that can't be shown can't be approved.
 */
export function eventChanges(value: unknown): McpEventChange[] | "unreadable" | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || value.length === 0) return "unreadable";
  const changes: McpEventChange[] = [];
  for (const entry of value) {
    const raw = asObject(entry);
    const property = asString(raw?.property);
    if (!raw || !property || !("old" in raw) || !("new" in raw)) return "unreadable";
    changes.push({ property, old: raw.old, new: raw.new });
  }
  return changes;
}

const SEND_AS = ["self", "shared", "alias", "masked"] as const;
const PARTICIPATION = ["accepted", "declined", "tentative"] as const;

/** An approval's details by its kind; anything unreadable becomes `unknown`, never a guess. */
export function toDetails(kind: string, value: unknown): McpApprovalDetails {
  const raw = asObject(value) ?? {};
  switch (kind) {
    case "send": {
      const from = asObject(raw.from);
      const sendAs = SEND_AS.find((entry) => entry === raw.sendAs) ?? "self";
      return {
        kind: "send",
        emailId: asString(raw.emailId),
        from: { name: asString(from?.name)?.trim() || null, email: text(from?.email) },
        sendAs,
        to: recipients(raw.to),
        cc: recipients(raw.cc),
        bcc: recipients(raw.bcc),
        subject: text(raw.subject),
        text: text(raw.text),
        attachments: asList(raw.attachments).flatMap((entry) => {
          const part = asObject(entry);
          if (!part) return [];
          return [{ name: text(part.name), type: text(part.type), size: Math.max(0, asNumber(part.size) ?? 0) }];
        }),
      };
    }
    case "delete":
    case "emptyTrash":
      return {
        kind,
        emails: asList(raw.emails).flatMap((entry) => {
          const mail = asObject(entry);
          if (!mail) return [];
          return [
            {
              id: text(mail.id),
              from: sender(mail.from),
              subject: text(mail.subject),
              receivedAt: asString(mail.receivedAt),
            },
          ];
        }),
        count: asNumber(raw.count),
      };
    case "vacation":
      return {
        kind: "vacation",
        isEnabled: raw.isEnabled === true,
        fromDate: asString(raw.fromDate),
        toDate: asString(raw.toDate),
        subject: text(raw.subject),
        textBody: text(raw.textBody),
      };
    case "vacationOff":
      return { kind: "vacationOff" };
    case "invite":
    case "respond":
    case "cancel":
      return {
        kind,
        title: text(raw.title),
        start: asString(raw.start),
        duration: asString(raw.duration),
        attendees: recipients(raw.attendees),
        participation: PARTICIPATION.find((entry) => entry === raw.participation) ?? null,
        note: asString(raw.note),
        changes: eventChanges(raw.changes),
      };
    case "prmDelete":
      return {
        kind: "prmDelete",
        entries: asList(raw.entries).flatMap((entry) => {
          const item = asObject(entry);
          if (!item) return [];
          return [
            {
              id: text(item.id),
              kind: text(item.kind),
              contactName: text(item.contactName),
              title: text(item.title),
              text: text(item.text),
            },
          ];
        }),
      };
    default:
      return { kind: "unknown" };
  }
}

/** One `McpApproval` as the server sends it; null for something without an id. */
export function toApproval(value: unknown): McpApproval | null {
  const raw = asObject(value);
  const id = asString(raw?.id);
  if (!raw || !id) return null;
  const kind = text(raw.kind);
  return {
    id,
    connectionId: text(raw.connectionId),
    connectionName: asString(raw.connectionName)?.trim() || "",
    kind,
    status: asStatus(raw.status),
    summary: text(raw.summary),
    details: toDetails(kind, raw.details),
    createdAt: text(raw.createdAt),
    expiresAt: text(raw.expiresAt),
    decidedAt: asString(raw.decidedAt),
    outcome: asString(raw.outcome),
  };
}

export function toApprovals(list: unknown): McpApproval[] {
  return asList(list).flatMap((entry) => {
    const approval = toApproval(entry);
    return approval ? [approval] : [];
  });
}

/** Which connection wrote a draft: `uwuAiDraft` when the mail carries `$aiDraft`, else nothing. */
export function aiDraftOf(email: {
  keywords?: Record<string, boolean>;
  uwuAiDraft?: unknown;
}): { connectionName: string } | undefined {
  const marked = Object.entries(email.keywords ?? {}).some(
    ([keyword, set]) => set === true && keyword.toLowerCase() === AI_DRAFT_KEYWORD,
  );
  if (!marked) return undefined;
  const name = asString(asObject(email.uwuAiDraft)?.connectionName)?.trim();
  return { connectionName: name || "" };
}
