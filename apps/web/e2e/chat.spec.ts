import { randomUUID } from "node:crypto";
import {
  type Browser,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { readEmailCode } from "@lanbort/auth/testing";
import sharp from "sharp";
import {
  accountId,
  agreeLoan,
  axeViolations,
  collectBrowserProblems,
  postCommand,
  registerThroughApi,
  signInThroughApi,
  wayBack,
} from "./helpers";

/**
 * WP-43 in the browser: private chat encrypted on the device (ADR-0010).
 * Two friends turn chat on, write to each other, and one of them links a
 * second device with the code it shows. The server only ever relays
 * ciphertext; what the pages show was decrypted in the browser.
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

/**
 * Turns chat on after confirming the notice (PS-COM-023), and says «Ikke
 * nå» to the recovery key (R1).
 */
async function turnOnChat(page: Page) {
  await page.goto("/samtaler");
  const turnOn = page.getByRole("button", { name: "Slå på privat chat" });
  await expect(turnOn).toBeDisabled();
  await page.getByLabel("Jeg har lest og forstått dette").check();
  await turnOn.click();
  await expect(
    page.getByRole("heading", { name: "Lag en gjenopprettingsnøkkel" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ikke nå" }).click();
  await expect(
    page.getByRole("heading", { name: "Dine samtaler" }),
  ).toBeVisible();
}

/**
 * The problems apart from those the test expects: a message encrypted
 * before a device joined is refused and sent again under the group's new
 * keys, and the tablet's failed fetches; the browser logs both.
 */
const unexpected = (problems: readonly string[]) =>
  problems.filter(
    (problem) =>
      !/(409 \(Conflict\)|503 \(Service Unavailable\))/.test(problem),
  );

/** The conversation's messages, apart from the list beside them. */
const messages = (page: Page) =>
  page.getByRole("region", { name: "Meldinger" });

/** Messages arrive with the next sync; a reload asks at once. */
async function expectMessage(page: Page, text: string) {
  await expect(async () => {
    await page.reload();
    await expect(messages(page).getByText(text)).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 45_000 });
}

test("two friends chat end to end, and a new device is linked with its code", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const anna = await person(browser, "Anna Berg");
  const bo = await person(browser, "Bo Dahl");
  await postCommand(anna.context.request, "/api/social/friend-requests", {
    userId: bo.id,
  });
  await postCommand(bo.context.request, "/api/social/friend-requests/accept", {
    userId: anna.id,
  });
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

  await turnOnChat(anna.page);
  await turnOnChat(bo.page);

  // Anna starts the conversation with her friend and writes.
  await anna.page.reload();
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
  await anna.page.getByLabel("Ny melding").fill("Hei Bo, kan jeg låne stigen?");
  await anna.page.getByRole("button", { name: "Send" }).click();
  await expect(
    messages(anna.page).getByText("Hei Bo, kan jeg låne stigen?"),
  ).toBeVisible();

  // Bo reads it on his device and answers.
  await bo.page.goto("/samtaler");
  await bo.page.getByRole("link", { name: "Anna Berg" }).click();
  await expect(bo.page).toHaveURL(conversation);
  await expectMessage(bo.page, "Hei Bo, kan jeg låne stigen?");
  await bo.page.getByLabel("Ny melding").fill("Ja, den står i boden.");
  await bo.page.getByRole("button", { name: "Send" }).click();
  await expectMessage(anna.page, "Ja, den står i boden.");

  // «Åpne chat» on a friend's page opens the conversation they have.
  await bo.page.goto(`/personer/${anna.id}`);
  await bo.page.getByRole("link", { name: "Åpne chat" }).click();
  await expect(bo.page).toHaveURL(conversation);

  expect(await axeViolations(anna.page)).toEqual([]);

  // Both see the same security code, under «Om samtalen».
  const securityCode = async (page: Page) => {
    await page.getByRole("link", { name: "Om samtalen" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Om samtalen" }),
    ).toBeVisible();
    const code = await page
      .locator(".security-code")
      .getAttribute("aria-label");
    expect(await axeViolations(page)).toEqual([]);
    await page.goBack();
    return code;
  };
  expect(await securityCode(anna.page)).toBe(await securityCode(bo.page));

  // Bo mutes the conversation for himself, and chooses e-mail about new
  // messages under «Varslingsvalg» (PS-COM-018).
  await bo.page.getByRole("link", { name: "Om samtalen" }).click();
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
  await bo.page.goto(conversation);

  // Anna signs in on a second device: it needs her first device's approval.
  const laptop = await device(browser);
  await signInThroughApi(laptop.context.request, anna.email);
  await laptop.page.goto("/samtaler");
  await laptop.page
    .getByRole("link", { name: "Koble til denne enheten" })
    .click();
  // The page makes the code as soon as it opens (09).
  const code = (await laptop.page.locator("p.link-code").textContent())!;
  expect(await axeViolations(laptop.page)).toEqual([]);
  expect(code.replace(/\s/g, "").length).toBeGreaterThan(8);

  // Chat's devices are under Mine enheter in Konto.
  await anna.page.goto("/konto/enheter");
  await anna.page
    .getByRole("link", { name: "Enheter for privat chat" })
    .click();
  await expect(anna.page).toHaveURL(/\/konto\/enheter\/privat-chat$/);
  await expect(
    anna.page.getByRole("heading", { name: "Mine enheter" }),
  ).toBeVisible();
  expect(await axeViolations(anna.page)).toEqual([]);
  // The waiting device is the task on top (10); the camera is not used here.
  await anna.page.getByRole("link", { name: /^Skriv inn koden/ }).click();
  await expect(anna.page).toHaveURL(
    /\/konto\/enheter\/privat-chat\/koble\?kode$/,
  );
  await anna.page.getByLabel("Kode fra den nye enheten").fill(code);
  await anna.page.getByRole("button", { name: "Fortsett" }).click();
  await anna.page.getByRole("button", { name: "Godkjenn enheten" }).click();
  await expect(
    anna.page.getByText("Enheten er godkjent.").first(),
  ).toBeVisible();

  await expect(
    laptop.page.getByRole("heading", { name: "Dine samtaler" }),
  ).toBeVisible({ timeout: 20_000 });

  // Anna's phone adds the laptop to the conversation; Bo's next message
  // reaches both, but the laptop cannot read what was sent before.
  await anna.page.goto(conversation);
  await expect(anna.page.getByLabel("Ny melding")).toBeVisible();
  await expect(async () => {
    await laptop.page.goto(conversation);
    await expect(laptop.page.getByLabel("Ny melding")).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 45_000 });
  await expect(
    messages(laptop.page).getByText("Hei Bo, kan jeg låne stigen?"),
  ).toHaveCount(0);
  // It says when it was linked, and where the earlier messages are (13).
  const linkedNote = (page: Page) =>
    messages(page).getByText(
      /^Denne enheten ble koblet til .+\. Meldinger fra før finnes på enhetene som mottok dem\.$/,
    );
  await expect(linkedNote(laptop.page)).toBeVisible();
  await bo.page.getByLabel("Ny melding").fill("Hent den når du vil.");
  await bo.page.getByRole("button", { name: "Send" }).click();
  await expectMessage(laptop.page, "Hent den når du vil.");
  await expectMessage(anna.page, "Hent den når du vil.");

  // Anna names the laptop from her phone and says it is a PC; the laptop
  // shows the same, as the device in use there.
  await anna.page.goto("/konto/enheter/privat-chat");
  const laptopRow = anna.page
    .getByRole("listitem")
    .filter({ has: anna.page.getByRole("button", { name: "Fjern" }) });
  await expect(
    anna.page
      .getByRole("listitem")
      .filter({ hasText: "Denne enheten" })
      .getByRole("button", { name: "Fjern" }),
  ).toHaveCount(0);
  await laptopRow.getByRole("button", { name: "Endre" }).click();
  const edit = anna.page.getByRole("dialog", { name: "Endre enheten" });
  await edit.getByLabel("Navn").fill("Jobb-PC");
  await edit.getByLabel("PC", { exact: true }).check();
  expect(await axeViolations(anna.page)).toEqual([]);
  await edit.getByRole("button", { name: "Lagre" }).click();
  await expect(laptopRow.getByText("Jobb-PC", { exact: true })).toBeVisible();
  await laptop.page.goto("/konto/enheter/privat-chat");
  await expect(
    laptop.page
      .getByRole("listitem")
      .filter({ hasText: "Denne enheten" })
      .getByText("Jobb-PC", { exact: true }),
  ).toBeVisible();

  // Done with the laptop: closed first, so its next sync is not refused
  // while the test goes on.
  expect(unexpected(laptop.problems)).toEqual([]);
  await laptop.context.close();

  // Anna removes the laptop from her phone: it is shut out of chat.
  await anna.page.goto("/konto/enheter/privat-chat");
  await anna.page.getByRole("button", { name: "Fjern", exact: true }).click();
  const sheet = anna.page.getByRole("dialog");
  await expect(sheet.getByRole("heading")).toHaveText("Fjerne Jobb-PC?");
  expect(await axeViolations(anna.page)).toEqual([]);
  await sheet.getByRole("button", { name: "Fjern enheten" }).click();
  await expect(
    anna.page.getByText("er logget ut og kan ikke lese nye meldinger"),
  ).toBeVisible();
  await expect(
    anna.page.getByRole("button", { name: "Fjern", exact: true }),
  ).toHaveCount(0);

  // A tablet gets the history from Anna's phone, when she chooses it (12).
  const tablet = await device(browser);
  await signInThroughApi(tablet.context.request, anna.email);
  await tablet.page.goto("/samtaler/koble");
  const tabletCode = (await tablet.page.locator("p.link-code").textContent())!;
  await anna.page.goto("/konto/enheter/privat-chat/koble?kode");
  await anna.page.getByLabel("Kode fra den nye enheten").fill(tabletCode);
  await anna.page.getByRole("button", { name: "Fortsett" }).click();
  await expect(anna.page.getByLabel("Bare nye meldinger")).toBeChecked();
  await anna.page.getByLabel("Overfør meldingene herfra").check();
  expect(await axeViolations(anna.page)).toEqual([]);
  // The tablet's connection fails while it fetches them, and the page is
  // reloaded: the history is kept and fetched once it can be.
  const parts = "**/api/chat/archives/*/parts/*";
  await tablet.page.route(parts, (route) =>
    route.fulfill({ status: 503, body: "" }),
  );
  await anna.page.getByRole("button", { name: "Godkjenn enheten" }).click();
  await expect(
    anna.page.getByText("Meldingene herfra er sendt kryptert til den."),
  ).toBeVisible();
  await expect(tablet.page.getByText("Henter tidligere meldinger")).toBeVisible(
    { timeout: 20_000 },
  );
  await tablet.page.unroute(parts);
  await tablet.page.reload();
  await expect(
    tablet.page.getByText("Meldingene fra den andre enheten er hentet hit."),
  ).toBeVisible({ timeout: 20_000 });
  await tablet.page.goto(conversation);
  await expect(
    messages(tablet.page).getByText("Hei Bo, kan jeg låne stigen?"),
  ).toBeVisible();
  await expect(
    messages(tablet.page).getByText("Hent den når du vil."),
  ).toBeVisible();
  await expect(linkedNote(tablet.page)).toHaveCount(0);

  for (const someone of [anna, bo, tablet]) {
    expect(unexpected(someone.problems)).toEqual([]);
    await someone.context.close();
  }
});

test("the recovery key brings chat and its backed-up messages back when every device is lost", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const anna = await person(browser, "Hanne Moe");
  const bo = await person(browser, "Jon Vik");
  await postCommand(anna.context.request, "/api/social/friend-requests", {
    userId: bo.id,
  });
  await postCommand(bo.context.request, "/api/social/friend-requests/accept", {
    userId: anna.id,
  });
  await turnOnChat(anna.page);
  await turnOnChat(bo.page);

  // Without a key, Mine enheter says what is at stake (PS-COM-019).
  await anna.page.goto("/konto/enheter/privat-chat");
  await expect(
    anna.page.getByRole("heading", { name: "Ingen gjenopprettingsnøkkel" }),
  ).toBeVisible();

  await anna.page.goto("/samtaler");
  await anna.page.getByRole("button", { name: "Start samtale" }).click();
  await expect(
    anna.page.getByRole("heading", { level: 1, name: "Jon Vik" }),
  ).toBeVisible();
  const conversation = anna.page.url();
  await anna.page.getByLabel("Ny melding").fill("Har du en drill?");
  await anna.page.getByRole("button", { name: "Send" }).click();
  await bo.page.goto(conversation);
  await expectMessage(bo.page, "Har du en drill?");
  await bo.page.getByLabel("Ny melding").fill("Ja, en god en.");
  await bo.page.getByRole("button", { name: "Send" }).click();
  await expectMessage(anna.page, "Ja, en god en.");

  // She said «Ikke nå», and has now written with someone: one reminder.
  await anna.page.goto("/samtaler");
  const reminder = anna.page.getByRole("region", {
    name: "Ta vare på meldingene dine",
  });
  await expect(reminder).toBeVisible();
  expect(await axeViolations(anna.page)).toEqual([]);
  await reminder
    .getByRole("link", { name: "Lag gjenopprettingsnøkkel" })
    .click();
  await anna.page
    .getByRole("button", { name: "Lag gjenopprettingsnøkkel" })
    .click();

  // The key is shown once; «Ferdig» waits for the box (R2).
  const shown = anna.page.getByLabel(/^Gjenopprettingsnøkkel: /);
  const key = (await shown.getAttribute("aria-label"))!.replace(
    "Gjenopprettingsnøkkel: ",
    "",
  );
  expect(key.split(" ")).toHaveLength(13);
  expect(await axeViolations(anna.page)).toEqual([]);
  const done = anna.page.getByRole("button", { name: "Ferdig" });
  await expect(done).toBeDisabled();
  await anna.page
    .getByLabel("Jeg har skrevet ned eller lagret nøkkelen")
    .check();
  await done.click();
  await expect(
    anna.page.getByText("Gjenopprettingsnøkkelen er laget."),
  ).toBeVisible();
  await anna.page
    .getByRole("link", { name: "Tilbake til Mine enheter" })
    .click();
  await expect(anna.page.getByText("Lag en ny nøkkel")).toBeVisible();
  await anna.page.goto("/samtaler");
  await expect(reminder).toHaveCount(0);
  // The first backup follows the key; wait until the server has it.
  await expect(async () => {
    const devices = await (
      await anna.context.request.get("/api/chat/recovery")
    ).json();
    expect(devices.archive).not.toBeNull();
  }).toPass({ timeout: 20_000 });

  // Every device lost: a new one signs in and brings chat back (R3).
  const phone = await device(browser);
  await signInThroughApi(phone.context.request, anna.email);
  await phone.page.goto("/samtaler");
  await phone.page
    .getByRole("link", {
      name: "Mistet alle enhetene? Bruk gjenopprettingsnøkkelen",
    })
    .click();
  await expect(
    phone.page.getByRole("heading", { name: "Hent tilbake privat chat" }),
  ).toBeVisible();
  expect(await axeViolations(phone.page)).toEqual([]);
  const field = phone.page.getByLabel("Gjenopprettingsnøkkel");
  await field.fill(`${key.slice(0, -1)}${key.endsWith("0") ? "1" : "0"}`);
  await phone.page.getByRole("button", { name: "Hent tilbake" }).click();
  await expect(
    phone.page.getByText(
      "Nøkkelen stemmer ikke. Sjekk at alle 52 tegnene er riktige.",
    ),
  ).toBeVisible();
  // Spaces and small letters do not matter.
  await field.fill(key.toLowerCase());
  await phone.page.getByRole("button", { name: "Hent tilbake" }).click();
  await expect(
    phone.page.getByText(
      "Privat chat er hentet tilbake på denne enheten, med meldingene som var sikkerhetskopiert.",
    ),
  ).toBeVisible({ timeout: 20_000 });
  await phone.page.goto(conversation);
  await expect(
    messages(phone.page).getByText("Har du en drill?"),
  ).toBeVisible();
  await expect(messages(phone.page).getByText("Ja, en god en.")).toBeVisible();

  // The old device is shut out; Jon's device adds the restored one, and
  // his next message reaches it.
  await bo.page.goto(conversation);
  await expect(async () => {
    await phone.page.goto(conversation);
    await expect(phone.page.getByLabel("Ny melding")).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 45_000 });
  await bo.page.reload();
  await bo.page.getByLabel("Ny melding").fill("Hent den i morgen.");
  await bo.page.getByRole("button", { name: "Send" }).click();
  await expectMessage(phone.page, "Hent den i morgen.");
  const own = await (
    await phone.context.request.get("/api/chat/devices")
  ).json();
  expect(
    own.devices.filter((d: { revokedAt: string | null }) => !d.revokedAt),
  ).toHaveLength(1);

  for (const someone of [anna, bo, phone]) {
    await someone.context.close();
  }
});

test("a new key is used only once its code is kept, and asks again for each changed backup it ends (ADR-0010 §8)", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const phone = await person(browser, "Mona Lie");
  await turnOnChat(phone.page);
  const makeKey = async (page: Page) => {
    await page.goto("/konto/enheter/privat-chat/gjenopprettingsnokkel");
    await page
      .getByRole("button", { name: "Lag gjenopprettingsnøkkel" })
      .click();
  };
  /** The user says the shown key is kept: only then is it used. */
  const keep = async (page: Page) => {
    await expect(page.getByLabel(/^Gjenopprettingsnøkkel: /)).toBeVisible();
    await page.getByLabel("Jeg har skrevet ned eller lagret nøkkelen").check();
    await page.getByRole("button", { name: "Ferdig" }).click();
    await expect(
      page.getByText("Gjenopprettingsnøkkelen er laget."),
    ).toBeVisible();
  };
  const backup = async () =>
    (await phone.context.request.get("/api/chat/recovery")).json();
  await makeKey(phone.page);
  await keep(phone.page);
  await expect(async () => {
    expect((await backup()).archive).not.toBeNull();
  }).toPass({ timeout: 20_000 });

  // A laptop linked with new messages only cannot open that backup.
  const laptop = await device(browser);
  await signInThroughApi(laptop.context.request, phone.email);
  await laptop.page.goto("/samtaler/koble");
  const code = (await laptop.page.locator("p.link-code").textContent())!;
  await phone.page.goto("/konto/enheter/privat-chat/koble?kode");
  await phone.page.getByLabel("Kode fra den nye enheten").fill(code);
  await phone.page.getByRole("button", { name: "Fortsett" }).click();
  await phone.page.getByRole("button", { name: "Godkjenn enheten" }).click();
  await expect(
    laptop.page.getByRole("heading", { name: "Dine samtaler" }),
  ).toBeVisible({ timeout: 20_000 });

  // Making a key there asks first, and the user confirms.
  await makeKey(laptop.page);
  const confirmation = laptop.page.getByRole("region", {
    name: "Meldingene i sikkerhetskopien går tapt",
  });
  const understood = confirmation.getByLabel(
    "Jeg forstår at meldingene i sikkerhetskopien går tapt",
  );
  const anyway = confirmation.getByRole("button", {
    name: "Lag ny nøkkel likevel",
  });
  await expect(anyway).toBeDisabled();
  await understood.check();
  await expect(anyway).toBeEnabled();
  expect(await axeViolations(laptop.page)).toEqual([]);

  // Meanwhile the phone makes a new key. The backup stays as it is while
  // the code is shown, and changes once the user says it is kept.
  const before = (await backup()).backup;
  await makeKey(phone.page);
  await expect(phone.page.getByLabel(/^Gjenopprettingsnøkkel: /)).toBeVisible();
  expect((await backup()).backup).toBe(before);
  await keep(phone.page);
  expect((await backup()).backup).not.toBe(before);

  // The earlier confirmation does not hold for it: asked again, unticked.
  await anyway.click();
  await expect(understood).not.toBeChecked();
  await expect(anyway).toBeDisabled();
  await expect(
    confirmation.getByText(
      "Sikkerhetskopien ble endret på en annen enhet mens du laget nøkkelen.",
      { exact: false },
    ),
  ).toBeVisible();
  expect(await axeViolations(laptop.page)).toEqual([]);
  await understood.check();
  await anyway.click();
  await keep(laptop.page);

  // The first key looks for a backup to replace and finds none.
  expect(
    unexpected(phone.problems).filter(
      (problem) => !problem.includes("404 (Not Found)"),
    ),
  ).toEqual([]);
  expect(unexpected(laptop.problems)).toEqual([]);
  for (const someone of [phone, laptop]) await someone.context.close();
});

/** Two friends with chat on, in a conversation both have opened. */
async function friendsInConversation(browser: Browser) {
  const anna = await person(browser, "Anna Holm");
  const bo = await person(browser, "Bo Lund");
  await postCommand(anna.context.request, "/api/social/friend-requests", {
    userId: bo.id,
  });
  await postCommand(bo.context.request, "/api/social/friend-requests/accept", {
    userId: anna.id,
  });
  await turnOnChat(anna.page);
  await turnOnChat(bo.page);
  await anna.page.reload();
  await anna.page.getByRole("button", { name: "Start samtale" }).click();
  await expect(
    anna.page.getByRole("heading", { level: 1, name: "Bo Lund" }),
  ).toBeVisible();
  const conversation = anna.page.url();
  await anna.page.getByLabel("Ny melding").fill("Hei Bo");
  await anna.page.getByRole("button", { name: "Send" }).click();
  await bo.page.goto(conversation);
  await expectMessage(bo.page, "Hei Bo");
  return { anna, bo, conversation };
}

/** Starts private chat anew with a new account key (screen 18). */
async function resetChat(someone: { page: Page; email: string }) {
  const { page, email } = someone;
  await page.goto("/samtaler/tilbakestill");
  // Local Auth sends one code per address a second.
  await page.waitForTimeout(1_100);
  const since = new Date();
  await page.getByRole("button", { name: "Tilbakestill privat chat" }).click();
  await page
    .getByLabel("Kode fra e-posten")
    .fill(await readEmailCode(email, { since }));
  await page.getByRole("button", { name: "Tilbakestill privat chat" }).click();
  await page.waitForURL(/\/samtaler$/);
}

/**
 * From now on the page is told each conversation with one of `people` is
 * with someone else, named as given: in the conversation list, on its
 * page, and in its directory, with the same devices under a new account.
 */
async function nameInstead(page: Page, people: ReadonlyMap<string, string>) {
  const others = new Map(
    [...people].map(([userId, realName]) => [
      userId,
      { userId: randomUUID(), realName },
    ]),
  );
  const swap = <T extends { userId: string }>(each: T[]) =>
    each.map((p) => ({ ...p, ...others.get(p.userId) }));
  await page.route("**/api/chat/conversations**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    if (Array.isArray(body.conversations)) {
      for (const c of body.conversations) c.others = swap(c.others);
    } else if (Array.isArray(body.others)) {
      body.others = swap(body.others);
    } else if (Array.isArray(body.accounts)) {
      body.accounts = swap(body.accounts);
    }
    await route.fulfill({ response, json: body });
  });
}

const shownCode = (scope: Page | ReturnType<Page["getByRole"]>) =>
  scope.locator(".security-code").getAttribute("aria-label");

test("a changed key is accepted only with the code shown, and a newer one is shown and confirmed first (ADR-0010 §3)", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const { anna, bo, conversation } = await friendsInConversation(browser);

  // Bo starts chat anew: Anna is told, and sees the new code.
  await resetChat(bo);
  const notice = anna.page.getByRole("alert").filter({
    hasText: "Sikkerhetskoden til Bo Lund er endret",
  });
  await expect(async () => {
    await anna.page.goto(conversation);
    await expect(notice).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
  await notice
    .getByRole("link", { name: "Sammenlign sikkerhetskoden" })
    .click();
  await expect(
    anna.page.getByRole("heading", { name: "Om samtalen" }),
  ).toBeVisible();
  await expect(anna.page.getByText("Dette er den nye koden.")).toBeVisible();
  const compared = await shownCode(anna.page);
  expect(compared).toMatch(/^(\d{5} ){11}\d{5}$/);

  // Before Anna accepts, Bo's key changes again.
  await resetChat(bo);
  await wayBack(anna.page).filter({ hasText: "Bo Lund" }).click();
  await expect(anna.page).toHaveURL(conversation);
  const again = notice.getByText("Sikkerhetskoden er endret igjen", {
    exact: false,
  });
  await expect(again).toBeVisible({ timeout: 30_000 });
  // The code compared is still the one on the screen, and nothing can be
  // accepted until the new one is shown.
  expect(await shownCode(notice)).toBe(compared);
  await expect(
    notice.getByRole("button", { name: "Godta og fortsett" }),
  ).toHaveCount(0);
  expect(await axeViolations(anna.page)).toEqual([]);
  await notice.getByRole("button", { name: "Vis den nye koden" }).click();
  await expect(again).toHaveCount(0);
  const newer = await shownCode(notice);
  expect(newer).not.toBe(compared);

  // The same holds on «Om samtalen», after navigating there and back.
  await notice
    .getByRole("link", { name: "Sammenlign sikkerhetskoden" })
    .click();
  await expect(anna.page.getByText("Dette er den nye koden.")).toBeVisible();
  expect(await shownCode(anna.page)).toBe(newer);
  await wayBack(anna.page).filter({ hasText: "Bo Lund" }).click();
  await notice.getByRole("button", { name: "Godta og fortsett" }).click();
  await expect(notice).toHaveCount(0);

  // The key accepted is Bo's newest: both now see the same code.
  await anna.page.goto(`${conversation}/om`);
  await expect(anna.page.getByText("Dette er den nye koden.")).toHaveCount(0);
  expect(await shownCode(anna.page)).toBe(newer);
  await expect(async () => {
    await bo.page.goto(`${conversation}/om`);
    expect(await shownCode(bo.page)).toBe(newer);
  }).toPass({ timeout: 45_000 });

  expect(unexpected(anna.problems)).toEqual([]);
  for (const someone of [anna, bo]) await someone.context.close();
});

test("a conversation whose group is with someone else than the page shows names no one as sender or reader (ADR-0010 §3)", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const { anna, bo, conversation } = await friendsInConversation(browser);
  await bo.page.getByLabel("Ny melding").fill("Hei Anna");
  await bo.page.getByRole("button", { name: "Send" }).click();
  await expectMessage(anna.page, "Hei Anna");

  // The server now says the conversation is with someone else.
  await nameInstead(anna.page, new Map([[bo.id, "Kari Nordmann"]]));

  await anna.page.goto(conversation);
  await expect(
    anna.page.getByRole("heading", { level: 1, name: "Kari Nordmann" }),
  ).toBeVisible();
  await expect(
    anna.page.getByText(
      "Samtalen er kryptert med en annen enn den som vises her.",
    ),
  ).toBeVisible();
  // Bo's message is not said to be Kari's, nor is she said to read them.
  await expect(messages(anna.page).getByText("Hei Anna")).toBeVisible();
  await expect(
    messages(anna.page).getByText("Kari Nordmann skrev:"),
  ).toHaveCount(0);
  await expect(
    messages(anna.page).getByText("Ukjent avsender skrev:"),
  ).toHaveCount(1);
  await expect(anna.page.getByText(/Bare du og .* kan lese/)).toHaveCount(0);
  await expect(
    anna.page.getByText(
      "Ende-til-ende-kryptert, men med en annen enn den som vises her.",
    ),
  ).toBeVisible();
  await expect(anna.page.getByLabel("Ny melding")).toHaveCount(0);
  expect(await axeViolations(anna.page)).toEqual([]);

  // Nor in the list of conversations.
  await anna.page.goto("/samtaler");
  const row = anna.page.getByRole("link", { name: /Kari Nordmann/ });
  await expect(row).toContainText(
    "Kryptert med en annen enn den som vises her",
  );
  await expect(row).not.toContainText("Hei Anna");

  await anna.page.unrouteAll({ behavior: "ignoreErrors" });
  for (const someone of [anna, bo]) await someone.context.close();
});

test("history restored or moved to a new device is said to be from and with only whom it was with (ADR-0010 §3, §5, §8)", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const liv = await person(browser, "Liv Strand");
  const ola = await person(browser, "Ola Berg");
  const per = await person(browser, "Per Hauge");
  for (const friend of [ola, per]) {
    await postCommand(liv.context.request, "/api/social/friend-requests", {
      userId: friend.id,
    });
    await postCommand(
      friend.context.request,
      "/api/social/friend-requests/accept",
      { userId: liv.id },
    );
  }
  for (const someone of [liv, ola, per]) await turnOnChat(someone.page);

  // Liv and Ola write to each other; to Per, only Liv writes.
  const start = async (name: string, text: string) => {
    await liv.page.goto("/samtaler");
    await liv.page
      .getByRole("group", { name: new RegExp(name) })
      .getByRole("button", { name: "Start samtale" })
      .click();
    await expect(
      liv.page.getByRole("heading", { level: 1, name }),
    ).toBeVisible();
    // A field shown while the new group still settles may be drawn anew,
    // empty, so the message is typed again until it can be sent.
    await expect(async () => {
      await liv.page.getByLabel("Ny melding").fill(text);
      await liv.page
        .getByRole("button", { name: "Send" })
        .click({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(messages(liv.page).getByText(text)).toBeVisible();
    return liv.page.url();
  };
  const withOla = await start("Ola Berg", "Hei Ola");
  await ola.page.goto(withOla);
  await expectMessage(ola.page, "Hei Ola");
  await ola.page.getByLabel("Ny melding").fill("Hei Liv");
  await ola.page.getByRole("button", { name: "Send" }).click();
  await expectMessage(liv.page, "Hei Liv");
  const withPer = await start("Per Hauge", "Bare fra Liv");

  // Liv's history is backed up. Ola and Per are away from now on, so no
  // device of theirs adds a new one of Liv's to the groups.
  await ola.context.close();
  await per.context.close();
  await liv.page.goto("/konto/enheter/privat-chat/gjenopprettingsnokkel");
  await liv.page
    .getByRole("button", { name: "Lag gjenopprettingsnøkkel" })
    .click();
  const key = (await liv.page
    .getByLabel(/^Gjenopprettingsnøkkel: /)
    .getAttribute("aria-label"))!.replace("Gjenopprettingsnøkkel: ", "");
  await liv.page
    .getByLabel("Jeg har skrevet ned eller lagret nøkkelen")
    .check();
  await liv.page.getByRole("button", { name: "Ferdig" }).click();
  await expect(
    liv.page.getByText("Gjenopprettingsnøkkelen er laget."),
  ).toBeVisible();
  await expect(async () => {
    const backup = await (
      await liv.context.request.get("/api/chat/recovery")
    ).json();
    expect(backup.archive).not.toBeNull();
  }).toPass({ timeout: 20_000 });

  /** A new device of Liv's whose server names others for Ola and Per. */
  const misled = async () => {
    const opened = await device(browser);
    await signInThroughApi(opened.context.request, liv.email);
    await nameInstead(
      opened.page,
      new Map([
        [ola.id, "Kari Nordmann"],
        [per.id, "Nils Nordmann"],
      ]),
    );
    return opened;
  };

  /** What the device shows of the history, where the server names others. */
  const expectNoOneElseNamed = async (page: Page) => {
    for (const [conversation, other, kept] of [
      [withOla, "Kari Nordmann", ["Hei Ola", "Hei Liv"]],
      [withPer, "Nils Nordmann", ["Bare fra Liv"]],
    ] as const) {
      await page.goto(conversation);
      await expect(
        page.getByRole("heading", { level: 1, name: other }),
      ).toBeVisible();
      for (const text of kept) {
        await expect(messages(page).getByText(text)).toBeVisible();
      }
      await expect(messages(page).getByText(`${other} skrev:`)).toHaveCount(0);
      const unknown = messages(page).getByText("Ukjent avsender skrev:");
      await expect(unknown).toHaveCount(kept.length - 1);
      // Seen as well as read out: under the name above, it would pass for theirs.
      for (const label of await unknown.all()) {
        await expect(label).toBeVisible();
      }
      await expect(page.getByText(/Bare du og .* kan lese/)).toHaveCount(0);
      await expect(
        page.getByText(
          "Ende-til-ende-kryptert, men med en annen enn den som vises her.",
        ),
      ).toBeVisible();
      await expect(page.getByLabel("Ny melding")).toHaveCount(0);
      expect(await axeViolations(page)).toEqual([]);
    }
    await page.goto("/samtaler");
    for (const other of ["Kari Nordmann", "Nils Nordmann"]) {
      const row = page.getByRole("link", { name: new RegExp(other) });
      await expect(row).toContainText(
        "Kryptert med en annen enn den som vises her",
      );
      await expect(row).not.toContainText("Hei");
      await expect(row).not.toContainText("Bare fra Liv");
    }
  };

  // A tablet is linked with the history moved to it, and its server names
  // others from the start, before it is in any of the groups.
  const tablet = await misled();
  await tablet.page.goto("/samtaler/koble");
  const code = (await tablet.page.locator("p.link-code").textContent())!;
  await liv.page.goto("/konto/enheter/privat-chat/koble?kode");
  await liv.page.getByLabel("Kode fra den nye enheten").fill(code);
  await liv.page.getByRole("button", { name: "Fortsett" }).click();
  await liv.page.getByLabel("Overfør meldingene herfra").check();
  await liv.page.getByRole("button", { name: "Godkjenn enheten" }).click();
  await expect(
    liv.page.getByText("Meldingene herfra er sendt kryptert til den."),
  ).toBeVisible();
  // Nor does Liv's first device add it: it is put away.
  await liv.context.close();
  await expect(
    tablet.page.getByText("Meldingene fra den andre enheten er hentet hit."),
  ).toBeVisible({ timeout: 30_000 });
  await expectNoOneElseNamed(tablet.page);
  await tablet.page.unrouteAll({ behavior: "ignoreErrors" });
  await tablet.context.close();

  // Every device lost: one restored with the key, misled the same way.
  const restore = async (opened: Awaited<ReturnType<typeof device>>) => {
    await opened.page.goto("/samtaler/gjenopprett");
    await opened.page.getByLabel("Gjenopprettingsnøkkel").fill(key);
    await opened.page.getByRole("button", { name: "Hent tilbake" }).click();
    await expect(
      opened.page.getByText(
        "Privat chat er hentet tilbake på denne enheten, med meldingene som var sikkerhetskopiert.",
      ),
    ).toBeVisible({ timeout: 30_000 });
  };
  const laptop = await misled();
  await restore(laptop);
  await expectNoOneElseNamed(laptop.page);
  await laptop.page.unrouteAll({ behavior: "ignoreErrors" });
  await laptop.context.close();

  // Restored where the server tells the truth, the history is said to be
  // from and with Ola and Per, though the device is in no group yet.
  const phone = await device(browser);
  await signInThroughApi(phone.context.request, liv.email);
  await restore(phone);
  for (const [conversation, name] of [
    [withOla, "Ola Berg"],
    [withPer, "Per Hauge"],
  ] as const) {
    await phone.page.goto(conversation);
    await expect(
      phone.page.getByText(
        "Venter på at en enhet i samtalen legger til denne enheten.",
        { exact: false },
      ),
    ).toBeVisible();
    await expect(
      phone.page.getByText(
        `Ende-til-ende-kryptert. Bare du og ${name} kan lese meldingene.`,
      ),
    ).toBeVisible();
  }
  await phone.page.goto(withOla);
  await expect(messages(phone.page).getByText("Ola Berg skrev:")).toHaveCount(
    1,
  );
  await expect(
    messages(phone.page).getByText("Ukjent avsender skrev:"),
  ).toHaveCount(0);
  await phone.page.goto("/samtaler");
  await expect(
    phone.page.getByRole("link", { name: /Ola Berg/ }),
  ).toContainText("Hei Liv");
  await expect(
    phone.page.getByRole("link", { name: /Per Hauge/ }),
  ).toContainText("Du: Bare fra Liv");

  for (const someone of [tablet, laptop, phone]) {
    expect(unexpected(someone.problems)).toEqual([]);
  }
  await phone.context.close();
});

test("a first key the server took though its answer was lost is put to use after a reload (ADR-0010 §8)", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const phone = await person(browser, "Siri Dahl");
  await turnOnChat(phone.page);
  const backup = async () =>
    (await phone.context.request.get("/api/chat/recovery")).json();

  // The server takes the key, but its answer never arrives.
  await phone.page.route("**/api/chat/recovery", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort("failed");
  });
  await phone.page.goto("/konto/enheter/privat-chat/gjenopprettingsnokkel");
  await phone.page
    .getByRole("button", { name: "Lag gjenopprettingsnøkkel" })
    .click();
  await expect(phone.page.getByLabel(/^Gjenopprettingsnøkkel: /)).toBeVisible();
  await phone.page
    .getByLabel("Jeg har skrevet ned eller lagret nøkkelen")
    .check();
  await phone.page.getByRole("button", { name: "Ferdig" }).click();
  await expect(
    phone.page.getByText("Nøkkelen er kanskje ikke tatt i bruk ennå.", {
      exact: false,
    }),
  ).toBeVisible();
  await phone.page.unrouteAll();
  expect((await backup()).archive).toBeNull();

  // Reloaded, the device finds its key in use and backs up under it,
  // with nothing asked of the user.
  await phone.page.goto("/samtaler");
  await expect(async () => {
    expect((await backup()).archive).not.toBeNull();
  }).toPass({ timeout: 20_000 });
  await phone.page.goto("/konto/enheter/privat-chat");
  await expect(phone.page.getByText("Lag en ny nøkkel")).toBeVisible();
  await expect(
    phone.page.getByRole("heading", { name: "Ingen gjenopprettingsnøkkel" }),
  ).toHaveCount(0);

  // The lost answer and the first key's search for a backup to replace.
  expect(
    unexpected(phone.problems).filter(
      (problem) =>
        !/404 \(Not Found\)|ERR_FAILED|Failed to fetch/.test(problem),
    ),
  ).toEqual([]);
  await phone.context.close();
});

test("signing out on a device with chat says what it loses, then revokes it and deletes its chat (ADR-0010 §7)", async ({
  browser,
}) => {
  const anna = await person(browser, "Ida Lie");
  await turnOnChat(anna.page);
  const chatStores = () =>
    anna.page.evaluate(async () =>
      (await indexedDB.databases()).flatMap(({ name }) =>
        name?.startsWith("lanbort-chat-") ? [name] : [],
      ),
    );
  expect(await chatStores()).not.toEqual([]);

  // While the chat runs in another tab, this one cannot revoke the device,
  // so it does not sign out past it.
  const other = await anna.context.newPage();
  await other.goto("/samtaler/logg-ut");
  await expect(
    other.getByText("Åpen i en annen fane", { exact: true }),
  ).toBeVisible();
  await expect(other.getByRole("button", { name: "Logg ut" })).toHaveCount(0);
  await other.close();

  await anna.page.goto("/konto");
  await anna.page.getByRole("link", { name: "Logg ut" }).click();
  await expect(anna.page).toHaveURL(/\/samtaler\/logg-ut$/);
  await expect(
    anna.page.getByRole("heading", { name: "Logge ut av denne enheten?" }),
  ).toBeVisible();
  await expect(
    anna.page.getByText("Dette er den eneste enheten din med privat chat"),
  ).toBeVisible();
  expect(await axeViolations(anna.page)).toEqual([]);

  // «Avbryt» leaves everything as it was.
  await anna.page.getByRole("link", { name: "Avbryt" }).click();
  await expect(anna.page).toHaveURL(/\/konto$/);
  await anna.page.getByRole("link", { name: "Logg ut" }).click();
  await anna.page.getByRole("button", { name: "Logg ut" }).click();
  await expect(anna.page).toHaveURL(/\/$/);
  // The page may still be navigating, which ends a read, so read again.
  await expect.poll(() => chatStores().catch(() => null)).toEqual([]);

  // The server knows the device is gone, also after signing in again.
  await signInThroughApi(anna.context.request, anna.email);
  const own = await (
    await anna.context.request.get("/api/chat/devices")
  ).json();
  expect(own.currentDeviceId).toBeNull();
  expect(
    own.devices.map((d: { revokedAt: string | null }) => d.revokedAt),
  ).toEqual([expect.any(String)]);
  expect(unexpected(anna.problems)).toEqual([]);
  await anna.context.close();
});

test("signing out where the chat cannot open still shuts the device out (ADR-0010 §7)", async ({
  browser,
}) => {
  const anna = await person(browser, "Eli Moe");
  await turnOnChat(anna.page);
  // The device's keys are gone from this browser; the server still has it.
  await anna.page.goto("/konto");
  await anna.page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      if (name?.startsWith("lanbort-chat-")) indexedDB.deleteDatabase(name);
    }
  });

  await anna.page.goto("/samtaler/logg-ut");
  await expect(
    anna.page.getByText(
      "Privat chat og samtalene som er lagret på denne enheten, slettes.",
    ),
  ).toBeVisible();
  await anna.page.getByRole("button", { name: "Logg ut" }).click();
  await expect(anna.page).toHaveURL(/\/$/);

  await signInThroughApi(anna.context.request, anna.email);
  const own = await (
    await anna.context.request.get("/api/chat/devices")
  ).json();
  expect(
    own.devices.map((d: { revokedAt: string | null }) => d.revokedAt),
  ).toEqual([expect.any(String)]);
  await anna.context.close();
});

test("a device that waits to be linked can be declined, and ask again", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const anna = await person(browser, "Siri Dahl");
  await turnOnChat(anna.page);
  const laptop = await device(browser);
  await signInThroughApi(laptop.context.request, anna.email);
  // The waiting devices, oldest first, as Mine enheter lists them: the
  // name each shows, and its own buttons. The tablet's request is left
  // waiting, so the newest is the last.
  const waiting = async () => {
    const { requests } = (await (
      await anna.context.request.get("/api/chat/links")
    ).json()) as { requests: { linkRequestId: string }[] };
    await expect(anna.page.locator('[id^="venter-"]')).toHaveCount(
      requests.length,
    );
    return Promise.all(
      requests.map(async ({ linkRequestId }) => ({
        name: (await anna.page
          .locator(`[id="venter-${linkRequestId}"] strong`)
          .textContent())!,
        actions: anna.page.locator(
          `[aria-labelledby="venter-${linkRequestId}"]`,
        ),
      })),
    );
  };
  const newCode = async () => {
    await laptop.page.goto("/samtaler/koble");
    return (await laptop.page.locator("p.link-code").textContent())!;
  };

  // Two devices wait; each has its own «Avvis» in Mine enheter (10), and
  // only the one chosen is declined. The list is oldest first.
  await newCode();
  const tablet = await device(browser);
  await signInThroughApi(tablet.context.request, anna.email);
  await tablet.page.goto("/samtaler/koble");
  await expect(tablet.page.locator("p.link-code")).toBeVisible();
  await anna.page.goto("/konto/enheter/privat-chat");
  await expect(
    anna.page.getByRole("heading", {
      name: "2 enheter vil koble til privat chat",
    }),
  ).toBeVisible();
  // Two of the same browser on the same system are still told apart.
  const [laptopRow, tabletRow] = await waiting();
  expect(laptopRow!.name).not.toEqual(tabletRow!.name);
  await laptopRow!.actions.getByRole("button", { name: "Avvis" }).click();
  const sheet = anna.page.getByRole("dialog", {
    name: `Avvise ${laptopRow!.name}?`,
  });
  await expect(sheet.getByText("Ba ikke du om dette?")).toBeVisible();
  expect(await axeViolations(anna.page)).toEqual([]);
  await sheet.getByRole("button", { name: "Avvis enheten" }).click();
  await expect(
    anna.page.getByText(
      `${laptopRow!.name} fikk ikke tilgang til privat chat.`,
    ),
  ).toBeVisible();
  await expect(
    anna.page.getByRole("heading", {
      name: "En enhet vil koble til privat chat",
    }),
  ).toBeVisible();
  await expect(tabletRow!.actions).toBeVisible();

  // The new device is told, instead of waiting for its code to run out;
  // the other one still waits.
  await expect(
    laptop.page.getByRole("heading", { name: "Koblingen ble avvist" }),
  ).toBeVisible({ timeout: 20_000 });
  expect(await axeViolations(laptop.page)).toEqual([]);
  await expect(tablet.page.locator("p.link-code")).toBeVisible();
  await tablet.context.close();

  // A new code; «Ikke godkjenn» after it was typed declines it too (12).
  await laptop.page.getByRole("button", { name: "Lag ny kode" }).click();
  const code = (await laptop.page.locator("p.link-code").textContent())!;
  await anna.page.goto("/konto/enheter/privat-chat/koble?kode");
  await anna.page.getByLabel("Kode fra den nye enheten").fill(code);
  await anna.page.getByRole("button", { name: "Fortsett" }).click();
  await anna.page.getByRole("button", { name: "Ikke godkjenn" }).click();
  await anna.page
    .getByRole("dialog", { name: /^Avvise .+\?$/ })
    .getByRole("button", { name: "Avvis enheten" })
    .click();
  await expect(anna.page).toHaveURL(
    /\/konto\/enheter\/privat-chat\?avvisning=declined&enhet=/,
  );
  await expect(
    anna.page.getByText("Enheten fikk ikke tilgang til privat chat."),
  ).toBeVisible();
  await expect(
    laptop.page.getByRole("heading", { name: "Koblingen ble avvist" }),
  ).toBeVisible({ timeout: 20_000 });

  // Asked again; a decline the server did not carry out is never shown as
  // one. A request that ran out meanwhile says so (the server's not_found).
  await laptop.page.getByRole("button", { name: "Lag ny kode" }).click();
  const last = (await laptop.page.locator("p.link-code").textContent())!;
  const openDecline = async (row: { name: string; actions: Locator }) => {
    await row.actions.getByRole("button", { name: "Avvis" }).click();
    return anna.page.getByRole("dialog", { name: `Avvise ${row.name}?` });
  };
  await anna.page.goto("/konto/enheter/privat-chat");
  await expect(
    anna.page.getByRole("heading", {
      name: "2 enheter vil koble til privat chat",
    }),
  ).toBeVisible();
  const again = (await waiting()).at(-1)!;
  const expired = "**/api/chat/links/*/decline";
  await anna.page.route(expired, (route) =>
    route.fulfill({ status: 404, json: { error: { code: "not_found" } } }),
  );
  await (
    await openDecline(again)
  )
    .getByRole("button", { name: "Avvis enheten" })
    .click();
  await expect(
    anna.page.getByText(
      `Forespørselen fra ${again.name} gikk ut før den ble avvist.`,
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  await expect(anna.page.getByText("Avvist", { exact: true })).toHaveCount(0);
  await anna.page.unroute(expired);

  // It was not declined, so it can still be approved.
  await anna.page.goto("/konto/enheter/privat-chat/koble?kode");
  await anna.page.getByLabel("Kode fra den nye enheten").fill(last);
  await anna.page.getByRole("button", { name: "Fortsett" }).click();
  await anna.page.getByRole("button", { name: "Godkjenn enheten" }).click();
  await expect(
    laptop.page.getByRole("heading", { name: "Dine samtaler" }),
  ).toBeVisible({ timeout: 20_000 });

  // Approved from the laptop while the sheet is open here: the decline
  // comes too late, so the device is listed with «Fjern» and a warning.
  const phone = await device(browser);
  await signInThroughApi(phone.context.request, anna.email);
  await phone.page.goto("/samtaler/koble");
  const phoneCode = (await phone.page.locator("p.link-code").textContent())!;
  await anna.page.goto("/konto/enheter/privat-chat");
  const phoneRow = (await waiting()).at(-1)!;
  const late = await openDecline(phoneRow);
  await laptop.page.goto("/konto/enheter/privat-chat/koble?kode");
  await laptop.page.getByLabel("Kode fra den nye enheten").fill(phoneCode);
  await laptop.page.getByRole("button", { name: "Fortsett" }).click();
  await laptop.page.getByRole("button", { name: "Godkjenn enheten" }).click();
  await expect(
    phone.page.getByRole("heading", { name: "Dine samtaler" }),
  ).toBeVisible({ timeout: 20_000 });
  await late.getByRole("button", { name: "Avvis enheten" }).click();
  await expect(
    anna.page.getByRole("alert").filter({ hasText: "Allerede godkjent" }),
  ).toContainText(
    `${phoneRow.name} ble godkjent fra en annen av enhetene dine før den ble avvist`,
  );
  await expect(anna.page.getByText("Avvist", { exact: true })).toHaveCount(0);
  await expect(
    anna.page
      .getByRole("group", { name: phoneRow.name })
      .getByRole("button", { name: "Fjern" }),
  ).toBeVisible();
  expect(await axeViolations(anna.page)).toEqual([]);
  await phone.context.close();

  expect(
    unexpected([...anna.problems, ...laptop.problems]).filter(
      (problem) => !problem.includes("404 (Not Found)"),
    ),
  ).toEqual([]);
  for (const someone of [anna, laptop]) {
    await someone.context.close();
  }
});

test("a message waits until the friend has turned chat on", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const anna = await person(browser, "Dag Fjeld");
  const bo = await person(browser, "Eli Gran");
  await postCommand(anna.context.request, "/api/social/friend-requests", {
    userId: bo.id,
  });
  await postCommand(bo.context.request, "/api/social/friend-requests/accept", {
    userId: anna.id,
  });

  await turnOnChat(anna.page);
  await anna.page.reload();
  await anna.page.getByRole("button", { name: "Start samtale" }).click();
  await anna.page.getByLabel("Ny melding").fill("Er du der?");
  await anna.page.getByRole("button", { name: "Send" }).click();
  await expect(
    anna.page
      .getByRole("status")
      .filter({ hasText: "har slått på privat chat" }),
  ).toBeVisible();
  await expect(
    messages(anna.page).getByText("Venter · sendes når"),
  ).toBeVisible();

  // When Eli enables chat, Dag's next background sync must add the new
  // device and send the waiting message without a page reload.
  await turnOnChat(bo.page);
  await expect(messages(anna.page).getByText("Venter")).toHaveCount(0, {
    timeout: 45_000,
  });
  await bo.page.goto("/samtaler");
  await bo.page.getByRole("link", { name: "Dag Fjeld" }).click();
  await expect(bo.page).toHaveURL(/\/samtaler\/[0-9a-f-]+$/);
  await expectMessage(bo.page, "Er du der?");

  for (const someone of [anna, bo]) {
    expect(someone.problems).toEqual([]);
    await someone.context.close();
  }
});

test("a loan's page leads to the parties' conversation, or offers to start it (KF5 F2–F3)", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const anna = await person(browser, "Gro Hauge");
  const bo = await person(browser, "Ivar Lund");
  await postCommand(anna.context.request, "/api/social/friend-requests", {
    userId: bo.id,
  });
  await postCommand(bo.context.request, "/api/social/friend-requests/accept", {
    userId: anna.id,
  });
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
  await turnOnChat(anna.page);
  await turnOnChat(bo.page);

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
  await postCommand(anna.context.request, "/api/social/friend-requests", {
    userId: bo.id,
  });
  await postCommand(bo.context.request, "/api/social/friend-requests/accept", {
    userId: anna.id,
  });
  const loanId = await agreeLoan(
    anna.context.request,
    bo.context.request,
    "Tilhenger",
  );
  await postCommand(bo.context.request, "/api/social/blocks", {
    userId: anna.id,
  });
  await turnOnChat(anna.page);
  await turnOnChat(bo.page);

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
  await expect(messages(bo.page).getByText(/Venter|Sender/)).toHaveCount(0, {
    timeout: 30_000,
  });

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
    expect(
      someone.problems.filter((problem) => !problem.includes("409 (Conflict)")),
    ).toEqual([]);
    await someone.context.close();
  }
});

test("chat's devices open from Konto over Samtaler, in place of the layer", async ({
  browser,
}) => {
  const ada = await person(browser, "Ada Ask");
  await turnOnChat(ada.page);
  await ada.page.locator(`a[href="/konto"]`).first().click();
  const account = ada.page.getByRole("dialog", { name: "Konto" });
  await account.getByRole("link", { name: /^Mine enheter/ }).click();
  await account.getByRole("link", { name: "Enheter for privat chat" }).click();
  await expect(ada.page).toHaveURL(/\/konto\/enheter\/privat-chat$/);
  // The page is the account's step, not hidden behind the layer it left.
  await expect(account).toHaveCount(0);
  await expect(
    ada.page.getByRole("heading", { name: "Mine enheter" }),
  ).toBeVisible();
  await expect(ada.page.getByText("Denne enheten").first()).toBeVisible();
  // It lies in the same panel as Konto's other pages, over the app's frame,
  // which waits behind it (UX-IA-020).
  const panel = await ada.page.locator(".layer").boundingBox();
  expect(panel!.x).toBeGreaterThan(0);
  await expect(ada.page.locator(".main-navigation")).toBeVisible();
  await expect(ada.page.locator(".main-navigation")).toHaveAttribute("inert");
  // The way back is the step before, Mine enheter.
  await ada.page
    .getByRole("link", { name: "Mine enheter", exact: true })
    .click();
  await expect(ada.page).toHaveURL(/\/konto\/enheter$/);
  await ada.context.close();
});

test("chat pages get a strict script policy, and only the approval page may use the camera", async ({
  browser,
}) => {
  const someone = await person(browser, "Cia Eng");
  const headers = async (path: string) =>
    (await someone.context.request.get(path)).headers();

  const chat = await headers("/samtaler");
  const scripts = chat["content-security-policy"]!.split(";").find((part) =>
    part.trim().startsWith("script-src"),
  )!;
  expect(scripts).toMatch(/'nonce-[^']+'/);
  expect(scripts).not.toContain("unsafe-inline");
  expect(chat["permissions-policy"]).toContain("camera=()");
  expect(
    (await headers("/konto/enheter/privat-chat/koble"))["permissions-policy"],
  ).toContain("camera=(self)");
  // Chat's devices lie in Konto, and are chat pages all the same; the old
  // addresses under Samtaler and Mine enheter lead there.
  const withoutNonce = (csp: string | undefined) =>
    csp?.replace(/'nonce-[^']+'/, "");
  expect(
    withoutNonce(
      (await headers("/konto/enheter/privat-chat"))["content-security-policy"],
    ),
  ).toBe(withoutNonce(chat["content-security-policy"]));
  const moved = await someone.context.request.get(
    "/samtaler/enheter/koble?kode",
    { maxRedirects: 0 },
  );
  expect(moved.status()).toBe(307);
  expect(moved.headers().location).toMatch(
    /^\/konto\/enheter\/privat-chat\/koble\?kode=?$/,
  );
  const movedAgain = await someone.context.request.get(
    "/konto/enheter/koble?kode",
    { maxRedirects: 0 },
  );
  expect(movedAgain.headers().location).toMatch(
    /^\/konto\/enheter\/privat-chat\/koble\?kode=?$/,
  );
  expect((await headers("/samtaler/koble"))["permissions-policy"]).toContain(
    "camera=()",
  );
  // Each page load gets its own nonce.
  expect((await headers("/samtaler"))["content-security-policy"]).not.toBe(
    chat["content-security-policy"],
  );
  await someone.context.close();
});

test("Samtaler and the rest of the app are each loaded as their own document at once", async ({
  browser,
}) => {
  const eli = await person(browser, "Eli Fjell");
  const { page } = eli;
  // A page fetched inside the app, rather than loaded as a document.
  const fetchedInside: string[] = [];
  page.on("request", (request) => {
    const headers = request.headers();
    if (headers.rsc && !headers["next-router-prefetch"]) {
      fetchedInside.push(new URL(request.url()).pathname);
    }
  });
  const loadedAs = () =>
    page.evaluate(
      () =>
        new URL(performance.getEntriesByType("navigation")[0]!.name).pathname,
    );
  const navigation = page.getByRole("navigation", { name: "Hovedmeny" });

  await page.goto("/mine-ting");
  await navigation.getByRole("link", { name: "Samtaler" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Samtaler");
  expect(await loadedAs()).toBe("/samtaler");

  await navigation.getByRole("link", { name: "Hjem" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hjem");
  expect(await loadedAs()).toBe("/");
  expect(fetchedInside).not.toContain("/samtaler");
  expect(fetchedInside).not.toContain("/");

  // A link that takes the page's place, such as the way on from a
  // notification's e-mail, still does so as a new document.
  await page.evaluate(() => {
    const link = Object.assign(document.createElement("a"), {
      href: "/samtaler",
      textContent: "Videre",
    });
    link.dataset.history = "replace";
    document.getElementById("innhold")!.append(link);
  });
  await page.getByRole("link", { name: "Videre" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Samtaler");
  await page.goBack();
  await expect(page).toHaveURL(/\/samtaler$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/mine-ting$/);
  await eli.context.close();
});
