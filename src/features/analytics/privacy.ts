import type { CaptureResult, PostHogConfig } from "posthog-js";

export const persistenceName = "doroboty-anonymous-v2";

const productEvents = new Set([
  "$autocapture",
  "$pageview",
  "$pageleave",
  "application_stage_changed",
  "application_withdrawn",
  "job_search_submitted",
  "job_saved",
  "job_unsaved",
  "job_draft_saved",
  "job_published",
  "job_description_generated",
  "project_question_selected",
  "company_profile_updated",
  "profile_updated",
  "application_submitted",
  "application_draft_saved",
  "project_questions_generated",
]);
const booleanProperties = new Set([
  "has_note",
  "has_query",
  "has_location",
  "is_existing_job",
  "has_project_question",
  "has_project_response",
  "has_voice_recording",
]);
// SDK SPA navigation attaches the previous view's measurements to the next
// $pageview; the final view is measured on $pageleave. Keep both linkage IDs.
const navigationNumbers = new Set([
  "$prev_pageview_duration",
  "$prev_pageview_last_scroll",
  "$prev_pageview_last_scroll_percentage",
  "$prev_pageview_max_scroll",
  "$prev_pageview_max_scroll_percentage",
  "$prev_pageview_last_content",
  "$prev_pageview_last_content_percentage",
  "$prev_pageview_max_content",
  "$prev_pageview_max_content_percentage",
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Query values are free text; route/record identifiers remain useful for funnels.
export function safePageUrl(raw: string): string {
  try {
    const url = new URL(raw, "https://do-roboty-ai.vercel.app/");
    if (!["https:", "http:"].includes(url.protocol)) return "";
    const route = url.hash.slice(1).split(/[?#]/)[0];
    const known =
      /^\/(?:oferty(?:\/[a-zA-Z0-9_-]+)?|firmy\/[a-zA-Z0-9_-]+|aplikuj\/[a-zA-Z0-9_-]+|auth\/(?:sign-in|sign-up)|app(?:\/(?:profil(?:\/podglad)?|zapisane|aplikacje(?:\/[a-zA-Z0-9_-]+(?:\/wyslano)?)?|oferty(?:\/[a-zA-Z0-9_-]+)?|organizacja|kandydaci(?:\/[a-zA-Z0-9_-]+)?|case|settings|onboarding))?|metodologia|polityka-prywatnosci|design-system\/editaurus)?$/;
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = route && route !== "/" ? (known.test(route) ? route : "/unknown") : "";
    return url.href;
  } catch {
    return "";
  }
}

// Preserve navigation and public interaction metadata, never arbitrary user payloads.
export function sanitizeEvent(event: CaptureResult): CaptureResult | null {
  if (!productEvents.has(event.event) && event.event !== "$snapshot") return null;
  const properties: Record<string, unknown> = {
    $process_person_profile: false,
    $geoip_disable: true,
  };
  for (const [key, value] of Object.entries(event.properties)) {
    if (
      [
        "distinct_id",
        "$session_id",
        "$window_id",
        "$device_id",
        "$pageview_id",
        "$prev_pageview_id",
      ].includes(key) &&
      typeof value === "string" &&
      uuid.test(value)
    )
      properties[key] = value;
    if (
      (event.event === "$pageview" || event.event === "$pageleave") &&
      navigationNumbers.has(key) &&
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      (!key.endsWith("_percentage") || value <= 1)
    )
      properties[key] = value;
    if (key === "$current_url" && typeof value === "string") properties[key] = safePageUrl(value);
    if (
      ["$browser", "$os", "$device_type", "$lib", "$lib_version"].includes(key) &&
      typeof value === "string"
    )
      properties[key] = value;
    if (
      ["$screen_width", "$screen_height", "$viewport_width", "$viewport_height"].includes(key) &&
      typeof value === "number"
    )
      properties[key] = value;
    if (
      ["stage", "previous_stage"].includes(key) &&
      [
        "submitted",
        "reviewed",
        "interview_invited",
        "first_conversation_held",
        "continued",
        "rejected",
        "withdrawn",
        "hired",
      ].includes(String(value))
    )
      properties[key] = value;
    if (event.event === "$autocapture") {
      if (key === "$el_text" && typeof value === "string") properties[key] = value;
      if (key === "$elements_chain" && typeof value === "string") {
        // The SDK can send only its compact chain instead of the elements array.
        // Attribute capture is masked above; href is added separately by the SDK.
        properties[key] = value.replace(
          /(href|attr__href)="((?:\\.|[^"\\])*)"/g,
          (_match, name: string, href: string) =>
            `${name}="${safePageUrl(href.replace(/\\"/g, '"'))}"`,
        );
      }
      if (key === "$event_type" && ["click", "submit", "change"].includes(String(value)))
        properties[key] = value;
      if (key === "$elements" && Array.isArray(value))
        properties[key] = value.map((element: Record<string, unknown>) =>
          Object.fromEntries(
            Object.entries(element).filter(([name]) =>
              ["tag_name", "classes", "nth_child", "nth_of_type", "$el_text"].includes(name),
            ),
          ),
        );
    }
    if (booleanProperties.has(key) && typeof value === "boolean") properties[key] = value;
    if (
      ["result_count", "question_count"].includes(key) &&
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 0
    )
      properties[key] = value;
    if (key === "job_category" && ["build", "apply", "lead"].includes(String(value)))
      properties[key] = value;
  }
  // The public project token is required for ingestion, including replay batches.
  properties.token = event.properties.token;
  if (event.event === "$snapshot") {
    // rrweb data has already passed the separate replay masking policy.
    properties.$snapshot_data = event.properties.$snapshot_data;
    properties.$snapshot_bytes = event.properties.$snapshot_bytes;
  }
  if (!properties.distinct_id) return null;
  return { uuid: event.uuid, event: event.event, timestamp: event.timestamp, properties };
}

export function allowsAnalytics(doNotTrack: string | null | undefined) {
  return doNotTrack !== "1" && doNotTrack !== "yes";
}

export const privacyConfig: Partial<PostHogConfig> = {
  defaults: "2026-08-30",
  autocapture: {
    css_selector_ignorelist: [
      "input",
      "textarea",
      "select",
      "[contenteditable]",
      ".ph-no-capture",
      ".ph-no-autocapture",
      "[data-ph-no-autocapture]",
    ],
    capture_copied_text: false,
    capture_value_css_selector_allowlist: [],
  },
  capture_pageview: { path: true, hash: true, search: false },
  rageclick: false,
  capture_dead_clicks: false,
  capture_heatmaps: false,
  capture_performance: false,
  capture_exceptions: false,
  logs: { captureConsoleLogs: false, beforeSend: () => null },
  enable_recording_console_log: false,
  person_profiles: "never",
  persistence: "localStorage+cookie",
  persistence_name: persistenceName,
  // Consent belongs to this origin, including each separate Preview hostname.
  cross_subdomain_cookie: false,
  ip: false,
  respect_dnt: true,
  save_referrer: false,
  save_campaign_params: false,
  disable_capture_url_hashes: false,
  get_current_url: () => safePageUrl(window.location.href),
  mask_all_text: false,
  mask_all_element_attributes: true,
  disable_session_recording: false,
  session_recording: {
    maskAllInputs: true,
    maskTextSelector: ".ph-mask",
    maskAllElementAttributes: false,
    maskInputFn: () => "[REDACTED]",
    maskAttributeFn: (name, value) => {
      if (/^(value|title|alt|placeholder|aria-label|aria-description|data-)/.test(name))
        return "[REDACTED]";
      if (["href", "src", "action", "poster"].includes(name)) return safePageUrl(value);
      return value;
    },
    blockSelector:
      ".ph-no-capture, input, textarea, select, [contenteditable], canvas, video, audio, iframe, object, embed",
    recordCrossOriginIframes: false,
    captureCanvas: { recordCanvas: false },
    captureJsonLd: false,
    slimDOMOptions: "all",
    recordHeaders: false,
    recordBody: false,
    // Keep sanitized navigation metadata, but never network headers or bodies.
    maskCapturedNetworkRequestFn: (request) =>
      Object.keys(request).length === 1 && request.name
        ? ({ name: safePageUrl(request.name) } as typeof request)
        : null,
  },
  before_send: sanitizeEvent,
};

export function privacyConfigForEnvironment(
  environment: "production" | "preview" | "development",
): Partial<PostHogConfig> {
  return {
    ...privacyConfig,
    before_send: (event) => {
      const sanitized = sanitizeEvent(event);
      if (sanitized) sanitized.properties.environment = environment;
      return sanitized;
    },
  };
}
