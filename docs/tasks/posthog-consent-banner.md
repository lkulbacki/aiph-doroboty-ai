# PostHog consent controls

## Intent and acceptance

Branch `codex/posthog-consent-banner` starts at open PR #6's head
`506dacaed6b742d18af02cb860e681c5f46292e4`; the PR must identify that dependency.
Preserve its private-content exclusions and environment labels.

Add a nonmodal, bottom consent region and immediately applied settings with two
independent, default-off purposes. No optional SDK initialization, identifiers,
requests or activity buffer before saved consent. Persist only versioned boolean
preferences outside scenario state; synchronize tabs; respect DNT/GPC. Refusal
must be equally prominent and remembered. Reset/import must not change consent.
Revoke by dropping recorder, batching and retry buffers; re-enable with a fresh
SDK instance so no denied-period activity is replayed. Keep private masking.

Reuse Base UI/Editaurus controls; check narrow layouts, keyboard/focus and
accessible naming. Test actual installed SDK traffic using intercepted synthetic
endpoints, including revocation/retry and cross-tab behavior. Run
`./scripts/verify`, then a separate review. Update the privacy notice, FEATURES
and operator documentation. No deployment or merge. Exclude environment files,
credentials and `posthog-session-log.jsonl` from commits.

## Design decision

Consent gates lazy SDK loading. A fresh SDK instance is used for each effective
preference combination; changing either purpose discards pending work for the
old instance. Following the owner's 2026-11-29 correction, standard
`localStorage+cookie` persistence is enabled only after consent, with host-only
cookies matching origin-scoped preferences. Identity and session survive reloads
and purpose changes while either purpose remains enabled. Full denial, missing
preferences and GPC/DNT clear the SDK namespace without loading the SDK. This
may drop still-consented pending events, but never replays queues across consent
boundaries. Product event calls use a no-buffer facade. SDK opt-out alone does not discard queued events (see PostHog's
[data collection documentation](https://posthog.com/docs/privacy/data-collection)).
The installed SDK's shutdown flushes queues; an isolated, version-pinned adapter
must close transport and discard recorder data before shutdown. Real SDK tests
are the upgrade contract for that adapter.

## Validation

The final `./scripts/verify` passed on 2026-11-28 after all review fixes:
formatting, immutable design-system reference integrity and six renderer tests,
ESLint, TypeScript, 61 unit tests, the 120-journey baseline packet, static build
and 101 Chromium journeys (including 12 new consent journeys). The final browser
gate took 1.3 minutes. `git diff --check` also passed. Desktop and 320/390px banner
screenshots were inspected; keyboard/focus, equal-weight refusal, reserved
viewport geometry and the banner's Axe audit passed. The final implementation
also verifies the permanent footer entry to settings without persona selection.

Existing Rollup annotation/chunk-size warnings, terminal-color warnings and
intentionally absent local PostHog configuration notices remain. No browser or OS
dependencies were installed. No real PostHog project was contacted:
consent tests build the actual app with a synthetic token, intercept every SDK
endpoint and decode actual gzip/base64 ingestion payloads. Existing private-view
SDK/recorder tests from PR #6 remain intact.

Early checks found: sandbox-denied local HTTP listeners (rerun with the normal
execution permission), SDK bot filtering of automated Chromium (test-only browser
signals adjusted), and gzip packets without a compression URL parameter (decoder
corrected). The first complete gate found an empty status landmark interfering
with recovery assertions; the UI now emits status only for actual feedback and
the unchanged recovery journeys pass.

## Separate review

A separate read-through covered all changed owners and capture call sites,
preconsent boot, both purpose combinations, async initialization races, recorder
shutdown, failed/in-flight retries, localStorage failure, tab resumption and
synchronization, scenario isolation, masking, environment labels and React
subscription/focus behavior. Findings resolved:

- Reserve the page viewport above the bottom region instead of covering search
  or form controls. Retain an independent scroll area and route scroll reset.
- Keep a permanent footer entry to privacy settings for visitors without a persona.
- Keep refusal/save/accept at the same visual weight. Compact mobile copy/action
  wrapping makes all actions visible at 320px without reducing refusal's type.
- Suppress empty status nodes, restore page focus when a focused banner disappears
  in another tab, and remount draft choices at default-off after preference removal.
- Latch failed withdrawal as denial across focus refreshes, attempt to remove an
  older grant, and propagate denial with BroadcastChannel if storage writes fail.
- Close transport before shutdown; discard producer/recorder buffers; block late
  retry enqueueing; destroy page/session managers. Disable unused SDK scroll
  measurement entirely. Pin the audited SDK version and keep its transport
  adaptation isolated in `sdk-lifecycle.ts`.

The React checklist confirmed stable external-store snapshots, semantic labeled
Base UI choices, no provider/SDK stub queue, lazy SDK import and scoped styling.
No shared primitive or immutable kit was changed. Local browser/Axe checks do not
establish real screen-reader execution or human visual acceptance.

## Limitations

Withdrawal cannot recall dispatched requests or automatically remove data already
collected by PostHog. A preference change drops pending data for both purposes and
starts a fresh SDK instance. Full denial clears the local identity; enabling a
purpose afterwards creates a fresh identity. A reload alone preserves identity.
SDK sampling/blocking can prevent recording. The adapter uses audited SDK internals and must be reverified on upgrade. If the browser forbids writing and
removing preferences, the current open tabs fail closed but the old persisted
value can remain: clear site data before reloading. Browsers without
BroadcastChannel rely on storage events for synchronization. Requested AI calls
and minimal server operational telemetry remain outside optional browser consent.
No merge, manual deployment, dashboard receipt, legal approval or publication is
claimed. Environment files, access credentials and the existing local
`posthog-session-log.jsonl` are excluded from commits.

## CI follow-up: explicit test server binding

GitHub Actions run 46191976369 passed compilation and all 61 unit tests, then
timed out waiting for the consent preview server. Its command used Vite's default
localhost binding while Playwright polled 127.0.0.1. The main preview already binds
IPv4 explicitly. Add the same explicit host to the consent preview so Linux's
localhost resolution cannot leave the server listening only on IPv6. This is a
test-harness correction; FEATURES was reviewed and needs no behavioral update.

Acceptance: run the full verification with CI settings and confirm the new
GitHub Actions run passes, including participant packaging. No application or
consent-policy changes, merge or manual deployment.

## Follow-up: persistent identity and autocapture (2026-11-29)

The owner requested restoring standard PostHog identity/session continuity across
reloads after consent, and investigating missing autocapture despite working
pageviews and replay. Keep the existing branch and stacked PR relationship.

Acceptance:

- Use the existing policy's `localStorage+cookie` persistence only after saved
  effective consent. Preserve visitor/session IDs through normal/hard reloads.
- Continue dropping queues on every effective purpose change; fully denied,
  deleted preferences and GPC/DNT must stop collection and remove SDK identifiers.
- Verify actual app SDK packets for public links, workspace navigation, nested
  icon targets and keyboard interaction, both before and after reload. Keep
  private content excluded. Do not infer successful analytics from replay alone.
- Extend regressions, update the behavior register and privacy information, run
  `./scripts/verify`, and perform a separate review. Do not merge or deploy.

Diagnostic baseline: isolated Chromium against the existing branch Preview sent
`$autocapture` and hash-route `$pageview` packets after consent and after reload;
PostHog returned HTTP 200. This does not yet reproduce the owner's missing
workspace interactions or prove visibility of newly generated packets in Live.

Follow-up implementation and validation:

- Removed the memory-only persistence override. Use the policy's standard
  `localStorage+cookie` backend after consent, with host-only cookies. Keep
  identity/session state through SDK purpose restarts while either purpose is on.
- Close transports and drop queues as before. On full denial, disable the old
  persistence writers and remove this application's SDK storage/cookie namespace.
  Startup with absent consent or GPC/DNT performs the same cleanup without SDK
  initialization. Consent and scenario keys remain outside this cleanup.
- Added real app/SDK packet assertions for opening an offer, keyboard navigation,
  nested SVG navigation targets in candidate/employer workspaces, hard reload
  continuity, identifier cleanup and fresh identity after full withdrawal.
  Mock configuration includes the cloud analytics endpoint `/i/v0/e/`.
- `CI=true ./scripts/verify` passed on 2026-11-29: formatting, design-system
  integrity and six kit tests, ESLint, types, 61 unit tests, baseline packet,
  static build and all 104 Chromium journeys, without retries in the final run.
  An earlier run exposed test interaction before the lazy SDK had loaded; the
  new navigation tests now wait for network idle before exercising SDK capture.
- Separate review traced initialization, synchronous consent/transport gates,
  pending-import cancellation, shutdown, persistence writers and cross-tab
  cleanup. No private masking/URL filters were relaxed; no SDK globals or debug
  telemetry were added. README, privacy copy and SYS-03 match the new behavior.
- These automated packet checks do not identify the cause of the owner's Ardia
  report. Browser-specific diagnosis and matching project receipt are tracked
  separately; no claim that replay proves interaction capture.

## Owner acceptance and merge authorization (2026-11-29)

The owner confirmed that autocapture is visible in Safari private browsing and
explicitly accepted closing the investigation and merging PR #7. The earlier
Ardia-specific difference was not independently explained; no remaining browser
access or consent-setting changes are needed for acceptance.

Real Preview checks confirmed equal visitor/session/window IDs across a hard
reload, HTTP 200 ingestion, an offer-link event in project 372503 Events and
Autocapture in Live. GitHub Actions run 13 passed for `58c6630`, including the
full quality gate and participant packaging. Production behavior was not tested.

The final merge targets main and retains the dependency commits from open PR #6
using a merge commit. Main remains at the tested ancestor `38e090e`; no runtime
changes follow the successful 61-unit/104-browser-test validation. This final
commit records acceptance only; FEATURES.md now distinguishes confirmed Preview
evidence from unverified production. The unrelated session log remains excluded.
