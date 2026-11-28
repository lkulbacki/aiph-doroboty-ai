import type { PostHog } from "posthog-js";

// posthog-js 1.455.4 has no public discard-all-queues API. Opt-out alone keeps
// queued events, and shutdown flushes them. Keep this adaptation here and verify
// it against real transport/recorder tests whenever upgrading the pinned SDK.
export function discardClient(client: PostHog) {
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
