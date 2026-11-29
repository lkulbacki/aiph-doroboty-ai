# DoRoboty.ai — AIPH3 prototype

A browser-local job marketplace for participants to extend and test. It uses React, TypeScript, Vite and Base UI components. [Editaurus](docs/design-system/editaurus/README.md) is the visual contract for new and migrated screens.

## Design system — start here for UI work

Read the [editaurus migration guide](docs/design-system/editaurus/README.md) for the target direction, current coverage, and migration boundary. The Poster People documents below describe the existing implementation and remain required context when touching its components or behavior.

The first editaurus component preview is available at `/#/design-system/editaurus` in the running app. It shows primary and secondary actions plus the multiline candidate answer field, remains a partial public catalog, and links to the real application task.

Read [project integration instructions](docs/design-system/README.md), [host implementation rules](docs/design-system/IMPLEMENTATION.md) and [application acceptance checklist](docs/design-system/VERIFICATION.md), then [design.md](docs/design-system/agent-kit/design.md), [component API](docs/design-system/agent-kit/components/API.md) and the relevant [human documentation](docs/design-system/agent-kit/reference/index.html). The complete 67-file kit is stored under docs/design-system/agent-kit, including reusable CSS/JS, component states, listing/offer examples, screenshots, Geist Serif with license and illustration. No other chat or global skill is required.

```sh
npm run design-system:check
npm run design-system:dev
```

With Node 24, the first command verifies the preserved kit and examples; the second serves a separate local preview at http://127.0.0.1:8952/. No kit installation is needed. The main app uses port 3001 as below.

For editaurus work, preserve application behavior and hash routing; do not replace product state with standalone demo fixtures/controllers. Compare the affected screen with editaurus references and verify its real interactions. The Poster People kit check only establishes integrity of the retained historical kit. See the migration guide for the active rules and the legacy integration guide for current ownership.

## Run

Requirements: **Node.js 24 and npm**.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3001. The baseline workflow runs without configuration. Package installation requires access to the npm registry.

Select Anna or Marek as a candidate, Karolina or Tomasz as an employer, or the instructor. Publish a job, apply, switch person and record the employer decision. Changes survive reload in this browser. Settings provide export, import and reset. Keep one editing tab per browser origin: other tabs are read-only. Close the editing tab and reload another tab to hand over. Writes require a current browser with Web Locks on localhost/127.0.0.1 or HTTPS. The job-description helper and Match Score use prepared examples. Use example CVs and synthetic scenario data.

### EXP-01 with OpenRouter

Create `.env.local` in the repository root next to `package.json`. Set
`OPENROUTER_API_KEY` to your OpenRouter key, then restart `npm run dev`.
`.env.example` lists optional model overrides. The defaults are
`openai/gpt-oss-20b` for questions and summaries and
`openai/whisper-large-v3-turbo` for transcription. Text requests for the
default model prefer Groq and can fall back to DeepInfra. To try Qwen for text, set
`OPENROUTER_TEXT_MODEL=qwen/qwen3-30b-a3b-instruct-2507`.

The local Vite server sends the offer title, brief and description when the
employer requests suggestions. Submitting a voice answer sends the recording
for transcription and the transcript for summarization. Recordings are also
saved in the browser scenario and included in exports. Use fictional examples
and give the browser microphone permission when testing voice. Starting Vite
with the key enables the AI calls. Both AI actions share one active request,
10 attempts per minute and 100 attempts per Vite process. Rejections preserve
form inputs and show a message. Restarting Vite resets these local limits;
check provider spending before restarting and set an account budget separately.
These attempt limits do not guarantee a currency spending ceiling. A static copy of `dist/` supports manual
questions and written answers.

## Vercel hosting

Use Node.js 24, the Vite preset, `npm ci`, `npm run build` and output directory
`dist` (also recorded in `vercel.json`). Import the intended Git repository and
select `main` as the production branch. Hash routes need no SPA rewrite.

Set `OPENROUTER_API_KEY` as a server-side Secret for Production and Preview;
optional model overrides are listed in `.env.example`. Redeploy after changing
variables. Never prefix the key with `VITE_`. The two `api/project-ai` entries
run as Node.js Functions, share the existing schemas and provider operations,
and allow up to 120 seconds for transcription followed by summarization.

Hosted AI endpoints are public prototype operations. The origin check rejects
cross-origin browser requests; it is not authentication. Hosted requests have
no global attempt counter. For this experiment the owner uses an OpenRouter
key capped at $1 without automatic renewal; configure the provider budget
before enabling hosted AI. The local Vite process limits described above do
not apply across Vercel instances. No additional rate-limit service is required.

First deploy `main` unchanged, then review a branch Preview before merging AI
hosting changes. Verify questions, voice, provider-error recovery and microphone
permission on HTTPS using synthetic data. A successful build does not establish
that the hosted AI provider works. Browser scenarios remain device-local.

## PostHog wizard integration

Optional analytics uses `VITE_PUBLIC_POSTHOG_PROJECT_TOKEN` (the public project
token, never a personal API key) and `VITE_PUBLIC_POSTHOG_HOST`
(`https://eu.i.posthog.com`). Set them in Vercel Production before deployment,
or in `.env.local` for an explicit local analytics test. Without both values,
participant startup and the local AI workflow remain available without analytics.

The nonmodal bottom banner and `/#/app/settings` → “Prywatność i analityka”
control analytics (pageviews, clicks/autocapture, product events) and session
replay independently. Both default off. All three banner actions have equal
visual weight, including refusal. A permanent footer link opens privacy settings
without choosing a persona. Only explicit saving grants consent; ignoring,
scrolling or leaving never does. Refusal hides the banner across visits too.

Preferences contain only versioned booleans under
`doroboty-posthog-consent-v1`, independently of scenario import/export/reset.
Storage events synchronize tabs; focus/pageshow/visibility refresh handles resumed
pages. BroadcastChannel also propagates fail-closed denial when preference
writes fail. GPC or Do Not Track overrides saved choices and settings show both purposes
off. Unavailable storage fails closed with recovery guidance; preferences may not
survive a visit; if an older grant cannot be removed either, clear site data before
reloading. Clearing preferences prompts again.

The SDK and bundled recorder load lazily after saved consent. Product calls before
consent are discarded, without an event queue. After consent, the SDK uses its
standard `localStorage+cookie` persistence with host-only first-party cookies.
Visitor and session identifiers survive reloads, including cache-bypassing reloads,
while consent remains effective. Each effective preference change starts a fresh
SDK instance and discards old recorder, batch and retry queues before shutdown;
the persisted visitor/session identity is retained while either purpose is enabled.
This can also discard pending events of a purpose still enabled. Disabling both
purposes, removing preferences, or GPC/DNT clears this app's SDK identifiers from
localStorage, sessionStorage and cookies. The small `sdk-lifecycle.ts` adapter
relies on the pinned `posthog-js` 1.455.4 lifecycle;
SDK upgrades must rerun real transport, retry, recorder and masking tests. Merely
calling opt-out is insufficient, and default shutdown flushes pending data:
see [PostHog data collection](https://posthog.com/docs/privacy/data-collection) and
[SDK reference](https://posthog.com/docs/libraries/js/reference).

Public interface text/controls remain visible in consented replay. Fields,
editable content, personal profiles, CVs, answers, AI summaries/transcripts and
recruiting notes stay excluded with `ph-no-capture` and replay selectors. New
private read views must apply the marker; input masking alone is insufficient.
Content-bearing DOM attributes and URL queries (including hash-route queries) are
scrubbed. Non-personal record IDs remain. Browser errors/console, network
bodies/headers, audio/video/documents and canvas are excluded. Consent never
relaxes these controls. Replay sampling/browser blocking can affect availability.

Use synthetic data only. PostHog receives connection/browser metadata; this is
not anonymous processing. Withdrawal stops optional browser collection and drops
unsent work, but cannot recall already-dispatched requests or automatically delete
previously collected data. Server AI operational metrics/logs and explicitly
requested OpenRouter calls remain separate from optional browser consent.
Removing both configuration variables and rebuilding disables browser analytics.

`posthog-consent.spec.ts` exercises a second production build on port 3107 with a
synthetic token and intercepted PostHog endpoint; no real project is contacted.
Existing application journeys on 3106 start with an explicit remembered refusal;
consent journeys on 3107 start fresh. The normal preview remains on 3106. Run `./scripts/verify` for the full gate or
`npx playwright test tests/e2e/posthog-consent.spec.ts` for the consent journeys.

Production and Preview share the PostHog project. Set
`VITE_PUBLIC_POSTHOG_ENVIRONMENT=production` for Vercel Production and `preview`
for Vercel Preview; local/unknown values resolve to `development`. These labels
are compiled into the frontend, so do not use Vite's `MODE` to distinguish the two
Vercel targets: both are production builds. Every browser event and replay batch
carries `environment`; server AI events and log attributes/resources carry the
same label. Filter Live Events and funnels by `environment = production` or
`environment = preview`. For Session Replay, use a recorded event filter such as
`$pageview` with that property. Unfiltered reports include both environments;
this label does not create separate PostHog projects or relabel historical data.
Vercel configuration changes apply to new deployments only.

Local checks and successful deployment do not prove dashboard event receipt.

## Build and verify

```sh
npm run build
npm run preview
./scripts/verify
```

The static output is dist/. Browser checks require an already provisioned Playwright Chromium; starting the app never installs it. See [participant guide](docs/PARTICIPANT_GUIDE.md), [architecture](docs/architecture.md), [current features](FEATURES.md) and [case protocol](docs/case/CASE_PROTOCOL.md).

To distribute a baseline participant package, run npm run package:participant -- /absolute/output/directory. This excludes Git history and instructor source material. Never distribute this repository’s history as a stage-safe packet.
