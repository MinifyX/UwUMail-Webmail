/**
 * The webmail's line to the server it is served from.
 *
 * There is no login here: the portal's session cookie is the login, and this
 * module only reads who that is. Everything that changes something carries the
 * session's CSRF token, exactly like the portal's own requests.
 */

import { useBrand, type Brand } from "@/state/brand";
import { BackendError } from "./backend";

export type Role = "admin" | "member";

export interface ServerAccount {
  id: number;
  login: string;
  name: string;
  role: Role;
}

/** Settings the server keeps for this account; the portal writes the same ones. */
export interface Preferences {
  language?: string;
  tone?: string;
  theme?: string;
  motion?: string;
  mailConversations?: string;
  mailDensity?: string;
  mailRemoteImages?: string;
  mailAppearance?: string;
  mailUndoSend?: string;
  mailSwipeRight?: string;
  mailSwipeLeft?: string;
  mailSenderPictures?: string;
}

export interface ServerSession {
  account: ServerAccount;
  csrfToken: string;
  preferences: Preferences;
  /** `brand` is missing on servers from before branding; they are UwUMail as it comes. */
  server: { hostname: string; version: string; brand?: Brand };
}

let session: ServerSession | null = null;

export function currentSession(): ServerSession {
  if (!session) throw new BackendError("signed_out", "Not signed in.");
  return session;
}

/** Where the portal lives, for links and for sending someone to the login page. */
export const PORTAL_URL = "/";

function problem(status: number, body: unknown): BackendError {
  const detail =
    typeof body === "object" && body !== null && "detail" in body && typeof body.detail === "string"
      ? body.detail
      : `The server answered ${status}.`;
  if (status === 401) return new BackendError("signed_out", detail);
  if (status === 403) return new BackendError("webmail_disabled", detail);
  if (status === 404) return new BackendError("not_found", detail);
  if (status === 400 || status === 422) return new BackendError("invalid_input", detail);
  return new BackendError("internal", detail);
}

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, { ...init, credentials: "same-origin" });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new BackendError("connection_failed", "The server can't be reached.");
  }
}

/**
 * A request that changes something, with the session's CSRF token. After signing in again in another
 * tab the token here is an old one and the server refuses it (403): it is read anew and the request
 * repeated once, unless somebody else is signed in by now.
 */
export async function fetchSigned(path: string, init: RequestInit): Promise<Response> {
  const used = currentSession();
  const signed = (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("x-csrf-token", token);
    return send(path, { ...init, headers });
  };
  const response = await signed(used.csrfToken);
  if (response.status !== 403) return response;
  let now: ServerSession | null;
  try {
    now = await readSession();
  } catch {
    return response;
  }
  if (now?.account.id !== used.account.id) throw new BackendError("signed_out", "Somebody else is signed in.");
  if (now.csrfToken === used.csrfToken) return response;
  session = now;
  return signed(now.csrfToken);
}

/** A call to the server's own JSON API (not JMAP). */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = init.method ?? "GET";
  const headers = new Headers(init.headers);
  const changes = method !== "GET" && method !== "HEAD";
  if (changes && init.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const response = await (changes ? fetchSigned : send)(path, { ...init, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw problem(response.status, body);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function readSession(): Promise<ServerSession | null> {
  const response = await send("/api/session", { headers: { accept: "application/json" } });
  if (!response.ok) throw problem(response.status, await response.json().catch(() => null));
  return (await response.json()) as ServerSession | null;
}

/** Reads who is signed in. Null means: send them to the portal's login page. */
export async function loadSession(): Promise<ServerSession | null> {
  const body = await readSession();
  session = body;
  // The server's name, logo, colour and whether Nyu comes along.
  if (body) useBrand.getState().apply(body.server?.brand);
  return body;
}

export async function savePreferences(patch: Preferences): Promise<void> {
  const updated = await api<Preferences>("/api/account/preferences", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  if (session) session.preferences = updated;
}

/** Whether the webmail is switched on for this server and this account. */
export interface WebmailAccess {
  allowed: boolean;
  /** Why not, when it isn't: the whole server, or just this account. */
  reason?: "server" | "account";
}

export async function webmailAccess(): Promise<WebmailAccess> {
  return api<WebmailAccess>("/api/account/webmail");
}
