/**
 * PRM 2 (`urn:uwumail:jmap:prmchannels`): channels, handles, chat messages, signals, suggestions,
 * capture, check-in and photo libraries. Contract: docs/plans/prm-channels.md (server).
 */

import { BackendError } from "../backend";
import type {
  ContactEntryInput,
  PrmChannel,
  PrmChannelInput,
  PrmHandle,
  PrmMessage,
  PrmMessageFilter,
  PrmPhotoKind,
  PrmPhotoSource,
  PrmPhotoSourceInput,
  PrmProposal,
  PrmSignal,
  PrmSuggestion,
  PrmSuggestionAccept,
  PrmSuggestionDecision,
  PrmSuggestionKind,
} from "../types";
import { call, CONTACTS, CORE, JmapMethodError, jmapSession, one, PRM, responseOf, supports } from "./client";
import { ENTRY_KINDS } from "./prm";

export const PRM_CHANNELS = "urn:uwumail:jmap:prmchannels";

type Json = Record<string, unknown>;
interface SetResult {
  created?: Record<string, Json>;
  updated?: Record<string, Json | null>;
  notCreated?: Record<string, { type: string; description?: string }>;
  notUpdated?: Record<string, { type: string; description?: string }>;
  notDestroyed?: Record<string, { type: string; description?: string }>;
}

const USING = [CORE, CONTACTS, PRM, PRM_CHANNELS];
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const textOrNull = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];

export const channelsSupported = () => supports(PRM_CHANNELS);

const BRIDGE_STATES = ["ok", "needsLogin", "error"] as const;

export function toChannel(raw: Json): PrmChannel {
  const bridge = isObject(raw.bridge) ? raw.bridge : {};
  return {
    id: text(raw.id),
    kind: text(raw.kind) || "custom",
    name: text(raw.name),
    icon: text(raw.icon),
    color: textOrNull(raw.color),
    linkTemplate: textOrNull(raw.linkTemplate),
    bridge: {
      hasToken: bridge.hasToken === true,
      name: textOrNull(bridge.name),
      seenAt: textOrNull(bridge.seenAt),
      state: BRIDGE_STATES.includes(bridge.state as never) ? (bridge.state as PrmChannel["bridge"]["state"]) : null,
      detail: textOrNull(bridge.detail),
    },
    storeText: raw.storeText !== false,
    createdAt: text(raw.createdAt),
  };
}

export function toHandle(raw: Json): PrmHandle {
  return {
    id: text(raw.id),
    channelId: text(raw.channelId),
    value: text(raw.value),
    displayName: textOrNull(raw.displayName),
    phone: textOrNull(raw.phone),
    contactId: textOrNull(raw.contactId),
    firstSeen: text(raw.firstSeen),
    lastSeen: text(raw.lastSeen),
    ignored: raw.ignored === true,
    suggestedContactIds: ids(raw.suggestedContactIds),
  };
}

export function toMessage(raw: Json): PrmMessage {
  return {
    id: text(raw.id),
    channelId: text(raw.channelId),
    conversationId: text(raw.conversationId),
    handleId: text(raw.handleId),
    contactId: textOrNull(raw.contactId),
    kind: raw.kind === "call" ? "call" : "message",
    direction: raw.direction === "out" ? "out" : "in",
    sentAt: text(raw.sentAt),
    text: typeof raw.text === "string" ? raw.text : null,
    attachments: Array.isArray(raw.attachments)
      ? raw.attachments.filter(isObject).map((a) => ({
          kind: text(a.kind),
          name: text(a.name),
          size: typeof a.size === "number" ? a.size : 0,
        }))
      : [],
    durationSeconds: typeof raw.durationSeconds === "number" ? raw.durationSeconds : null,
    editedAt: textOrNull(raw.editedAt),
    deleted: raw.deleted === true,
  };
}

export function toSignal(raw: Json): PrmSignal {
  return {
    contactId: text(raw.contactId),
    day: text(raw.day),
    channelId: text(raw.channelId),
    direction: raw.direction === "out" ? "out" : "in",
    count: typeof raw.count === "number" ? raw.count : 1,
  };
}

const SUGGESTION_KINDS: readonly PrmSuggestionKind[] = [
  "payment",
  "rhythm",
  "fact",
  "lifeEvent",
  "task",
  "gift",
  "askAbout",
  "cheatSheet",
  "howWas",
  "digest",
];

/** Null for a kind this webmail doesn't know yet (a newer server). */
export function toSuggestion(raw: Json): PrmSuggestion | null {
  if (!SUGGESTION_KINDS.includes(raw.kind as PrmSuggestionKind) || typeof raw.id !== "string") return null;
  return {
    id: raw.id,
    kind: raw.kind as PrmSuggestionKind,
    contactId: textOrNull(raw.contactId),
    payload: isObject(raw.payload) ? raw.payload : {},
    source: raw.source === "ai" ? "ai" : "rule",
    createdAt: text(raw.createdAt),
  };
}

/** A ready `ContactEntry` create from a proposal; null for kinds we don't know. */
export function toEntryInput(raw: unknown): ContactEntryInput | null {
  if (!isObject(raw) || !ENTRY_KINDS.includes(raw.kind as never)) return null;
  return { ...raw, contactIds: ids(raw.contactIds) } as unknown as ContactEntryInput;
}

/**
 * The proposals of `Prm/capture`. shortcut: card property changes the server may also propose are
 * left out; show them once the server sends any.
 */
export function toProposals(raw: unknown): PrmProposal[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObject).flatMap((item) => {
    const entry = toEntryInput(item.entry);
    return entry ? [{ entry, reason: text(item.reason) }] : [];
  });
}

const PHOTO_KINDS: readonly PrmPhotoKind[] = ["immich", "photoprism", "synology"];

export function toPhotoSource(raw: Json): PrmPhotoSource | null {
  if (!PHOTO_KINDS.includes(raw.kind as PrmPhotoKind)) return null;
  return {
    id: text(raw.id),
    kind: raw.kind as PrmPhotoKind,
    name: text(raw.name),
    baseUrl: text(raw.baseUrl),
    username: textOrNull(raw.username),
    status: textOrNull(raw.status),
    detail: textOrNull(raw.detail),
    syncedAt: textOrNull(raw.syncedAt),
  };
}

function refused(problem: { type: string; description?: string } | undefined): void {
  if (!problem) return;
  const code = problem.type === "invalidProperties" || problem.type === "overQuota" ? "invalid_input" : "internal";
  throw new BackendError(code, problem.description ?? problem.type);
}

function firstProblem(result: SetResult) {
  return (
    Object.values(result.notCreated ?? {})[0] ??
    Object.values(result.notUpdated ?? {})[0] ??
    Object.values(result.notDestroyed ?? {})[0]
  );
}

const set = async (type: string, args: Json): Promise<SetResult> => {
  const result = await one<SetResult>(`${type}/set`, args, USING);
  refused(firstProblem(result));
  return result;
};

/** A query, then a get of what it found, in one request. */
async function queryGet(type: string, filter: Json, extra: Json = {}): Promise<Json[]> {
  const body = await call(
    [
      [`${type}/query`, { accountId: accountId(), filter, limit: 1000, ...extra }, "q"],
      [`${type}/get`, { accountId: accountId(), "#ids": { resultOf: "q", name: `${type}/query`, path: "/ids" } }, "g"],
    ],
    USING,
  );
  return responseOf<{ list: Json[] }>(body, "g").list;
}

const accountId = () => jmapSession().accountId;

export async function channels(): Promise<PrmChannel[]> {
  const { list } = await one<{ list: Json[] }>("PrmChannel/get", { ids: null }, USING);
  return list.map(toChannel);
}

export async function createChannel(input: PrmChannelInput): Promise<{ channel: PrmChannel; token: string | null }> {
  const result = await set("PrmChannel", { create: { c: input } });
  const created = result.created?.c ?? {};
  return { channel: toChannel({ ...input, ...created }), token: textOrNull(created.bridgeToken) };
}

export async function updateChannel(id: string, patch: Partial<PrmChannelInput>): Promise<void> {
  await set("PrmChannel", { update: { [id]: patch } });
}

export async function rotateToken(id: string): Promise<string> {
  const result = await set("PrmChannel", { update: { [id]: { rotateToken: true } } });
  const token = textOrNull(result.updated?.[id]?.bridgeToken);
  if (!token) throw new BackendError("internal", "The server made no new token.");
  return token;
}

export async function deleteChannel(id: string): Promise<void> {
  await set("PrmChannel", { destroy: [id] });
}

export async function handles(filter: { unassigned?: boolean; contactId?: string; channelId?: string }) {
  return (await queryGet("PrmHandle", filter)).map(toHandle);
}

export async function updateHandle(id: string, patch: { contactId?: string | null; ignored?: boolean }) {
  await set("PrmHandle", { update: { [id]: patch } });
}

/** Messages, oldest first; `limit` the newest ones that match. */
export async function messages(filter: PrmMessageFilter, limit = 200): Promise<PrmMessage[]> {
  const clean = Object.fromEntries(Object.entries(filter).filter(([, value]) => value !== undefined && value !== ""));
  const list = await queryGet("PrmMessage", clean, {
    sort: [{ property: "sentAt", isAscending: false }],
    limit,
  });
  return list.map(toMessage).sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

export async function signals(contactId: string, after?: string): Promise<PrmSignal[]> {
  const { list } = await one<{ list: Json[] }>(
    "PrmSignal/query",
    { filter: { contactId, ...(after ? { after } : {}) } },
    USING,
  );
  return list.map(toSignal);
}

export async function checkIn(contactIds: string[], channelId?: string): Promise<void> {
  await one("Prm/checkIn", { contactIds, ...(channelId ? { channelId } : {}) }, USING);
}

/** Open suggestions; empty while the server has none of them yet (an older PRM 2). */
export async function suggestions(): Promise<PrmSuggestion[]> {
  try {
    const list = await queryGet("PrmSuggestion", { state: "open" });
    return list.map(toSuggestion).filter((s): s is PrmSuggestion => s !== null);
  } catch (error) {
    if (error instanceof JmapMethodError && error.type === "unknownMethod") return [];
    throw error;
  }
}

/** The server applies what accepting means (`accept`), so a client never does it twice. */
export async function decideSuggestion(
  id: string,
  state: PrmSuggestionDecision,
  accept?: PrmSuggestionAccept,
): Promise<void> {
  await set("PrmSuggestion", { update: { [id]: { state, ...(accept && state === "accepted" ? { accept } : {}) } } });
}

export async function capture(input: string, contactIds: string[]): Promise<PrmProposal[]> {
  const answer = await one<{ proposals?: unknown }>("Prm/capture", { text: input, contactIds }, USING);
  return toProposals(answer.proposals);
}

/** The newest open cheat sheet of a card (a `cheatSheet` suggestion before a meeting), if any. */
export async function cheatSheet(contactId: string): Promise<string | null> {
  try {
    const list = await queryGet("PrmSuggestion", { contactId, kind: "cheatSheet", state: "open" });
    const payload = list[0]?.payload;
    return isObject(payload) ? textOrNull(payload.text) : null;
  } catch (error) {
    if (error instanceof JmapMethodError && error.type === "unknownMethod") return null;
    throw error;
  }
}

export async function photoSources(): Promise<PrmPhotoSource[]> {
  const { list } = await one<{ list: Json[] }>("PrmPhotoSource/get", { ids: null }, USING);
  return list.map(toPhotoSource).filter((s): s is PrmPhotoSource => s !== null);
}

export async function savePhotoSource(input: PrmPhotoSourceInput): Promise<void> {
  await set("PrmPhotoSource", { create: { s: input } });
}

export async function deletePhotoSource(id: string): Promise<void> {
  await set("PrmPhotoSource", { destroy: [id] });
}

/** Whether the server reaches the library with what it has; the reason when not. */
export async function testPhotoSource(id: string): Promise<{ ok: boolean; detail: string | null }> {
  const answer = await one<Json>("PrmPhotoSource/test", { sourceId: id }, USING);
  return { ok: answer.ok === true, detail: textOrNull(answer.error) };
}
