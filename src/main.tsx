import { PostHogProvider } from "@posthog/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import posthog from "posthog-js";
import { allowsAnalytics, privacyConfigForEnvironment } from "./features/analytics/privacy";
import { analyticsEnvironment } from "./features/analytics/environment";
import { App } from "./features/prototype/app";
import "./app/globals.css";

const posthogToken = import.meta.env.VITE_PUBLIC_POSTHOG_PROJECT_TOKEN;
const posthogHost = import.meta.env.VITE_PUBLIC_POSTHOG_HOST;

if (posthogToken && posthogHost && allowsAnalytics(navigator.doNotTrack)) {
  posthog.init(posthogToken, {
    api_host: posthogHost,
    ...privacyConfigForEnvironment(
      analyticsEnvironment(import.meta.env.VITE_PUBLIC_POSTHOG_ENVIRONMENT),
    ),
  });
} else if (import.meta.env.DEV && (!posthogToken || !posthogHost)) {
  const missingVariable = posthogToken
    ? "VITE_PUBLIC_POSTHOG_HOST"
    : "VITE_PUBLIC_POSTHOG_PROJECT_TOKEN";
  console.info(`${missingVariable} is not configured; PostHog analytics is inactive.`);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PostHogProvider client={posthog}>
      <App />
    </PostHogProvider>
  </StrictMode>,
);
