import { CONSENT_KEY } from "./src/features/analytics/consent";
import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://127.0.0.1:3106",
    // Existing application journeys run after an explicit remembered refusal.
    // Consent journeys use a separate origin (3107), which remains a fresh visit.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://127.0.0.1:3106",
          localStorage: [
            {
              name: CONSENT_KEY,
              value: JSON.stringify({ version: 1, analytics: false, replay: false }),
            },
          ],
        },
      ],
    },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "npm run preview -- --port 3106",
      url: "http://127.0.0.1:3106",
      reuseExistingServer: false,
    },
    {
      command:
        "npm exec vite build -- --mode consent-test --outDir artifacts/consent-build && npm exec vite preview -- --host 127.0.0.1 --outDir artifacts/consent-build --port 3107 --strictPort",
      url: "http://127.0.0.1:3107",
      reuseExistingServer: false,
      env: {
        VITE_PUBLIC_POSTHOG_PROJECT_TOKEN: "phc_synthetic_consent_test",
        VITE_PUBLIC_POSTHOG_HOST: "https://posthog.invalid",
        VITE_PUBLIC_POSTHOG_ENVIRONMENT: "preview",
      },
    },
  ],
});
