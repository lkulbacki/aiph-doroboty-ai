import type { PostHog, Properties } from "posthog-js";
import { analyticsEnvironment } from "./environment";
import { privacyConfigForEnvironment } from "./privacy";
import { collectionAllowed, getConsent, subscribeConsent } from "./consent-store";
import { effectivePreferences, type Preferences } from "./consent";
import { clearPersistedAnalytics, discardClient, guardClient } from "./sdk-lifecycle";

let client: PostHog | undefined;
let generation = 0;
let active: Preferences = { analytics: false, replay: false };
const facade = {
  resetScrollMeasurement() {
    // Pinned SDK 1.455.4 starts the next view before React commits hash-route
    // content. The shell calls this after commit so old DOM offsets cannot
    // inflate the new view. Keep the adaptation next to other SDK lifecycle code.
    if (collectionAllowed().analytics) client?.scrollManager.resetContext();
  },
  capture(name: string, properties?: Properties) {
    if (collectionAllowed().analytics) client?.capture(name, properties);
  },
};
// No React provider, SDK stub or pre-consent event queue.
export function usePostHog() {
  return facade;
}
export function startConsentRuntime() {
  const token = import.meta.env.VITE_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const host = import.meta.env.VITE_PUBLIC_POSTHOG_HOST;
  async function apply() {
    const next = effectivePreferences(getConsent());
    const enabled = next.analytics || next.replay;
    if (!enabled) clearPersistedAnalytics();
    if (next.analytics === active.analytics && next.replay === active.replay) return;
    active = next;
    const current = ++generation;
    if (client) discardClient(client, !enabled);
    client = undefined;
    if (!token || !host || (!next.analytics && !next.replay)) return;
    // The recorder is bundled locally: no remote script/toolbar loading.
    const { PostHog } = await import("posthog-js/full/no-external");
    if (current !== generation) return;
    const allowed = collectionAllowed();
    if (allowed.analytics !== next.analytics || allowed.replay !== next.replay) return;
    const instance = new PostHog();
    client = instance;
    const policy = privacyConfigForEnvironment(
      analyticsEnvironment(import.meta.env.VITE_PUBLIC_POSTHOG_ENVIRONMENT),
    );
    instance.init(token, {
      ...policy,
      api_host: host,
      disable_scroll_properties: !next.analytics,
      autocapture: next.analytics ? policy.autocapture : false,
      capture_pageview: next.analytics ? policy.capture_pageview : false,
      capture_pageleave: next.analytics,
      disable_session_recording: !next.replay,
      advanced_disable_feature_flags: true,
      disable_surveys: true,
      disable_product_tours: true,
      disable_conversations: true,
      before_send(event) {
        if (current !== generation) return null;
        const consent = collectionAllowed();
        if (!(event.event === "$snapshot" ? consent.replay : consent.analytics)) return null;
        return typeof policy.before_send === "function" ? policy.before_send(event) : null;
      },
    });
    // Queued batches/retries must also check consent at dispatch, since the
    // storage notification in another tab may not have run yet.
    guardClient(instance, () => {
      const consent = collectionAllowed();
      return (
        current === generation &&
        consent.analytics === next.analytics &&
        consent.replay === next.replay
      );
    });
  }
  const update = () => {
    void apply().catch(() => {
      console.warn("PostHog could not start; optional collection is inactive.");
    });
  };
  subscribeConsent(update);
  update();
}
