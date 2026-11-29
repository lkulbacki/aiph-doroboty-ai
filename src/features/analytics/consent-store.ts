import { useSyncExternalStore } from "react";
import {
  CONSENT_KEY,
  browserBlocksCollection,
  denied,
  effectivePreferences,
  parseConsent,
  type ConsentSnapshot,
  type Preferences,
} from "./consent";

const listeners = new Set<() => void>();
let snapshot: ConsentSnapshot;
let failedSave = false;
const channel = (() => {
  try {
    return typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel("doroboty-privacy");
  } catch {
    return null;
  }
})();
function read(): ConsentSnapshot {
  const blocked = browserBlocksCollection(navigator);
  if (failedSave)
    return { preferences: denied, decided: snapshot.decided, blocked, storageError: true };
  try {
    const preferences = parseConsent(localStorage.getItem(CONSENT_KEY));
    return {
      preferences: preferences ?? denied,
      decided: !!preferences,
      blocked,
      storageError: false,
    };
  } catch {
    return { preferences: denied, decided: false, blocked, storageError: true };
  }
}
snapshot = read();
function publish(next: ConsentSnapshot) {
  if (JSON.stringify(next) === JSON.stringify(snapshot)) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}
export function refreshConsent() {
  publish(read());
}
window.addEventListener("storage", (event) => {
  if (event.key === CONSENT_KEY || event.key === null) {
    if (event.key === CONSENT_KEY && parseConsent(event.newValue)) failedSave = false;
    refreshConsent();
  }
});
channel?.addEventListener("message", (event) => {
  if (event.data === "deny-after-save-error") {
    failedSave = true;
    publish({ ...snapshot, preferences: denied, storageError: true });
  }
});
window.addEventListener("pageshow", refreshConsent);
window.addEventListener("focus", refreshConsent);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshConsent();
});
export function subscribeConsent(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function getConsent() {
  return snapshot;
}
// Recheck storage at capture/transport time as well as reacting to storage events.
export function collectionAllowed() {
  if (snapshot.storageError) return denied;
  const current = read();
  return effectivePreferences(current);
}
export function saveConsent(preferences: Preferences) {
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ version: 1, ...preferences }));
    failedSave = false;
    publish({
      preferences,
      decided: true,
      blocked: browserBlocksCollection(navigator),
      storageError: false,
    });
    return true;
  } catch {
    // Latch denial across focus/visibility refreshes. Try to remove an older
    // grant (quota failures often still allow deletion) and notify other tabs.
    failedSave = true;
    try {
      localStorage.removeItem(CONSENT_KEY);
    } catch {
      /* Unavailable storage remains fail-closed in this tab. */
    }
    channel?.postMessage("deny-after-save-error");
    publish({
      preferences: denied,
      decided: snapshot.decided,
      blocked: browserBlocksCollection(navigator),
      storageError: true,
    });
    return false;
  }
}
export function useConsent() {
  return useSyncExternalStore(subscribeConsent, getConsent);
}
