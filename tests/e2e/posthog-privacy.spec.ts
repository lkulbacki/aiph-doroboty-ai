import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { initialState } from "../../src/features/prototype/model";
import { STORAGE_KEY } from "../../src/features/prototype/storage";

// Use the real installed SDK/recorder and the same policy as main.tsx. All
// ingestion is intercepted; these tests never contact a real PostHog project.
const sdk = readFileSync("node_modules/posthog-js/dist/array.full.no-external.js", "utf8");
const policy = ts
  .transpileModule(readFileSync("src/features/analytics/privacy.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  })
  .outputText.replace(/^export /gm, "");

test("autocapture and route funnels work while replay hides private regions", async ({ page }) => {
  const payloads: string[] = [];
  await page.route("https://posthog.invalid/**", async (route) => {
    const body = route.request().postData();
    if (body) {
      const url = new URL(route.request().url());
      const data = new URLSearchParams(body).get("data") ?? body;
      payloads.push(
        url.searchParams.get("compression") === "base64"
          ? Buffer.from(data, "base64").toString("utf8")
          : body,
      );
    }
    await route.fulfill({
      json: {
        autocapture_opt_out: false,
        elementsChainAsString: true,
        sessionRecording: { endpoint: "/s/", minimumDurationMilliseconds: 0 },
        supportedCompression: [],
        logs: { captureConsoleLogs: true },
      },
    });
  });
  await page.route("**/privacy-fixture**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<html><head><title>PUBLIC_TITLE</title></head><body><p class="ph-no-capture" title="PRIVATE_ATTRIBUTE">PRIVATE_TEXT</p><p>PUBLIC_TEXT</p><input value="PRIVATE_INPUT"><input type="file"><div class="ph-no-capture"><img src="data:image/png;base64,PRIVATE_IMAGE"><a href="https://example.test/PRIVATE_LINK">PRIVATE_LINK_TEXT</a></div><a id="public-save" href="#/oferty/job-2?query=PRIVATE_LINK_QUERY">Save</a><button>Choose<span class="ph-no-capture">PRIVATE_NAME</span></button></body></html>',
    }),
  );
  await page.goto("/privacy-fixture?email=PRIVATE_QUERY#/oferty/job-1?query=PRIVATE_HASH_QUERY");
  await page.addScriptTag({ content: sdk });
  await page.addScriptTag({
    content: `${policy}
    if (allowsAnalytics(navigator.doNotTrack)) window.posthog.init('phc_synthetic_privacy_test', {
      ...privacyConfigForEnvironment("preview"), opt_out_useragent_filter: true, api_host: 'https://posthog.invalid', disable_compression: true,
      request_batching: false,
      session_recording: { ...privacyConfig.session_recording, compress_events: false },
      loaded: (client) => client.startSessionRecording({ sampling: true }),
    });
  `,
  });
  await expect.poll(() => page.evaluate("window.posthog.autocapture.isEnabled")).toBe(true);
  await page.locator("input:not([type])").fill("PRIVATE_EDITED_INPUT");
  await page.locator("#public-save").click();
  await page.evaluate(() => {
    const client = (
      window as unknown as {
        posthog: {
          capture: (name: string, props: object) => void;
          stopSessionRecording: () => void;
        };
      }
    ).posthog;
    client.capture("application_draft_saved", {
      answer: "PRIVATE_ANSWER",
      email: "PRIVATE_EMAIL",
      has_project_response: true,
    });
    const paragraph = document.querySelector("p")!;
    paragraph.textContent = "PRIVATE_MUTATION";
    paragraph.setAttribute("title", "PRIVATE_ATTRIBUTE_MUTATION");
    console.error("PRIVATE_ERROR");
    location.hash = "/oferty/job-2?query=PRIVATE_SEARCH";
  });
  await expect
    .poll(() => payloads.some((body) => body.includes("$snapshot")), { timeout: 20000 })
    .toBe(true);
  const combined = payloads.join("\n");
  expect(combined).toContain("application_draft_saved");
  expect(combined).toContain("$snapshot_data");
  expect(combined).toContain("PUBLIC_TEXT");
  expect(combined).toContain("Save");
  expect(combined).toContain("#/oferty/job-2");
  expect(combined).not.toContain("PRIVATE_");
  expect(combined).not.toContain("$exception");
  expect(combined).toContain("$autocapture");
  expect(combined).toContain("$elements_chain");
  expect(combined).toContain('"environment":"preview"');
});

test("Do Not Track prevents product and replay ingestion", async ({ page }) => {
  const ingestion: string[] = [];
  await page.addInitScript(() => Object.defineProperty(navigator, "doNotTrack", { value: "1" }));
  await page.route("https://posthog.invalid/**", async (route) => {
    if (route.request().postData()) ingestion.push(route.request().url());
    await route.fulfill({
      json: {
        autocapture_opt_out: false,
        elementsChainAsString: true,
        sessionRecording: { endpoint: "/s/" },
      },
    });
  });
  await page.goto("/");
  await page.addScriptTag({ content: sdk });
  await page.addScriptTag({
    content: `${policy}
    if (allowsAnalytics(navigator.doNotTrack)) window.posthog.init('phc_synthetic_privacy_test', {
      ...privacyConfigForEnvironment("preview"), api_host: 'https://posthog.invalid', opt_out_useragent_filter: true,
      request_batching: false,
      loaded: (client) => {
        client.startSessionRecording();
        client.capture('profile_updated');
        client.logger.error('PRIVATE_DNT_ERROR');
      },
    });
  `,
  });
  // Cover the recorder and structured-log flush interval.
  await page.waitForTimeout(3500);
  expect(ingestion).toEqual([]);
});

for (const audience of ["candidate", "employer"] as const) {
  test(`real ${audience} views hide profiles, CV, answers and notes`, async ({ page }) => {
    const state = initialState();
    const application = state.applications[0];
    const person = state.people.find((item) =>
      audience === "candidate"
        ? item.id === application.candidateId
        : item.role === "employer" && item.companyId === application.companyId,
    )!;
    state.activePersonId = person.id;
    for (const item of state.people) {
      item.name = "PRIVATE_PERSON_NAME";
      item.headline = "PRIVATE_HEADLINE";
      item.location = "PRIVATE_LOCATION";
      item.bio = "PRIVATE_BIO";
      item.cv = "PRIVATE_CV_CONTENT_LONG_ENOUGH";
    }
    for (const item of state.applications) {
      item.candidateName = "PRIVATE_CANDIDATE_NAME";
      item.answer = "PRIVATE_APPLICATION_ANSWER";
      item.summary = "PRIVATE_SUMMARY";
      item.cv = "PRIVATE_SNAPSHOT_CV_CONTENT_LONG_ENOUGH";
      item.projectResponse = { question: "PUBLIC_QUESTION", answer: "PRIVATE_PROJECT_ANSWER" };
      for (const event of item.events) event.note = "PRIVATE_NOTE";
    }
    await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), {
      key: STORAGE_KEY,
      state,
    });
    const payloads: string[] = [];
    await page.route("https://posthog.invalid/**", async (route) => {
      const body = route.request().postData();
      if (body) {
        const data = new URLSearchParams(body).get("data") ?? body;
        payloads.push(
          new URL(route.request().url()).searchParams.get("compression") === "base64"
            ? Buffer.from(data, "base64").toString("utf8")
            : body,
        );
      }
      await route.fulfill({
        json: {
          autocapture_opt_out: false,
          elementsChainAsString: true,
          sessionRecording: { endpoint: "/s/", minimumDurationMilliseconds: 0 },
          supportedCompression: [],
        },
      });
    });
    await page.goto(
      `/#/app/${audience === "candidate" ? "aplikacje" : "kandydaci"}/${application.id}`,
    );
    await expect(page.getByText("PRIVATE_APPLICATION_ANSWER", { exact: true })).toBeVisible();
    await page.addScriptTag({ content: sdk });
    await page.addScriptTag({
      content: `${policy}
      window.posthog.init('phc_synthetic_privacy_test', {
        ...privacyConfigForEnvironment("preview"), api_host: 'https://posthog.invalid', opt_out_useragent_filter: true,
        disable_compression: true, request_batching: false,
        session_recording: { ...privacyConfig.session_recording, compress_events: false },
        loaded: (client) => client.startSessionRecording({ sampling: true }),
      });
    `,
    });
    await expect.poll(() => page.evaluate("window.posthog.autocapture.isEnabled")).toBe(true);
    await page.getByRole("tab", { name: "CV", exact: true }).click();
    await expect(
      page.getByText("PRIVATE_SNAPSHOT_CV_CONTENT_LONG_ENOUGH", { exact: true }),
    ).toBeVisible();
    if (audience === "candidate") {
      await page.getByRole("link", { name: "Profil", exact: true }).click();
      await page.getByRole("link", { name: "Podgląd profilu", exact: true }).click();
      await expect(page.getByText("PRIVATE_BIO", { exact: true })).toBeVisible();
    }
    await expect
      .poll(() => payloads.filter((body) => body.includes("$snapshot")).length, { timeout: 20000 })
      .toBeGreaterThan(0);
    if (audience === "candidate") {
      const before = payloads.filter((body) => body.includes("$snapshot")).length;
      await page.evaluate(() => {
        location.hash = "/oferty?query=PRIVATE_SEARCH_CHIP";
      });
      await expect(
        page.getByRole("button", { name: "Usuń filtr: PRIVATE_SEARCH_CHIP", exact: true }),
      ).toBeVisible();
      await expect
        .poll(() => payloads.filter((body) => body.includes("$snapshot")).length, {
          timeout: 20000,
        })
        .toBeGreaterThan(before);
    }
    const combined = payloads.join("\n");
    expect(combined).not.toContain("PRIVATE_");
    expect(combined).toContain("$autocapture");
    expect(combined).toContain("$pageview");
  });
}
