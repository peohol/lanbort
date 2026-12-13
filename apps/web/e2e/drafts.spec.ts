import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  befriend,
  collectBrowserProblems,
  enterEmailCode,
  postCommand,
  registerThroughApi,
  today,
  uniqueWord,
} from "./helpers";

/**
 * #268 (PS-NFR-006, UX-P22): what the user has written but not sent stays
 * through going elsewhere and back, reloading and signing in again, and is
 * gone once it is sent or the user signs out. Something sent without an
 * answer is sent again with the same key, so it happens only once.
 */

const baseURL = () => test.info().project.use.baseURL!;

async function person(browser: Browser, name: string) {
  const context = await browser.newContext({ baseURL: baseURL() });
  const page = await context.newPage();
  const email = await registerThroughApi(context.request, undefined, name);
  return { context, page, email, problems: collectBrowserProblems(page) };
}

async function signOut(page: Page) {
  await page.getByRole("link", { name: /^Konto og innstillinger/ }).click();
  await page.getByRole("button", { name: "Logg ut" }).click();
  await expect(
    page.getByRole("link", { name: "Logg inn eller opprett konto" }),
  ).toBeVisible();
}

test("a loan request being written survives leaving, reloading and signing in again", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const anna = await person(browser, "Anna Berg");
  const word = uniqueWord();
  const { environmentId } = await (
    await postCommand(anna.context.request, "/api/environments", {
      name: `Gården ${word}`,
      type: "open",
    })
  ).json();
  const { objectId } = await (
    await postCommand(anna.context.request, "/api/objects", {
      title: `Stige ${word}`,
      categoryId: "annet",
      description: "Aluminiumsstige, 4 meter.",
      availability: [{ start: today(), end: null }],
    })
  ).json();
  await postCommand(
    anna.context.request,
    `/api/objects/${objectId}/publications`,
    { environmentId },
  );

  const bo = await person(browser, "Bo Dahl");
  await postCommand(bo.context.request, "/api/environments/membership/join", {
    environmentId,
    answers: [],
  });
  const form = `/ting/${objectId}/lan?miljo=${environmentId}`;
  const message = "Kan jeg hente den på lørdag?";
  const reviewing = bo.page.getByRole("heading", {
    level: 1,
    name: "Se over og send",
  });
  await bo.page.goto(form);
  await bo.page.getByLabel("Så snart som mulig").check();
  await bo.page.getByLabel("Varighet").check();
  await bo.page.getByLabel("Antall dager").fill("3");
  await bo.page.getByRole("button", { name: "Videre" }).click();
  await bo.page.getByLabel(/^Melding til/).fill(message);

  // Elsewhere and back: where the user was, with what they wrote.
  await bo.page.goto(`/ting/${objectId}?miljo=${environmentId}`);
  await bo.page.goto(form);
  await expect(reviewing).toBeVisible();
  await expect(bo.page.getByLabel(/^Melding til/)).toHaveValue(message);
  await expect(
    bo.page.getByRole("region", { name: "Forespørselen" }),
  ).toContainText("Så snart som mulig i 3 dager");

  // Reloaded.
  await bo.page.reload();
  await expect(bo.page.getByLabel(/^Melding til/)).toHaveValue(message);

  // Signed out by the session ending: signing in again leads back to it.
  await bo.context.clearCookies();
  await bo.page.reload();
  await expect(bo.page).toHaveURL(/\/logg-inn/);
  await enterEmailCode(bo.page, bo.email);
  await expect(reviewing).toBeVisible();
  await expect(bo.page.getByLabel(/^Melding til/)).toHaveValue(message);

  // Once sent, it is gone: the next request starts afresh.
  await bo.page.getByRole("button", { name: /^Send forespørsel/ }).click();
  await expect(bo.page).toHaveURL(/\/lan\/foresporsel\//);
  await bo.page.goto(form);
  await expect(
    bo.page.getByRole("heading", { level: 1, name: /Når vil du låne/ }),
  ).toBeVisible();
  await expect(bo.page.getByLabel("Antall dager")).toHaveCount(0);

  expect(bo.problems).toEqual([]);
});

test("a message being written stays until it is sent, one sent without an answer arrives once, and signing out forgets what is left", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const anna = await person(browser, "Anna Berg");
  const bo = await person(browser, "Bo Dahl");
  await befriend(anna.context.request, bo.context.request);
  await anna.page.goto("/samtaler");
  await anna.page.getByRole("button", { name: "Start samtale" }).click();
  await expect(
    anna.page.getByRole("heading", { level: 1, name: "Bo Dahl" }),
  ).toBeVisible();
  const conversation = anna.page.url();
  const field = anna.page.getByLabel("Ny melding");
  const messages = anna.page.getByRole("region", { name: "Meldinger" });

  // Half written, then elsewhere and back, and reloaded.
  await field.fill("Hei Bo, kan jeg");
  await anna.page.goto("/");
  await anna.page.goto(conversation);
  await expect(field).toHaveValue("Hei Bo, kan jeg");
  await anna.page.reload();
  await expect(field).toHaveValue("Hei Bo, kan jeg");

  // Two messages go without an answer: the first reached Lånbort and its
  // answer was lost, the second never got there. Neither is known to be
  // sent. Shown again, both are sent with their own keys: the first is not
  // sent twice, and the second arrives.
  const arrived = "Hei Bo, kan jeg låne stigen?";
  const lost = "Jeg kan hente den i morgen.";
  await anna.page.route("**/messages", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    if (route.request().postDataJSON()?.text === arrived) await route.fetch();
    await route.abort("connectionreset");
  });
  for (const text of [arrived, lost]) {
    await field.fill(text);
    await anna.page.getByRole("button", { name: "Send" }).click();
    await expect(messages.getByText(text)).toBeVisible();
  }
  await expect(messages.getByText("Ikke sendt")).toHaveCount(2);
  await expect(field).toHaveValue("");
  await anna.page.unrouteAll({ behavior: "wait" });
  await expect(async () => {
    await anna.page.reload();
    await expect(messages.getByText(lost)).toHaveCount(1, { timeout: 3_000 });
    await expect(messages.getByText(arrived)).toHaveCount(1);
    await expect(messages.getByText("Ikke sendt")).toHaveCount(0);
    await expect(messages.getByText("Sender …")).toHaveCount(0);
  }).toPass({ timeout: 30_000 });
  await expect(field).toHaveValue("");

  // Something half written is forgotten when the user signs out.
  await field.fill("Glemte å si");
  await signOut(anna.page);
  await anna.page.goto("/logg-inn");
  await enterEmailCode(anna.page, anna.email);
  await expect(anna.page.getByRole("heading", { level: 1 })).toHaveText("Hjem");
  await anna.page.goto(conversation);
  await expect(messages.getByText(lost)).toBeVisible();
  await expect(field).toHaveValue("");

  // Only the answer cut off on purpose.
  expect(
    anna.problems.filter((problem) => !/ERR_CONNECTION_RESET/.test(problem)),
  ).toEqual([]);
});

test("a kept edit of a thing still shows what someone else saved since, before saving over it", async ({
  browser,
}) => {
  const anna = await person(browser, "Anna Berg");
  const { objectId } = await (
    await postCommand(anna.context.request, "/api/objects", {
      title: "Stige",
      categoryId: "verktoy",
      description: "Aluminiumsstige, 4 meter.",
      availability: [{ start: today(), end: null }],
    })
  ).json();
  const page = anna.page;
  await page.goto(`/ting/${objectId}/rediger`);
  await page.getByLabel("Beskrivelse").fill("Aluminiumsstige, 3 meter.");

  // Meanwhile, the same field is saved elsewhere.
  const { version } = await (
    await anna.context.request.get(`/api/objects/${objectId}`)
  ).json();
  const other = await anna.context.request.patch(`/api/objects/${objectId}`, {
    data: { expectedVersion: version, description: "Teleskopstige." },
    headers: { "Idempotency-Key": crypto.randomUUID() },
  });
  expect(other.ok()).toBe(true);

  // Shown again, the kept change is there, and saving it asks first.
  await page.reload();
  await expect(page.getByLabel("Beskrivelse")).toHaveValue(
    "Aluminiumsstige, 3 meter.",
  );
  await page.getByRole("button", { name: "Videre" }).click();
  await page.getByRole("button", { name: "Videre" }).click();
  await page.getByRole("button", { name: "Lagre endringene" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Noen andre har lagret tingen" }),
  ).toContainText("Teleskopstige.");
  expect(
    await (await anna.context.request.get(`/api/objects/${objectId}`)).json(),
  ).toMatchObject({ description: "Teleskopstige." });
});

test("a thing's places stay as the user left them, also one they chose away", async ({
  browser,
}) => {
  const anna = await person(browser, "Anna Berg");
  const { environmentId } = await (
    await postCommand(anna.context.request, "/api/environments", {
      name: `Gården ${uniqueWord()}`,
      type: "open",
    })
  ).json();
  const page = anna.page;
  await page.goto(`/ting/ny?miljo=${environmentId}`);
  await page.getByLabel("Navn").fill("Sag");
  await page.getByLabel("Kategori").selectOption({ label: "Verktøy" });
  await page.getByLabel("Beskrivelse").fill("Fintannet håndsag.");
  await page.getByRole("button", { name: "Videre" }).click();
  await page.getByRole("button", { name: "Videre" }).click();
  const place = page.getByRole("checkbox", { name: /Gården/ });
  await expect(place).toBeChecked();
  await place.uncheck();

  await page.reload();
  await expect(
    page.getByRole("checkbox", { name: /Gården/ }),
  ).not.toBeChecked();
  await expect(page.getByLabel("Navn")).toHaveCount(0);
  await page.getByRole("button", { name: "Videre" }).click();
  await expect(
    page.getByRole("button", { name: "Lagre uten å publisere" }),
  ).toBeVisible();
});
