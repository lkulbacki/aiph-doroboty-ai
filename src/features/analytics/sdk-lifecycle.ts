import type { PostHog } from "posthog-js";
import { persistenceName } from "./privacy";

// Also run without loading the SDK: removed preferences or GPC/DNT must clear
// identifiers left by an earlier consented visit. Only this app's namespace.
export function clearPersistedAnalytics() {
  const prefix = `ph_${persistenceName}`;
  for (const kind of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[kind];
      for (const key of Object.keys(storage)) {
        if (key === prefix || key.startsWith(`${prefix}_`)) storage.removeItem(key);
      }
    } catch {
      // Storage may be unavailable; collection remains consent-gated.
    }
  }
  try {
    document.cookie = `${prefix}=; Max-Age=0; Path=/; SameSite=Lax`;
  } catch {
    // Cookie access can be blocked independently of localStorage.
  }
}

// posthog-js 1.455.4 has no public discard-all-queues API. Opt-out alone keeps
// queued events, and shutdown flushes them. Keep this adaptation here and verify
// it against real transport/recorder tests whenever upgrading the pinned SDK.
export function discardClient(client: PostHog, clearPersistence = false) {
  client._send_request = () => {};
  client._send_retriable_request = () => {};
  if (client._retryQueue) {
    client._retryQueue.retriableRequest = () => {};
    // An already-dispatched failed request can complete after shutdown.
    const retry = client._retryQueue as unknown as { _enqueue: () => void };
    retry._enqueue = () => {};
  }
  client.sessionRecording?.dispose({ discardBufferedEvents: true });
  void client.shutdown();
  client.__loaded = false;
  client.sessionManager?.destroy();
  client.pageViewManager?.destroy();
  client.__request_queue = [];
  if (clearPersistence) {
    client.persistence?.set_disabled(true);
    client.sessionPersistence?.set_disabled(true);
    clearPersistedAnalytics();
  } else {
    // Preserve identity/session continuity, never the discarded activity queues.
    client.persistence?.flush();
    client.sessionPersistence?.flush();
  }
}

// Retry dispatch bypasses before_send. Check the currently persisted choice at
// every transport boundary, including a storage change not yet notified to React.
export function guardClient(client: PostHog, allowed: () => boolean) {
  const send = client._send_request.bind(client);
  client._send_request = (...args) => {
    if (allowed()) send(...args);
  };
  const sendRetriable = client._send_retriable_request.bind(client);
  client._send_retriable_request = (...args) => {
    if (allowed()) sendRetriable(...args);
  };
  const retry = client._retryQueue;
  if (retry) {
    const sendRetry = retry.retriableRequest.bind(retry);
    retry.retriableRequest = (...args) => {
      if (allowed()) sendRetry(...args);
    };
  }
}
