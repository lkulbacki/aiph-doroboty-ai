# Scoped PostHog capture and replay

## Intent and acceptance

Enable useful Live Events, navigation funnels, autocapture and session replay.
Public UI and record IDs may be captured. Private content must be excluded both
when entering it and when reading saved content. The user's clarified scope
replaces the initial blanket masking/disabled-autocapture approach.

Acceptance: public clicks/text and hash navigation appear in intercepted SDK
payloads; query values, fields, personal profiles, CVs, answers, AI summaries and
recruiting notes do not. Do Not Track prevents all SDK requests. Preserve visible
UI, controls and existing workflows. Do not upload the local session transcript.

## Implementation

Autocapture excludes fields/editables and explicit ph-no-capture regions. Read
views carry the same marker: persona and shell identity, profile preview, CV
attachments, application names/answers/project response/summary, recruiting notes
and scores. AI proposals/errors and read-back query/location filter chips are protected. Ordinary controls, links and public
content remain trackable; inputs and private content are blocked in replay while
CSS/classes and public assets are preserved. Hash routes/record IDs remain in
sanitized URLs; query values are stripped from events and replay metadata.

Anonymous IDs persist under a fresh namespace to avoid older persona identities.
Browser console/errors and network payloads remain disabled. Named-event content
is still allowlisted; safe stage values are retained for funnels. Server AI
properties remain numeric/boolean only and logs use fixed operation/status text.

References:

- https://posthog.com/docs/session-replay/privacy
- https://posthog.com/docs/product-analytics/autocapture

## Validation and review

`./scripts/verify` passed on the final implementation: formatting, design-system
integrity and six renderer tests, lint, TypeScript, 57 unit tests, baseline packet,
static build and 89 Chromium journeys. Existing Rollup annotations/chunk-size
warnings remain. Tests use synthetic content and intercepted ingestion only.

Four actual SDK/recorder browser regressions verify public text/clicks and
hash-route IDs survive; query values, fields, private-region text/attributes and
mutations do not. The fixture covers compact autocapture element chains, including
links containing query text. Real candidate/employer pages exercise saved answers,
CVs, profile previews, notes and read-back search chips. A separate DNT regression
confirms zero SDK requests. Initial fixtures needed explicit remote autocapture
configuration and schema-valid CV lengths; corrected tests now pass.

A separate review covered private read paths, all event consumers, URL/replay
boundaries and the changed React composition against the React best-practices
checklist. No new state/effects or styling were added to private read views;
markers preserve the original controls. Existing desktop/mobile, keyboard,
validation and recovery journeys pass. The important additional read path found
in review was free-text filters rendered as chips, which need protection even
though the input itself is masked. New private consumers must carry the marker.

README.md, FEATURES.md and the Polish privacy notice describe the clarified scope.
No deployment or dashboard changes are included. Earlier collected data is not
deleted. The local session transcript was not modified, committed or uploaded.
