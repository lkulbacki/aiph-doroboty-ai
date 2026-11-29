export const CONSENT_KEY = "doroboty-posthog-consent-v1";
export type Preferences = { analytics: boolean; replay: boolean };
export const denied: Preferences = { analytics: false, replay: false };
export type ConsentSnapshot = {
  preferences: Preferences;
  decided: boolean;
  blocked: boolean;
  storageError: boolean;
};

export function parseConsent(raw: string | null): Preferences | null {
  try {
    const value = JSON.parse(raw ?? "null");
    return value?.version === 1 &&
      typeof value.analytics === "boolean" &&
      typeof value.replay === "boolean"
      ? { analytics: value.analytics, replay: value.replay }
      : null;
  } catch {
    return null;
  }
}

export function browserBlocksCollection(browser: {
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
}) {
  return (
    browser.globalPrivacyControl === true ||
    browser.doNotTrack === "1" ||
    browser.doNotTrack === "yes"
  );
}

export function effectivePreferences(snapshot: ConsentSnapshot): Preferences {
  return snapshot.blocked || snapshot.storageError || !snapshot.decided
    ? denied
    : snapshot.preferences;
}
