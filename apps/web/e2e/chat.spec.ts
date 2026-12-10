import { randomUUID } from "node:crypto";
import { type Browser, expect, type Page, test } from "@playwright/test";
import sharp from "sharp";
import {
  accountId,
  agreeLoan,
  axeViolations,
  befriend,
  collectBrowserProblems,
  postCommand,
  registerThroughApi,
  signInThroughApi,
  wayBack,
} from "./helpers";

/**
 * WP-43 in the browser: private chat as an ordinary messaging service kept
 * on the server (ADR-0012). Two friends write to each other, and every
 * device they sign in on has the whole conversation at once.
 */

test.describe.configure({ mode: "serial" });

const baseURL = () => test.info().project.use.baseURL!;

async function device(browser: Browser) {
  const context = await browser.newContext({ baseURL: baseURL() });
  const page = await context.newPage();
  return { context, page, problems: collectBrowserProblems(page) };
}

async function person(browser: Browser, name: string) {
  const opened = await device(browser);
  const email = await registerThroughApi(
    opened.context.request,
    undefined,
    name,
  );
  return { ...opened, email, id: await accountId(opened.context.request) };
}

/** The conversation's messages, apart from the list beside them. */
const messages = (page: Page) =>
  page.getByRole("region", { name: "Meldinger" });

/** Messages arrive with the next refresh; a reload asks at once. */
async function expectMessage(page: Page, text: string) {
  await expect(async () => {
    await page.reload();
    await expect(messages(page).getByText(text)).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 45_000 });
}

async function write(page: Page, text: string) {
  await page.getByLabel("Ny melding").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(messages(page).getByText(text)).toBeVisible();
}

test("two friends chat at once, and every device they sign in on has the whole conversation", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const anna = await person(browser, "Anna Berg");
  const bo = await person(browser, "Bo Dahl");
  await befriend(anna.context.request, bo.context.request);
  // Bo lends Anna his ladder, which has a picture.
  const loanId = await agreeLoan(
    bo.context.request,
    anna.context.request,
    "Stige",
  );
  const { objectId } = await (
    await bo.context.request.get(`/api/loans/${loanId}`)
  ).json();
  const upload = await bo.context.request.post(
    `/api/objects/${objectId}/images`,
    {
      data: await sharp({
        create: { width: 40, height: 30, channels: 3, background: "#4a7" },
      })
        .jpeg()
        .toBuffer(),
      headers: {
        "content-type": "image/jpeg",
        "Idempotency-Key": randomUUID(),
      },
    },
  );
  expect(upload.ok(), await upload.text()).toBe(true);
  const { imageId } = await upload.json();

  // Chat needs nothing turned on: Anna starts the conversation with her
  // friend and writes.
  await anna.page.goto("/samtaler");
  await expect(anna.page.getByText("Ingen samtaler ennå.")).toBeVisible();
  expect(await axeViolations(anna.page)).toEqual([]);
  await anna.page.getByRole("button", { name: "Start samtale" }).click();
  await expect(
    anna.page.getByRole("heading", { level: 1, name: "Bo Dahl" }),
  ).toBeVisible();
  const conversation = anna.page.url();
  // The loan between them shows its thing's picture (PS-OBJ-021).
  const between = anna.page.getByRole("region", { name: /Lån mellom dere/ });
  await expect(
    between.getByRole("link", { name: /Stige/ }).locator("img"),
  ).toHaveAttribute("src", `/api/loans/${loanId}/images/${imageId}`);
  await write(anna.page, "Hei Bo, kan jeg låne stigen?");
  expect(await axeViolations(anna.page)).toEqual([]);

  // Bo sees it as new in his list, opens it and answers.
  await bo.page.goto("/samtaler");
  const row = bo.page.getByRole("link", { name: /Anna Berg/ });
  await expect(row).toContainText("Hei Bo, kan jeg låne stigen?");
  await expect(row).toContainText("Ny melding");
  await row.click();
  await expect(bo.page).toHaveURL(conversation);
  await expect(
    messages(bo.page).getByText("Hei Bo, kan jeg låne stigen?"),
  ).toBeVisible();
  await write(bo.page, "Ja, den står i boden.");
  // Anna's open conversation gets the answer without a reload.
  await expect(
    messages(anna.page).getByText("Ja, den står i boden."),
  ).toBeVisible({ timeout: 30_000 });
  // Once read, it is no longer new.
  await bo.page.goto("/samtaler");
  await expect(bo.page.getByRole("link", { name: /Anna Berg/ })).toContainText(
    "Du: Ja, den står i boden.",
  );
  await expect(
    bo.page.getByRole("link", { name: /Anna Berg/ }),
  ).not.toContainText("Ny melding");

  // «Åpne chat» on a friend's page opens the conversation they have.
  await bo.page.goto(`/personer/${anna.id}`);
  await bo.page.getByRole("link", { name: "Åpne chat" }).click();
  await expect(bo.page).toHaveURL(conversation);

  // Bo mutes the conversation for himself, and chooses e-mail about new
  // messages under «Varslingsvalg» (PS-COM-018).
  await bo.page.getByRole("link", { name: "Om samtalen" }).click();
  await expect(
    bo.page.getByRole("heading", { level: 1, name: "Om samtalen" }),
  ).toBeVisible();
  expect(await axeViolations(bo.page)).toEqual([]);
  await bo.page.getByRole("button", { name: "Demp samtalen" }).click();
  const unmute = bo.page.getByRole("button", { name: "Slå på varsler igjen" });
  await expect(unmute).toBeVisible();
  await bo.page.reload();
  await expect(unmute).toBeVisible();
  await bo.page.goto("/konto/varslingsvalg");
  const chatChoices = bo.page.getByRole("group", { name: "Privat chat" });
  await expect(chatChoices.getByLabel("Nye meldinger i appen")).toBeChecked();
  const email = chatChoices.getByLabel("Nye meldinger på e-post");
  await expect(email).not.toBeChecked();
  // The box is ticked before the choice is saved; reload only after that.
  const saved = bo.page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/notifications/preferences") &&
      response.ok(),
  );
  await email.check();
  await saved;
  await bo.page.reload();
  await expect(email).toBeChecked();

  // Anna signs in on a laptop: the whole conversation is there at once,
  // and what she writes there reaches Bo and her phone.
  const laptop = await device(browser);
  await signInThroughApi(laptop.context.request, anna.email);
  await laptop.page.goto(conversation);
  await expect(
    messages(laptop.page).getByText("Hei Bo, kan jeg låne stigen?"),
  ).toBeVisible();
  await expect(
    messages(laptop.page).getByText("Ja, den står i boden."),
  ).toBeVisible();
  await write(laptop.page, "Takk! Jeg henter den i kveld.");
  await bo.page.goto(conversation);
  await expectMessage(bo.page, "Takk! Jeg henter den i kveld.");
  await expect(
    messages(anna.page).getByText("Takk! Jeg henter den i kveld."),
  ).toBeVisible({ timeout: 30_000 });

  for (const someone of [anna, bo, laptop]) {
    expect(someone.problems).toEqual([]);
    await someone.context.close();
  }
});

test("a message that could not be sent says so, and is sent once when tried again", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const cia = await person(browser, "Cia Dahl");
  const dag = await person(browser, "Dag Eng");
  await befriend(cia.context.request, dag.context.request);

  await cia.page.goto("/samtaler");
  await cia.page.getByRole("button", { name: "Start samtale" }).click();
  await expect(cia.page).toHaveURL(/\/samtaler\/[0-9a-f-]+$/);
  const conversation = cia.page.url();

  // The connection drops as she sends: the message stays, marked as not
  // sent, until she tries again.
  const sending = "**/api/chat/conversations/*/messages";
  await cia.page.route(sending, (route) =>
    route.request().method() === "POST" ? route.abort() : route.fallback(),
  );
  await cia.page.getByLabel("Ny melding").fill("Er du hjemme i kveld?");
  await cia.page.getByRole("button", { name: "Send" }).click();
  const unsent = messages(cia.page).getByText("Ikke sendt");
  await expect(unsent).toBeVisible();
  await cia.page.unroute(sending);
  await messages(cia.page).getByRole("button", { name: "Prøv igjen" }).click();
  await expect(unsent).toHaveCount(0);
  await expect(messages(cia.page).getByText("Sender …")).toHaveCount(0);

  await dag.page.goto(conversation);
  await expect(
    messages(dag.page).getByText("Er du hjemme i kveld?"),
  ).toHaveCount(1);

  // Network errors the test made itself.
  expect(
    cia.problems.filter((problem) => !problem.includes("net::ERR_FAILED")),
  ).toEqual([]);
  expect(dag.problems).toEqual([]);
  await cia.context.close();
  await dag.context.close();
});

test("the encrypted chat a browser kept before is deleted from it (ADR-0012)", async ({
  browser,
}) => {
  const eli = await person(browser, "Eli Fjell");
  const { page } = eli;
  const name = `lanbort-chat-${eli.id}`;
  await page.goto("/samtaler");
  await page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const opened = indexedDB.open(name, 1);
        opened.onupgradeneeded = () =>
          opened.result.createObjectStore("messages");
        opened.onsuccess = () => {
          opened.result.close();
          resolve();
        };
        opened.onerror = () => reject(opened.error);
      }),
    name,
  );
  await page.reload();
  await expect(async () => {
    const names = await page.evaluate(async () =>
      (await indexedDB.databases()).map((database) => database.name),
    );
    expect(names).not.toContain(name);
  }).toPass({ timeout: 10_000 });
  await eli.context.close();
});

test("a loan's page leads to the parties' conversation, or offers to start it (KF5 F2–F3)", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const anna = await person(browser, "Gro Hauge");
  const bo = await person(browser, "Ivar Lund");
  await befriend(anna.context.request, bo.context.request);
  const loanId = await agreeLoan(
    anna.context.request,
    bo.context.request,
    "Sag",
  );
  const drillId = await agreeLoan(
    anna.context.request,
    bo.context.request,
    "Drill",
  );

  await bo.page.goto(`/lan/${loanId}`);
  const lender = bo.page.getByRole("region", { name: "Ansvarlig utlåner" });
  await lender.getByRole("link", { name: "Skriv til Gro Hauge" }).click();
  await bo.page
    .getByRole("button", { name: "Start samtalen", exact: true })
    .click();
  await expect(bo.page).toHaveURL(/\/samtaler\/[0-9a-f-]+$/);
  const conversation = bo.page.url();

  // Once it exists, both parties' pages of the loan lead to it. The loan it
  // was opened from is first among theirs, and the way back leads to it
  // (UX-IA-014).
  for (const { id, title } of [
    { id: loanId, title: "Sag" },
    { id: drillId, title: "Drill" },
  ]) {
    await bo.page.goto(`/lan/${id}`);
    await lender
      .getByRole("link", { name: "Gå til samtalen med Gro Hauge" })
      .click();
    await expect(bo.page).toHaveURL(conversation);
    await expect(
      bo.page
        .getByRole("region", { name: /Lån mellom dere/ })
        .getByRole("link")
        .first(),
    ).toContainText(title);
    await expect(wayBack(bo.page).filter({ hasText: title })).toHaveAttribute(
      "href",
      `/lan/${id}`,
    );
  }
  await anna.page.goto(`/lan/${loanId}`);
  await expect(
    anna.page
      .getByRole("region", { name: "Låntaker" })
      .getByRole("link", { name: "Gå til samtalen med Ivar Lund" }),
  ).toBeVisible();

  for (const someone of [anna, bo]) {
    expect(someone.problems).toEqual([]);
    await someone.context.close();
  }
});

test("after a block, a loan's parties write about the loan only, in short messages", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const anna = await person(browser, "Frida Holm");
  const bo = await person(browser, "Geir Isak");
  await befriend(anna.context.request, bo.context.request);
  const loanId = await agreeLoan(
    anna.context.request,
    bo.context.request,
    "Tilhenger",
  );
  await postCommand(bo.context.request, "/api/social/blocks", {
    userId: anna.id,
  });

  // The loan's page offers the conversation that the block left open.
  await bo.page.goto(`/lan/${loanId}`);
  const logistics = bo.page.getByRole("region", { name: "Samtale om lånet" });
  await expect(logistics).toContainText("kun for å avslutte lånet");
  await logistics.getByRole("button", { name: "Skriv om lånet" }).click();
  await expect(
    bo.page.getByRole("heading", { level: 1, name: "Frida Holm" }),
  ).toBeVisible();
  await expect(bo.page.getByText("Bare for å avslutte lånet")).toBeVisible();

  // Only what fits one short message can be sent.
  const composer = bo.page.getByLabel("Ny melding");
  await composer.fill("x".repeat(1_000));
  await expect(
    bo.page.getByRole("alert").filter({ hasText: "Meldingen er for lang" }),
  ).toBeVisible();
  await composer.fill("Jeg leverer tilhengeren kl. 18.");
  await expect(bo.page.getByText("Meldingen er for lang")).toHaveCount(0);
  await bo.page.getByRole("button", { name: "Send" }).click();
  await expect(
    messages(bo.page).getByText("Jeg leverer tilhengeren kl. 18."),
  ).toBeVisible();
  await expect(messages(bo.page).getByText("Sender …")).toHaveCount(0);

  // Frida finds it marked as about the loan, from her page of the loan.
  await anna.page.goto(`/lan/${loanId}`);
  await anna.page
    .getByRole("region", { name: "Samtale om lånet" })
    .getByRole("link", { name: "Gå til samtalen om lånet" })
    .click();
  // The reload in expectMessage must not race the navigation it follows.
  await expect(anna.page).toHaveURL(/\/samtaler\/[0-9a-f-]+$/);
  await expectMessage(anna.page, "Jeg leverer tilhengeren kl. 18.");
  await anna.page.goto("/samtaler");
  await expect(anna.page.getByText("Lånelogistikk · Tilhenger")).toBeVisible();

  for (const someone of [anna, bo]) {
    expect(someone.problems).toEqual([]);
    await someone.context.close();
  }
});
