# PostHog SPA scroll depth

## Intent and acceptance

Restore consent-gated per-view scroll measurements for the existing HashRouter without duplicating SDK navigation events. Preserve sanitized URLs, independent replay consent, and withdrawal behavior. Canonicalize the home URL to `/`.

## Implementation

- Enable SDK scroll properties only with analytics consent.
- Retain UUID view linkage IDs and an explicit allowlist of finite nonnegative duration/scroll measurements (percentages limited to 0..1).
- Keep arbitrary payloads, previous raw pathnames, coordinate heatmaps and remote toolbar loading excluded.
- Keep automatic hash-aware pageviews. In the pinned SDK 1.455.4, PageViewManager attaches previous-view statistics to the next `$pageview`; the final view uses `$pageleave`. A separate pageleave on every hash navigation would duplicate native lifecycle handling.
- Do not migrate the router or change project billing/capture URL settings.

## Verification

Regression tests cover sanitization and home canonicalization, plus real SDK transport on mobile/desktop: scrolling to the bottom, hash navigation, browser Back, measurement reset and document exit with analytics-only consent. Existing consent tests cover refusal, replay-only collection, withdrawal and cross-tab changes.

Validation results are recorded after execution. These checks do not establish production deployment or availability of historical missing scroll data. Toolbar detection is a separate concern.

## Local results

- Formatting, design-system integrity, ESLint and TypeScript checks passed.
- 61 unit tests passed; 2 existing HTTP-boundary tests could not bind localhost (`listen EPERM`).
- Production build and baseline participant-packet verification passed.
- Playwright startup was blocked by the same localhost restriction; browser regressions must run in CI.
- Review: retained native SPA lifecycle (no synthetic duplicate pageleaves), analytics/replay gating, restricted numeric fields and UUID linkage; no production deployment or project settings mutation.

## CI follow-up

The first CI run passed all 104 existing browser tests and caught scroll carryover in both new viewport tests. The shared shell used a passive effect and inherited smooth scrolling during route reset. Reset route scroll in a layout effect with explicit instant behavior so the SDK does not measure the old scroll position on the new screen. A follow-up CI run verifies the fix.

Further CI isolated a deferred SDK scroll sample from the previous DOM. The shell now resets the pinned SDK scroll context on the next animation frame after route commit; native pageview linkage remains intact. Browser history restoration is unchanged.

The final-view regression dispatches pagehide while keeping the document alive until its intercepted SDK beacon completes. Navigation to about:blank did not yield an observable beacon in Playwright; this test verifies handler payload/linkage, not guaranteed delivery during physical tab closure.
