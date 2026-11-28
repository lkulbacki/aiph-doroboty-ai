# PostHog Preview environment

## Intent and acceptance

Use the existing PostHog project for both Vercel Production and Preview. Every
browser event/replay batch and server telemetry record must carry a bounded
`environment` label so test traffic can be filtered out of production funnels.
Preserve private-content exclusions and DNT behavior. Do not upload the local
session transcript. Existing deployments need a new build to use the changes.

## Plan

Extend the existing token/host scopes to Preview without reading or changing their
values. Add separately scoped environment labels, expose the frontend label at
build time, and label server events/log resources consistently. Verify metadata
scopes, unit/browser privacy regressions and the full project gate.

## Result and verification

Vercel read-back confirms the existing project token/host now target Production
and Preview; values were not decrypted or changed. The environment variable has
two scoped entries: production=production and preview=preview. This is a shared
PostHog project, so unfiltered reports intentionally include both environments.

The browser send-filter factory assigns a trusted label after privacy filtering,
including pageviews, autocapture, product events and snapshot batches. Server AI
events and log resources/attributes use the same bounded resolver. Vite MODE is
not used to infer Preview because both Vercel targets build in production mode.

`./scripts/verify` passed: formatting, design-system checks, lint, types, 59 unit
tests, baseline packet, static build and 89 Chromium journeys. Tests cover all
three labels, invalid label fallback, attempted property override, actual SDK
Preview payloads and unchanged private-content/DNT exclusions. Existing build
annotation/chunk-size warnings remain. A separate review checked browser factory
wiring and server labels against the scoped Vercel metadata and privacy filter.

README.md, .env.example and FEATURES.md are updated. Environment scopes are live
in Vercel; application changes are local and need deployment. Old deployments
and previously collected events are not relabeled. No dashboard changes, code
publishing or session transcript uploads were performed.
