import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gunzipSync } from "node:zlib";
import { CONSENT_KEY } from "../../src/features/analytics/consent";
import { STORAGE_KEY } from "../../src/features/prototype/storage";
import { initialState } from "../../src/features/prototype/model";

// Exercise the actual app bootstrap + lazy installed SDK/recorder in a separate
// production build with synthetic config. Never contact a real PostHog project.
test.use({
  baseURL: "http://127.0.0.1:3107",
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
});
test.setTimeout(60000);

test.beforeEach(async ({ context }) => {
  // Preserve production bot filtering; make the isolated automated browser act
  // like an interactive browser for the SDK transport assertions.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    Object.defineProperty(navigator, "userAgentData", { get: () => undefined });
  });
});

async function intercept(page: Page, fail = () => false, includeUnload = false) {
  const requests: string[] = [];
  const payloads: string[] = [];
  const routing = includeUnload ? page.context() : page;
  await routing.route("https://posthog.invalid/**", async (route) => {
    const request = route.request();
    requests.push(request.url());
    const buffer = request.postDataBuffer();
    if (buffer) {
      const compression = new URL(request.url()).searchParams.get("compression");
      const body = buffer.toString();
      const data = new URLSearchParams(body).get("data") ?? body;
      payloads.push(
        compression === "gzip-js" || (buffer[0] === 0x1f && buffer[1] === 0x8b)
          ? gunzipSync(buffer).toString()
          : compression === "base64"
            ? Buffer.from(data, "base64").toString()
            : body,
      );
    }
    await route.fulfill({
      status: fail() ? 503 : 200,
      json: {
        autocapture_opt_out: false,
        analytics: { endpoint: "/i/v0/e/" },
        elementsChainAsString: true,
        sessionRecording: { endpoint: "/s/", minimumDurationMilliseconds: 0 },
        supportedCompression: [],
      },
    });
  });
  return { requests, payloads };
}
const banner = (page: Page) => page.getByRole("complementary", { name: "Twój wybór prywatności" });
const settings = (page: Page) => page.getByRole("region", { name: "Prywatność i analityka" });
async function settle(page: Page) {
  await page.waitForTimeout(3600);
}

function events(payloads: string[]) {
  return payloads.flatMap((payload) => {
    const value = JSON.parse(payload);
    return (value.batch ?? (Array.isArray(value) ? value : [value])) as {
      event: string;
      properties: Record<string, string>;
    }[];
  });
}

test("offer clicks and hash navigation autocapture survive reload with the same visitor and session", async ({
  page,
  context,
}) => {
  const { payloads } = await intercept(page);
  await page.goto("/#/oferty");
  await banner(page).getByRole("button", { name: "Akceptuj wszystkie" }).click();
  await expect.poll(() => events(payloads).some((event) => event.event === "$pageview")).toBe(true);
  const initial = events(payloads).find((event) => event.event === "$pageview")!.properties;
  expect(initial.distinct_id).toBeTruthy();
  expect(initial.$session_id).toBeTruthy();
  await expect
    .poll(async () => (await context.cookies()).map((cookie) => cookie.name))
    .toContain("ph_doroboty-anonymous-v2");

  for (const reload of [false, true]) {
    if (reload) {
      // Chrome's hard reload bypasses the HTTP cache, not first-party storage.
      const cdp = await context.newCDPSession(page);
      await cdp.send("Page.reload", { ignoreCache: true });
      await cdp.detach();
    }
    await page.waitForLoadState("networkidle");
    const start = payloads.length;
    const offer = page.locator(".editorial-job-title a").first();
    const title = await offer.innerText();
    await offer.click();
    await expect(page).toHaveURL(/#\/oferty\/.+/);
    await expect
      .poll(() =>
        events(payloads.slice(start)).some(
          (event) => event.event === "$autocapture" && event.properties.$el_text === title,
        ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        events(payloads.slice(start)).some(
          (event) =>
            event.event === "$pageview" && /#\/oferty\/.+/.test(event.properties.$current_url),
        ),
      )
      .toBe(true);
    const methodology = page.getByRole("link", { name: "Metodologia", exact: true }).first();
    await methodology.focus();
    await page.keyboard.press("Enter");
    await expect
      .poll(() =>
        events(payloads.slice(start)).some(
          (event) => event.event === "$autocapture" && event.properties.$el_text === "Metodologia",
        ),
      )
      .toBe(true);
    const metadata = events(payloads.slice(start)).filter((event) => event.event !== "$snapshot");
    for (const event of metadata) {
      expect(event.properties.distinct_id).toBe(initial.distinct_id);
      expect(event.properties.$session_id).toBe(initial.$session_id);
    }
    await page.goto("/#/oferty");
  }

  await page.goto("/#/app/settings");
  await settings(page).getByRole("checkbox", { name: "Analityka", exact: true }).uncheck();
  await settings(page).getByRole("checkbox", { name: "Nagrywanie sesji", exact: true }).uncheck();
  const count = payloads.length;
  await page.reload();
  await settle(page);
  expect(payloads).toHaveLength(count);
  expect(
    await page.evaluate(() =>
      [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) =>
        key.startsWith("ph_doroboty-anonymous-v2"),
      ),
    ),
  ).toEqual([]);
  expect(
    (await context.cookies()).filter((cookie) => cookie.name === "ph_doroboty-anonymous-v2"),
  ).toEqual([]);
  await settings(page).getByRole("checkbox", { name: "Analityka", exact: true }).check();
  await expect
    .poll(() => events(payloads.slice(count)).some((event) => event.event === "$pageview"))
    .toBe(true);
  expect(
    events(payloads.slice(count)).find((event) => event.event === "$pageview")!.properties
      .distinct_id,
  ).not.toBe(initial.distinct_id);
  await page.evaluate((key) => localStorage.removeItem(key), CONSENT_KEY);
  const beforeDeletedPreferenceReload = payloads.length;
  await page.reload();
  await expect(banner(page)).toBeVisible();
  await settle(page);
  expect(payloads).toHaveLength(beforeDeletedPreferenceReload);
  expect(
    await page.evaluate(() =>
      [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) =>
        key.startsWith("ph_doroboty-anonymous-v2"),
      ),
    ),
  ).toEqual([]);
  expect(
    (await context.cookies()).filter((cookie) => cookie.name === "ph_doroboty-anonymous-v2"),
  ).toEqual([]);
});

for (const role of ["candidate", "employer"] as const) {
  test(`${role} workspace navigation captures icon and keyboard clicks after remembered consent`, async ({
    page,
  }) => {
    const state = initialState();
    state.activePersonId = state.people.find((person) => person.role === role)!.id;
    await page.addInitScript(
      ({ key, state, consentKey }) => {
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
        localStorage.setItem(
          consentKey,
          JSON.stringify({ version: 1, analytics: true, replay: true }),
        );
      },
      { key: STORAGE_KEY, state, consentKey: CONSENT_KEY },
    );
    const { payloads } = await intercept(page);
    await page.goto("/#/app");
    await expect
      .poll(() => events(payloads).some((event) => event.event === "$pageview"))
      .toBe(true);
    await page.waitForLoadState("networkidle");
    const nav = page.getByRole("navigation", { name: "Panel użytkownika" });
    const label = role === "candidate" ? "Profil" : "Moje oferty";
    await nav.getByRole("link", { name: label, exact: true }).locator("svg").click();
    await expect
      .poll(() =>
        events(payloads).some(
          (event) => event.event === "$autocapture" && event.properties.$el_text === label,
        ),
      )
      .toBe(true);
    await page.reload();
    await page.waitForLoadState("networkidle");
    const start = payloads.length;
    await nav.getByRole("link", { name: "Ustawienia", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect
      .poll(() =>
        events(payloads.slice(start)).some(
          (event) => event.event === "$autocapture" && event.properties.$el_text === "Ustawienia",
        ),
      )
      .toBe(true);
  });
}

test("first visit sends nothing, refusal persists, and no identifiers or SDK buffers exist before consent", async ({
  page,
  context,
}) => {
  const traffic = await intercept(page);
  await page.goto("/#/oferty");
  await expect(banner(page)).toBeVisible();
  await page.screenshot({ path: "artifacts/consent-desktop.png" });
  await expect(banner(page).getByRole("checkbox", { checked: false })).toHaveCount(2);
  await page.getByRole("link", { name: "Prywatność", exact: true }).click();
  await settle(page);
  expect(traffic.requests).toEqual([]);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith("ph_") || key.startsWith("__ph")),
    ),
  ).toEqual([]);
  expect((await context.cookies()).filter((cookie) => cookie.name.startsWith("ph_"))).toEqual([]);
  expect(
    await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .some((entry) => /module.full.no-external/.test(entry.name)),
    ),
  ).toBe(false);
  await banner(page).getByRole("button", { name: "Odrzuć opcjonalne" }).click();
  await expect(banner(page)).toHaveCount(0);
  await expect(page.locator("#main")).toBeFocused();
  await page.reload();
  await settle(page);
  await expect(banner(page)).toHaveCount(0);
  expect(traffic.requests).toEqual([]);
  await page
    .getByRole("navigation", { name: "Stopka" })
    .getByRole("link", { name: "Ustawienia prywatności", exact: true })
    .click();
  await expect(settings(page)).toBeVisible();
  await expect(settings(page).getByRole("checkbox", { checked: false })).toHaveCount(2);
  await page.evaluate((key) => localStorage.removeItem(key), CONSENT_KEY);
  await page.reload();
  await expect(banner(page)).toBeVisible();
});

for (const purpose of ["analytics", "replay"] as const) {
  test(`${purpose} consent is independent; withdrawal drops buffered/retry data and reenabling starts fresh`, async ({
    page,
  }) => {
    let fail = false;
    const { requests, payloads } = await intercept(page, () => fail);
    await page.goto("/#/app/settings");
    await banner(page)
      .getByRole("checkbox", {
        name: purpose === "analytics" ? "Analityka" : "Nagrywanie sesji",
        exact: true,
      })
      .check();
    await banner(page).getByRole("button", { name: "Zapisz wybór" }).click();
    await expect(banner(page)).toHaveCount(0);
    await expect
      .poll(
        async () => {
          await page.getByRole("heading", { name: "Ustawienia prototypu", exact: true }).click();
          return payloads.some((body) =>
            body.includes(purpose === "analytics" ? "$pageview" : "$snapshot"),
          );
        },
        { timeout: 20000 },
      )
      .toBe(true);
    const combined = payloads.join("\n");
    expect(combined).toContain('"environment":"preview"');
    expect(combined).not.toContain(purpose === "analytics" ? "$snapshot" : "$pageview");
    expect(combined).not.toContain(purpose === "analytics" ? "$snapshot" : "$autocapture");
    // Fail ingestion to create an SDK retry queue, then add a still-batched
    // interaction immediately before withdrawal.
    fail = true;
    const failedStart = payloads.length;
    await page.evaluate(() => {
      location.hash = "/oferty/retry-before-withdrawal";
    });
    await expect.poll(() => payloads.length, { timeout: 20000 }).toBeGreaterThan(failedStart);
    await page.evaluate(() => {
      location.hash = "/app/settings";
    });
    await expect(
      settings(page).getByRole("checkbox", {
        name: purpose === "analytics" ? "Analityka" : "Nagrywanie sesji",
        exact: true,
      }),
    ).toBeChecked();
    await settings(page)
      .getByRole("checkbox", {
        name: purpose === "analytics" ? "Analityka" : "Nagrywanie sesji",
        exact: true,
      })
      .uncheck();
    const before = requests.length;
    await page.evaluate(() => {
      document.body.insertAdjacentHTML("beforeend", '<p id="denied">DENIED_PERIOD_MARKER</p>');
      location.hash = "/oferty/denied-period";
    });
    await page.waitForTimeout(7000);
    expect(requests).toHaveLength(before);
    await page.evaluate(() => document.getElementById("denied")?.remove());
    await page.evaluate(() => {
      location.hash = "/app/settings";
    });
    fail = false;
    const payloadStart = payloads.length;
    await settings(page)
      .getByRole("checkbox", {
        name: purpose === "analytics" ? "Analityka" : "Nagrywanie sesji",
        exact: true,
      })
      .check();
    await expect
      .poll(
        async () => {
          await page.getByRole("heading", { name: "Ustawienia prototypu", exact: true }).click();
          return payloads.length;
        },
        { timeout: 20000 },
      )
      .toBeGreaterThan(payloadStart);
    await settle(page);
    const after = payloads.slice(payloadStart).join("\n");
    expect(after).not.toContain("DENIED_PERIOD_MARKER");
    expect(after).not.toContain("denied-period");
    expect(after).not.toContain("retry-before-withdrawal");
  });
}

test("settings synchronize across tabs, survive reload, and remain separate from scenario import/reset", async ({
  page,
  context,
}) => {
  const traffic = await intercept(page);
  await page.goto("/#/app/settings");
  const other = await context.newPage();
  const otherTraffic = await intercept(other);
  await other.goto("http://127.0.0.1:3107/#/app/settings");
  await banner(other).getByRole("checkbox", { name: "Analityka", exact: true }).focus();
  await banner(page).getByRole("button", { name: "Akceptuj wszystkie" }).click();
  await expect(banner(other)).toHaveCount(0);
  await expect(other.locator("#main")).toBeFocused();
  await page.reload();
  await expect(banner(page)).toHaveCount(0);
  await expect(settings(page).getByRole("checkbox", { checked: true })).toHaveCount(2);
  for (const name of ["Analityka", "Nagrywanie sesji"])
    await expect(settings(other).getByRole("checkbox", { name, exact: true })).toBeChecked();
  await expect
    .poll(
      async () => {
        await other.getByRole("heading", { name: "Ustawienia prototypu", exact: true }).click();
        return otherTraffic.payloads.some((body) => body.includes("$snapshot"));
      },
      {
        timeout: 20000,
      },
    )
    .toBe(true);
  await settings(other).getByRole("checkbox", { name: "Analityka", exact: true }).uncheck();
  await expect(
    settings(page).getByRole("checkbox", { name: "Analityka", exact: true }),
  ).not.toBeChecked();
  await expect(
    settings(page).getByRole("checkbox", { name: "Nagrywanie sesji", exact: true }),
  ).toBeChecked();
  await settings(other).getByRole("checkbox", { name: "Nagrywanie sesji", exact: true }).uncheck();
  await expect(
    settings(page).getByRole("checkbox", { name: "Nagrywanie sesji", exact: true }),
  ).not.toBeChecked();
  const counts = [traffic.requests.length, otherTraffic.requests.length];
  await settle(page);
  expect([traffic.requests.length, otherTraffic.requests.length]).toEqual(counts);
  const saved = await page.evaluate((key) => localStorage.getItem(key), CONSENT_KEY);
  await page.getByRole("button", { name: "Resetuj scenariusz" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Resetuj", exact: true }).click();
  await page.getByLabel("Importuj plik scenariusza").setInputFiles({
    name: "scenario.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(initialState())),
  });
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Importuj", exact: true })
    .click();
  expect(await page.evaluate((key) => localStorage.getItem(key), CONSENT_KEY)).toBe(saved);
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).not.toBeNull();
  await page.reload();
  await expect(banner(page)).toHaveCount(0);
  await expect(settings(page).getByRole("checkbox", { checked: false })).toHaveCount(2);
});

for (const signal of ["doNotTrack", "globalPrivacyControl"] as const) {
  test(`${signal} overrides saved consent and shows the effective state`, async ({ page }) => {
    await page.addInitScript(
      ({ signal, key }) => {
        Object.defineProperty(navigator, signal, { value: signal === "doNotTrack" ? "1" : true });
        localStorage.setItem(key, JSON.stringify({ version: 1, analytics: true, replay: true }));
        localStorage.setItem("ph_doroboty-anonymous-v2", JSON.stringify({ distinct_id: "old" }));
        sessionStorage.setItem("ph_doroboty-anonymous-v2_window_id", "old");
        document.cookie = "ph_doroboty-anonymous-v2=old; Path=/";
      },
      { signal, key: CONSENT_KEY },
    );
    const traffic = await intercept(page);
    await page.goto("/#/app/settings");
    await expect(settings(page).getByText(/blokuje zbieranie/)).toBeVisible();
    await expect(settings(page).getByRole("checkbox", { checked: false })).toHaveCount(2);
    for (const control of await settings(page).getByRole("checkbox").all())
      await expect(control).toBeDisabled();
    await settle(page);
    expect(traffic.requests).toEqual([]);
    expect(
      await page.evaluate(() =>
        [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) =>
          key.startsWith("ph_doroboty-anonymous-v2"),
        ),
      ),
    ).toEqual([]);
    expect(await page.evaluate(() => document.cookie.includes("ph_doroboty-anonymous-v2="))).toBe(
      false,
    );
  });
}

for (const width of [320, 390]) {
  test(`banner fits ${width}px, keeps refusal equally prominent, and supports keyboard without trapping focus`, async ({
    page,
  }) => {
    await intercept(page);
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/#/oferty");
    const region = banner(page);
    await expect(region).toBeVisible();
    await page.screenshot({ path: `artifacts/consent-mobile-${width}.png` });
    const audit = await new AxeBuilder({ page }).include(".consent-banner").analyze();
    expect(audit.violations).toEqual([]);
    const dimensions = await region.boundingBox();
    const app = await page.locator("[data-app-shell]").boundingBox();
    expect(app!.y + app!.height).toBeLessThanOrEqual(dimensions!.y);
    expect(dimensions!.width).toBeLessThanOrEqual(width - 16);
    expect(dimensions!.height).toBeLessThanOrEqual(315);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const reject = region.getByRole("button", { name: "Odrzuć opcjonalne" });
    await reject.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(
      region.getByRole("checkbox", { name: "Nagrywanie sesji", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Space");
    await expect(
      region.getByRole("checkbox", { name: "Nagrywanie sesji", exact: true }),
    ).toBeChecked();
    await reject.focus();
    await page.keyboard.press("Enter");
    await expect(region).toHaveCount(0);
    await expect(page.locator("#main")).toBeFocused();
  });
}

test("product events are gated without a preconsent queue, and replay retains private-content masking", async ({
  page,
}) => {
  const state = initialState();
  state.activePersonId = state.people.find((person) => person.role === "candidate")!.id;
  await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), {
    key: STORAGE_KEY,
    state,
  });
  const { requests, payloads } = await intercept(page);
  await page.goto("/#/app/profil");
  await page.getByLabel("Imię i nazwisko").fill("CONSENT_PRIVATE_NAME");
  await page.getByRole("button", { name: "Zapisz profil", exact: true }).click();
  expect(requests).toEqual([]);
  await banner(page).getByRole("checkbox", { name: "Nagrywanie sesji", exact: true }).check();
  await banner(page).getByRole("button", { name: "Zapisz wybór" }).click();
  await page.getByRole("button", { name: "Zapisz profil", exact: true }).click();
  await expect
    .poll(
      async () => {
        await page.getByRole("heading", { name: "Twój profil", exact: true }).click();
        return payloads.some((body) => body.includes("$snapshot"));
      },
      { timeout: 20000 },
    )
    .toBe(true);
  expect(payloads.join("\n")).not.toContain("profile_updated");
  expect(payloads.join("\n")).not.toContain("CONSENT_PRIVATE_NAME");
  await page.evaluate(() => {
    location.hash = "/app/settings";
  });
  await settings(page).getByRole("checkbox", { name: "Analityka", exact: true }).check();
  await page.evaluate(() => {
    location.hash = "/app/profil";
  });
  await page.getByRole("button", { name: "Zapisz profil", exact: true }).click();
  await expect
    .poll(() => payloads.filter((body) => body.includes("profile_updated")).length)
    .toBe(1);
});

test("unavailable consent storage fails closed and explains recovery", async ({ page }) => {
  await page.addInitScript((key) => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Unavailable", "QuotaExceededError");
      return setItem.call(this, name, value);
    };
  }, CONSENT_KEY);
  const { requests } = await intercept(page);
  await page.goto("/#/app/settings");
  await banner(page).getByRole("button", { name: "Akceptuj wszystkie" }).click();
  await expect(banner(page).getByRole("alert")).toContainText("Zbieranie jest wyłączone");
  await expect(settings(page).getByRole("checkbox", { checked: false })).toHaveCount(2);
  await settle(page);
  expect(requests).toEqual([]);
});

test("failed withdrawal stays off across focus refreshes and notifies another tab", async ({
  page,
  context,
}) => {
  const firstTraffic = await intercept(page);
  await page.goto("/#/app/settings");
  await banner(page).getByRole("button", { name: "Akceptuj wszystkie" }).click();
  await expect.poll(() => firstTraffic.payloads.length).toBeGreaterThan(0);
  const other = await context.newPage();
  const secondTraffic = await intercept(other);
  await other.goto("http://127.0.0.1:3107/#/app/settings");
  await expect(
    settings(other).getByRole("checkbox", { name: "Analityka", exact: true }),
  ).toBeChecked();
  await page.evaluate((key) => {
    const setItem = Storage.prototype.setItem;
    const removeItem = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Unavailable", "QuotaExceededError");
      return setItem.call(this, name, value);
    };
    Storage.prototype.removeItem = function (name) {
      if (name === key) throw new DOMException("Unavailable", "SecurityError");
      return removeItem.call(this, name);
    };
  }, CONSENT_KEY);
  await settings(page).getByRole("checkbox", { name: "Analityka", exact: true }).uncheck();
  await expect(settings(page).getByRole("alert")).toBeVisible();
  await expect(settings(other).getByRole("checkbox", { checked: false })).toHaveCount(2);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(settings(page).getByRole("checkbox", { checked: false })).toHaveCount(2);
  const counts = [firstTraffic.requests.length, secondTraffic.requests.length];
  await settle(page);
  expect([firstTraffic.requests.length, secondTraffic.requests.length]).toEqual(counts);
});

test("a failed in-flight request completing after withdrawal is never retried", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requests: string[] = [];
  let pending = false;
  await page.route("https://posthog.invalid/**", async (route) => {
    requests.push(route.request().url());
    if (route.request().method() === "POST") {
      pending = true;
      await held;
      await route.fulfill({ status: 503, body: "retry later" });
    } else {
      await route.fulfill({
        json: { autocapture_opt_out: false, sessionRecording: false, hasFeatureFlags: false },
      });
    }
  });
  await page.goto("/#/app/settings");
  await banner(page).getByRole("checkbox", { name: "Analityka", exact: true }).check();
  await banner(page).getByRole("button", { name: "Zapisz wybór" }).click();
  await expect.poll(() => pending).toBe(true);
  await settings(page).getByRole("checkbox", { name: "Analityka", exact: true }).uncheck();
  const before = requests.length;
  release!();
  await page.waitForTimeout(7000);
  expect(requests).toHaveLength(before);
});

// Real SDK lifecycle: an internal SPA navigation closes the previous view on
// the next $pageview; only document exit needs a separate $pageleave.
for (const width of [390, 1440]) {
  test(`scroll measurements survive hash navigation and pagehide at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const { payloads } = await intercept(page, () => false, true);
    await page.goto("/#/");
    await banner(page).getByRole("checkbox", { name: "Analityka", exact: true }).check();
    await banner(page).getByRole("button", { name: "Zapisz wybór" }).click();
    await expect.poll(() => events(payloads).filter((e) => e.event === "$pageview").length).toBe(1);
    const home = events(payloads).find((e) => e.event === "$pageview")!;
    expect(home.properties.$current_url).toBe("http://127.0.0.1:3107/");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await page.waitForTimeout(200);
    await page.getByRole("link", { name: "Wszystkie oferty", exact: true }).click();
    await expect.poll(() => events(payloads).filter((e) => e.event === "$pageview").length).toBe(2);
    const listing = events(payloads).filter((e) => e.event === "$pageview")[1];
    expect(listing.properties.$prev_pageview_id).toBe(home.properties.$pageview_id);
    expect(Number(listing.properties.$prev_pageview_max_content_percentage)).toBeGreaterThan(0.9);
    expect(Number(listing.properties.$prev_pageview_duration)).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await page.goBack();
    await expect.poll(() => events(payloads).filter((e) => e.event === "$pageview").length).toBe(3);
    const back = events(payloads).filter((e) => e.event === "$pageview")[2];
    expect(back.properties.$prev_pageview_id).toBe(listing.properties.$pageview_id);
    expect(Number(back.properties.$prev_pageview_max_scroll_percentage)).toBeLessThan(0.1);
    // Keep the document alive until the intercepted beacon is fulfilled.
    // This verifies the real SDK pagehide handler, not browser unload delivery.
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
    await expect
      .poll(() =>
        events(payloads).some(
          (e) =>
            e.event === "$pageleave" &&
            e.properties.$prev_pageview_id === back.properties.$pageview_id,
        ),
      )
      .toBe(true);
    expect(events(payloads).some((e) => e.event === "$snapshot")).toBe(false);
  });
}
