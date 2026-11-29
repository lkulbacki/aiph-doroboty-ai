import { expect, it, vi } from "vitest";
import { readAiCallContext } from "./posthog-ai";

it("rejects personal data in any AI trace header", () => {
  const headers: Record<string, string> = {
    "x-posthog-distinct-id": "11111111-1111-4111-8111-111111111111",
    "x-posthog-session-id": "22222222-2222-4222-8222-222222222222",
    "x-posthog-trace-id": "33333333-3333-4333-8333-333333333333",
  };
  expect(readAiCallContext((key) => headers[key])).not.toBeNull();
  for (const key of Object.keys(headers)) {
    expect(
      readAiCallContext((name) => (name === key ? "private@example.test" : headers[name])),
    ).toBeNull();
  }
});

const telemetry = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock("posthog-node", () => ({
  PostHog: class {
    capture = telemetry.capture;
  },
}));

it("limits generation telemetry to numeric operational metrics", async () => {
  const { createAiObserver } = await import("./posthog-ai");
  const observer = createAiObserver({
    VITE_PUBLIC_POSTHOG_PROJECT_TOKEN: "phc_synthetic_test",
    VITE_PUBLIC_POSTHOG_HOST: "https://posthog.invalid",
  })!;
  observer.captureGeneration(
    {
      distinctId: "11111111-1111-4111-8111-111111111111",
      sessionId: "22222222-2222-4222-8222-222222222222",
      traceId: "33333333-3333-4333-8333-333333333333",
    },
    {
      $ai_latency: 1.2,
      $ai_input_tokens: 20,
      $ai_is_error: true,
      $ai_error: "Private error",
      $ai_input: "Private prompt",
      $ai_output_choices: "Private transcript",
      $ai_model: "Private custom model",
      $ai_output_tokens: "Private text",
      name: "Private name",
    },
  );
  expect(telemetry.capture).toHaveBeenCalledWith({
    distinctId: "11111111-1111-4111-8111-111111111111",
    event: "$ai_generation",
    properties: {
      environment: "development",
      $ai_trace_id: "33333333-3333-4333-8333-333333333333",
      $ai_session_id: "22222222-2222-4222-8222-222222222222",
      $process_person_profile: false,
      $geoip_disable: true,
      $ai_latency: 1.2,
      $ai_input_tokens: 20,
      $ai_is_error: true,
    },
  });
});
