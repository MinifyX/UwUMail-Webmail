/**
 * The service worker's event handlers, given its global scope, so they can be tested with a fake
 * one (sw.ts hands in the real one). Only Web Push lives here: it caches nothing and never answers
 * a request in the page's stead.
 *
 * The DOM's type library has no service worker types and can't be mixed with the WebWorker one,
 * so the few parts used here are described below.
 */

import {
  MESSAGE_OPEN,
  MESSAGE_OPEN_APPROVAL,
  MESSAGE_OPEN_REVIEW,
  MESSAGE_OPEN_TASK,
  MESSAGE_OPEN_YEAR_REVIEW,
  approvalTarget,
  approvalUrl,
  reminderTarget,
  reminderUrl,
  reviewTarget,
  reviewUrl,
  yearReviewTarget,
  yearReviewUrl,
  messageTarget,
  openUrl,
  type KeyValue,
} from "@/push/shared";
import { handlePush, resubscribe, type SubscriptionJson, type WorkerEnv } from "@/push/worker";

export interface ExtendableEvent {
  waitUntil(promise: Promise<unknown>): void;
}

export interface PushEvent extends ExtendableEvent {
  data: { json(): unknown } | null;
}

export interface NotificationEvent extends ExtendableEvent {
  notification: { data: unknown; close(): void };
}

interface WorkerSubscription {
  options: { applicationServerKey: ArrayBuffer | null };
  toJSON(): SubscriptionJson;
  unsubscribe(): Promise<boolean>;
}

export interface PushSubscriptionChangeEvent extends ExtendableEvent {
  oldSubscription: WorkerSubscription | null;
  newSubscription: WorkerSubscription | null;
}

export interface WindowClient {
  url: string;
  focused: boolean;
  visibilityState: DocumentVisibilityState;
  focus(): Promise<WindowClient>;
  postMessage(message: unknown): void;
}

export interface ServiceWorkerScope {
  registration: {
    scope: string;
    showNotification(title: string, options?: NotificationOptions): Promise<void>;
    getNotifications(filter?: { tag?: string }): Promise<{ close(): void }[]>;
    pushManager: {
      getSubscription(): Promise<WorkerSubscription | null>;
      subscribe(options: { userVisibleOnly: boolean; applicationServerKey: ArrayBuffer }): Promise<WorkerSubscription>;
    };
  };
  clients: {
    matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<WindowClient[]>;
    openWindow(url: string): Promise<WindowClient | null>;
    claim(): Promise<void>;
  };
  fetch: typeof fetch;
  skipWaiting(): Promise<void>;
  addEventListener(type: "install" | "activate", listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: "push", listener: (event: PushEvent) => void): void;
  addEventListener(type: "pushsubscriptionchange", listener: (event: PushSubscriptionChangeEvent) => void): void;
  addEventListener(type: "notificationclick", listener: (event: NotificationEvent) => void): void;
}

/** `/mail/`, where the webmail lives: the service worker's scope. */
function basePath(scope: ServiceWorkerScope): string {
  return new URL(scope.registration.scope).pathname;
}

/** The webmail's windows, the one in front first. */
async function webmailWindows(scope: ServiceWorkerScope): Promise<WindowClient[]> {
  const base = basePath(scope);
  const windows = await scope.clients.matchAll({ type: "window", includeUncontrolled: true });
  return windows
    .filter((client) => {
      const path = new URL(client.url).pathname;
      return path.startsWith(base) || `${path}/` === base;
    })
    .sort((a, b) => Number(b.focused) - Number(a.focused));
}

/** What the push handling needs, from the service worker's scope. */
export function workerEnv(scope: ServiceWorkerScope, kv: KeyValue): WorkerEnv {
  return {
    kv,
    fetch: (input, init) => scope.fetch(input, init),
    showNotification: (spec) =>
      scope.registration.showNotification(spec.title, {
        icon: `${basePath(scope)}uwumail-app-icon.svg`,
        ...spec.options,
      }),
    closeNotifications: async (tag) => {
      for (const notification of await scope.registration.getNotifications({ tag })) notification.close();
    },
    webmailInFront: async () =>
      (await webmailWindows(scope)).some((client) => client.focused && client.visibilityState === "visible"),
    postToClients: async (message) => {
      for (const client of await webmailWindows(scope)) client.postMessage(message);
    },
    unsubscribe: async () => {
      await (await scope.registration.pushManager.getSubscription())?.unsubscribe();
    },
    now: () => new Date(),
  };
}

/** The browser's new subscription after a `pushsubscriptionchange`, made here when it brought none. */
async function replacement(
  scope: ServiceWorkerScope,
  event: PushSubscriptionChangeEvent,
): Promise<SubscriptionJson | null> {
  if (event.newSubscription) return event.newSubscription.toJSON();
  const key = event.oldSubscription?.options.applicationServerKey;
  if (!key) return null;
  try {
    const fresh = await scope.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    return fresh.toJSON();
  } catch {
    return null;
  }
}

/**
 * Opens what a notification was for, a message, an approval of an AI assistant or a Space task: in a webmail
 * window that is open, or in a new one.
 */
async function openFromNotification(scope: ServiceWorkerScope, data: unknown): Promise<void> {
  const approvalId = approvalTarget(data);
  const taskId = reminderTarget(data);
  const reviewDate = reviewTarget(data);
  const reviewYear = yearReviewTarget(data);
  const target = approvalId || taskId || reviewDate || reviewYear ? null : messageTarget(data);
  const [open] = await webmailWindows(scope);
  if (reviewYear) {
    if (open) {
      await open.focus();
      open.postMessage({ type: MESSAGE_OPEN_YEAR_REVIEW, reviewYear });
    } else {
      await scope.clients.openWindow(yearReviewUrl(basePath(scope), reviewYear));
    }
    return;
  }
  if (reviewDate) {
    if (open) {
      await open.focus();
      open.postMessage({ type: MESSAGE_OPEN_REVIEW, reviewDate });
    } else {
      await scope.clients.openWindow(reviewUrl(basePath(scope), reviewDate));
    }
    return;
  }
  if (taskId) {
    if (open) {
      await open.focus();
      open.postMessage({ type: MESSAGE_OPEN_TASK, spaceTaskId: taskId });
    } else {
      await scope.clients.openWindow(reminderUrl(basePath(scope), taskId));
    }
    return;
  }
  if (approvalId) {
    if (open) {
      await open.focus();
      open.postMessage({ type: MESSAGE_OPEN_APPROVAL, approvalId });
    } else {
      await scope.clients.openWindow(approvalUrl(basePath(scope), approvalId));
    }
    return;
  }
  if (open) {
    await open.focus();
    if (target) open.postMessage({ type: MESSAGE_OPEN, ...target });
    return;
  }
  const base = basePath(scope);
  await scope.clients.openWindow(target ? openUrl(base, target) : base);
}

export function attach(scope: ServiceWorkerScope, env: WorkerEnv): void {
  // A new version takes over at once: there is no cache that could be out of step with the page.
  scope.addEventListener("install", (event) => event.waitUntil(scope.skipWaiting()));
  scope.addEventListener("activate", (event) => event.waitUntil(scope.clients.claim()));

  scope.addEventListener("push", (event) => {
    let data: unknown = null;
    try {
      data = event.data?.json() ?? null;
    } catch {
      // Not JSON: nothing the server sent.
    }
    event.waitUntil(handlePush(env, data));
  });

  scope.addEventListener("pushsubscriptionchange", (event) => {
    event.waitUntil(replacement(scope, event).then((fresh) => resubscribe(env, fresh)));
  });

  scope.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil(openFromNotification(scope, event.notification.data));
  });
}
