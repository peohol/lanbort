import { expect, type Page, test } from "@playwright/test";
import { appVersionHeader } from "@lanbort/contracts";
import { newEmail, registerThroughApi } from "./helpers";

/**
 * A tab opened before a release, talking to the server after it (#269,
 * PS-NFR-006, UX-P22). The tab is this build; the server after the release
 * is simulated by answering with another version.
 */
const notice = (page: Page) => page.locator(".app-updated");

/**
 * Comes back to the tab after more than the while that makes it ask, until
 * the notice shows: the page may still be getting ready to listen.
 */
async function comeBackAfterAWhile(page: Page) {
  await expect(async () => {
    await page.clock.fastForward("11:00");
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(notice(page)).toBeVisible({ timeout: 1_000 });
  }).toPass();
}

async function newerVersion(page: Page) {
  const response = await page.request.get("/api/health");
  const own = response.headers()[appVersionHeader.toLowerCase()];

  expect(own).toBeTruthy();
  return `${own}-ny`;
}

test("a field the newer API no longer takes is said as an update, and nothing filled in is lost", async ({
  page,
}) => {
  const version = await newerVersion(page);
  // The older tab still sends a field the newer API has dropped; the real
  // server refuses it as it would, and answers as the newer version.
  await page.route("**/api/auth/email-code", async (route) => {
    const response = await route.fetch({
      postData: { ...route.request().postDataJSON(), dropped: true },
    });
    await route.fulfill({
      response,
      headers: { ...response.headers(), [appVersionHeader]: version },
    });
  });

  const email = newEmail();
  await page.goto("/logg-inn");
  await page.getByLabel("E-postadresse").fill(email);
  await page.getByRole("button", { name: "Send kode" }).click();

  await expect(
    page.getByRole("alert").filter({ hasText: "oppdatert" }),
  ).toHaveText(
    "Lånbort er oppdatert siden du åpnet siden, så dette gikk ikke. Last inn siden på nytt, og prøv igjen.",
  );
  await expect(page.getByLabel("E-postadresse")).toHaveValue(email);
  await expect(page.getByLabel("E-postadresse")).not.toHaveAttribute(
    "aria-invalid",
  );
  await expect(notice(page)).toContainText("Lånbort er oppdatert.");

  // Loading the page again gives the version the server runs.
  await page.unrouteAll();
  await notice(page).getByRole("button", { name: "Last inn på nytt" }).click();
  await expect(page.getByLabel("E-postadresse")).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await page.getByLabel("E-postadresse").fill(email);
  await page.getByRole("button", { name: "Send kode" }).click();
  await expect(page.getByLabel("Kode fra e-posten")).toBeFocused();
});

test("a tab that comes back after a while learns of an update before anything is sent", async ({
  page,
}) => {
  const version = await newerVersion(page);
  await page.clock.install();
  await page.goto("/logg-inn");
  await page.route("**/api/health", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), [appVersionHeader]: version },
    });
  });

  // Coming back at once asks nothing; after a while away, it asks.
  const comeBack = () =>
    page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await comeBack();
  await expect(notice(page)).toHaveCount(0);

  await comeBackAfterAWhile(page);
  await expect(notice(page)).toContainText("Lånbort er oppdatert.");
  await expect(page.locator("[aria-live=polite]")).toHaveText(
    "Lånbort er oppdatert. Last inn siden på nytt når det passer, så får du den nye versjonen.",
  );
});

/**
 * #268: loading the page again from the notice is like any other, so what
 * the user filled in is kept in the tab's draft and comes back.
 */
test("loading again from the notice keeps a form's draft", async ({ page }) => {
  const version = await newerVersion(page);
  await registerThroughApi(page.request);
  await page.clock.install();
  await page.goto("/miljoer/ny");
  await page.getByLabel("Navn").fill("Vestbyen bibliotek");
  await page.route("**/api/health", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), [appVersionHeader]: version },
    });
  });
  await comeBackAfterAWhile(page);

  await page.unrouteAll();
  await page.clock.resume();
  await notice(page).getByRole("button", { name: "Last inn på nytt" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByLabel("Navn")).toHaveValue("Vestbyen bibliotek");
});

/**
 * UX-A11Y-007: what stands above the app stays in view with the app's bar
 * only while both fit in a quarter of the screen, and the areas at the
 * side of a wide screen stay under it; otherwise it scrolls away.
 */
test("what stands above the app keeps the bar and the areas under it, and scrolls away when too tall", async ({
  page,
}) => {
  const version = await newerVersion(page);
  await registerThroughApi(page.request);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.clock.install();
  await page.goto("/");
  await page.route("**/api/health", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), [appVersionHeader]: version },
    });
  });
  await comeBackAfterAWhile(page);
  await page.clock.resume();

  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-bar", "pinned");
  await page.evaluate(() => {
    document.querySelector("main")!.style.paddingBottom = "200vh";
    window.scrollTo(0, 600);
  });
  const notices = (await page.locator(".app-notices").boundingBox())!;
  const firstArea = (await page
    .locator(".main-navigation a")
    .first()
    .boundingBox())!;
  const header = (await page.locator(".app-header").boundingBox())!;
  expect(notices.y).toBe(0);
  expect(firstArea.y).toBeGreaterThanOrEqual(notices.height);
  expect(header.y).toBeGreaterThanOrEqual(notices.height - 1);

  // With large text on a phone, the bar and the notice together would take
  // too much of the screen: neither stays.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await expect(root).not.toHaveAttribute("data-bar");
  await page.evaluate(() => window.scrollTo(0, 600));
  expect((await page.locator(".app-notices").boundingBox())!.y).toBeLessThan(0);
});
