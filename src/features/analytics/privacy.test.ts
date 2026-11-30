import { describe, expect, it } from "vitest";
import { allowsAnalytics, privacyConfig, sanitizeEvent, safePageUrl } from "./privacy";
import type { CaptureResult } from "posthog-js";

const id = "11111111-1111-4111-8111-111111111111";
function event(name: string, properties = {}): CaptureResult {
  return { uuid: id, event: name, properties: { distinct_id: id, ...properties } };
}

describe("PostHog privacy boundary", () => {
  it("scrubs URL queries and drops private payloads and profile properties", () => {
    const input = {
      ...event("application_draft_saved", {
        $current_url: "https://example.test/?email=private@example.test#/cv/private-name",
        $referrer: "https://example.test/private",
        $set: { email: "private@example.test" },
        $elements: [{ text: "Private CV" }],
        answer: "Private answer",
        has_project_response: true,
        has_voice_recording: false,
      }),
      $set_once: { name: "Private Name" },
    };
    expect(sanitizeEvent(input)).toEqual(
      event("application_draft_saved", {
        $process_person_profile: false,
        $geoip_disable: true,
        has_project_response: true,
        has_voice_recording: false,
        $current_url: "https://example.test/#/unknown",
      }),
    );
    expect(
      sanitizeEvent(event("profile_updated", { distinct_id: "private@example.test" })),
    ).toBeNull();
  });

  it("rejects automatic errors, identities and unknown events", () => {
    for (const name of ["$exception", "$identify", "$set", "$web_vitals", "private answer"]) {
      expect(sanitizeEvent(event(name, { message: "Private error" }))).toBeNull();
    }
  });

  it("only accepts bounded categories and numeric counts", () => {
    expect(
      sanitizeEvent(
        event("job_search_submitted", {
          job_category: "private",
          result_count: "private",
          question_count: NaN,
        }),
      )?.properties,
    ).toEqual({ distinct_id: id, $process_person_profile: false, $geoip_disable: true });
  });

  it("keeps autocapture and public replay while excluding private fields and regions", () => {
    const replay = privacyConfig.session_recording!;
    expect(privacyConfig.disable_session_recording).toBe(false);
    expect(privacyConfig.capture_exceptions).toBe(false);
    expect(privacyConfig.autocapture).toMatchObject({ capture_value_css_selector_allowlist: [] });
    expect(replay.maskAllInputs).toBe(true);
    expect(replay.maskTextSelector).toBe(".ph-mask");
    expect(replay.maskAllElementAttributes).toBe(false);
    expect(replay.maskInputFn?.("private@example.test")).toBe("[REDACTED]");
    expect(replay.maskAttributeFn?.("title", "Private Name")).toBe("[REDACTED]");
    expect(replay.maskAttributeFn?.("class", "public-panel")).toBe("public-panel");
    expect(replay.blockSelector).toContain(".ph-no-capture");
    expect(replay.blockSelector).toContain("input");
    expect(replay.recordBody).toBe(false);
    expect(replay.recordHeaders).toBe(false);
  });

  it("keeps record IDs in hash routes without search values or unknown hash content", () => {
    expect(
      safePageUrl("https://example.test/?token=secret#/app/aplikacje/app-123?query=private"),
    ).toBe("https://example.test/#/app/aplikacje/app-123");
    expect(safePageUrl("https://example.test/#private@example.test")).toBe(
      "https://example.test/#/unknown",
    );
    expect(
      sanitizeEvent(
        event("$autocapture", {
          $event_type: "click",
          $elements: [{ tag_name: "button", $el_text: "Save", attr__title: "Private" }],
        }),
      )?.properties.$elements,
    ).toEqual([{ tag_name: "button", $el_text: "Save" }]);
  });
});

it("skips SDK initialization when Do Not Track is requested", () => {
  expect(allowsAnalytics("1")).toBe(false);
  expect(allowsAnalytics("yes")).toBe(false);
  expect(allowsAnalytics("0")).toBe(true);
  expect(allowsAnalytics(null)).toBe(true);
});

it("labels every event and replay batch without allowing event properties to override the environment", async () => {
  const { privacyConfigForEnvironment } = await import("./privacy");
  for (const environment of ["production", "preview", "development"] as const) {
    const filter = privacyConfigForEnvironment(environment).before_send;
    if (typeof filter !== "function") throw new Error("Expected a send filter");
    for (const name of ["$pageview", "$autocapture", "profile_updated", "$snapshot"]) {
      expect(
        filter(event(name, { environment: "wrong", answer: "Private" }))?.properties.environment,
      ).toBe(environment);
    }
    expect(filter(event("$exception"))).toBeNull();
  }
});

it("preserves bounded SPA scroll measurements and view linkage without private properties", () => {
  for (const name of ["$pageview", "$pageleave"]) {
    const result = sanitizeEvent(
      event(name, {
        $pageview_id: id,
        $prev_pageview_id: id,
        $prev_pageview_duration: 4.5,
        $prev_pageview_max_content_percentage: 0.75,
        $prev_pageview_last_scroll: 100,
        $prev_pageview_max_scroll: Infinity,
        $prev_pageview_last_content_percentage: 2,
        $prev_pageview_last_content: -1,
        $prev_pageview_pathname: "/private@example.test",
        answer: "Private answer",
      }),
    )!.properties;
    expect(result).toMatchObject({
      $pageview_id: id,
      $prev_pageview_id: id,
      $prev_pageview_duration: 4.5,
      $prev_pageview_max_content_percentage: 0.75,
      $prev_pageview_last_scroll: 100,
    });
    for (const key of [
      "answer",
      "$prev_pageview_pathname",
      "$prev_pageview_max_scroll",
      "$prev_pageview_last_content_percentage",
      "$prev_pageview_last_content",
    ]) {
      expect(result).not.toHaveProperty(key);
    }
  }
});

it("canonicalizes the home hash without merging other routes", () => {
  expect(safePageUrl("https://example.test/#/")).toBe("https://example.test/");
  expect(safePageUrl("https://example.test/#/?query=private")).toBe("https://example.test/");
  expect(safePageUrl("https://example.test/#/oferty?q=private")).toBe(
    "https://example.test/#/oferty",
  );
});
