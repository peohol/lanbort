import { type BrowserContext, expect, test } from "@playwright/test";
import {
  axeViolations,
  collectBrowserProblems,
  registerThroughApi,
  signInThroughApi,
} from "./helpers";

/**
 * Mine enheter (ADR-0012 §9): the devices signed in to the account, named
 * by what their browsers say they are, and signing a lost one out.
 */

const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const windows =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0";

/** The id of the sign-in a context holds, from its own session cookie. */
async function sessionIdOf(context: BrowserContext) {
  const chunks = (await context.cookies())
    .filter(({ name }) => /^sb-.*-auth-token(\.\d+)?$/.test(name))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))
    .map(({ value }) => value)
    .join("");
  const session = JSON.parse(
    Buffer.from(chunks.replace(/^base64-/, ""), "base64url").toString(),
  ) as { access_token: string };
  const claims = JSON.parse(
    Buffer.from(session.access_token.split(".")[1]!, "base64url").toString(),
  ) as { session_id: string };
  return claims.session_id;
}

test("a lost device is signed out from Mine enheter", async ({ browser }) => {
  const phone = await browser.newContext({ userAgent: iphone });
  const laptop = await browser.newContext({ userAgent: windows });
  const page = await phone.newPage();
  const problems = collectBrowserProblems(page);
  const email = await registerThroughApi(phone.request);
  await signInThroughApi(laptop.request, email);

  // Konto says how many devices are signed in, and leads there in its layer.
  await page.goto("/");
  await page.locator(`a[href="/konto"]`).first().click();
  const account = page.getByRole("dialog", { name: "Konto" });
  await account
    .getByRole("link", { name: "Mine enheter 2 innloggede enheter" })
    .click();
  await expect(page).toHaveURL(/\/konto\/enheter$/);
  await expect(
    account.getByRole("heading", { name: "Mine enheter" }),
  ).toBeVisible();

  // This device first, by its own name; the other with the way to sign it out.
  const rows = account.locator("ul.menu").first().locator(":scope > li");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("iPhone · Safari");
  await expect(rows.nth(0)).toContainText("Denne enheten");
  await expect(rows.nth(0).getByRole("button")).toHaveCount(0);
  await expect(rows.nth(1)).toContainText("Windows-PC · Edge");
  await expect(rows.nth(1)).toContainText("Sist i bruk");
  expect(await axeViolations(page)).toEqual([]);

  await rows.nth(1).getByRole("button", { name: "Logg ut" }).click();
  const confirm = page.getByRole("dialog", {
    name: "Logge ut Windows-PC · Edge?",
  });
  await expect(confirm).toContainText("må logge inn på nytt");
  await confirm.getByRole("button", { name: "Logg ut enheten" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toContainText("Denne enheten");

  // The laptop is signed out at once; this device is not.
  expect((await laptop.request.get("/api/account")).status()).toBe(401);
  expect((await phone.request.get("/api/account")).status()).toBe(200);
  expect(problems).toEqual([]);

  await phone.close();
  await laptop.close();
});

test("an account sees only its own devices and cannot sign out another's", async ({
  browser,
}) => {
  const mine = await browser.newContext({ userAgent: iphone });
  const theirs = await browser.newContext({ userAgent: windows });
  await registerThroughApi(mine.request);
  await registerThroughApi(theirs.request);
  const page = await theirs.newPage();
  await page.goto("/konto/enheter");
  await expect(
    page.locator("ul.menu").first().locator(":scope > li"),
  ).toHaveCount(1);

  // Even knowing the id of their sign-in, another account finds nothing,
  // the same as for an id that names no sign-in at all.
  const signOut = (sessionId: string) =>
    mine.request.post("/api/account/devices/sign-out", {
      data: { sessionId },
    });
  const refused = await signOut(await sessionIdOf(theirs));
  const nothing = await signOut("00000000-0000-4000-8000-000000000000");
  expect(refused.status()).toBe(404);
  expect(await refused.json()).toEqual(await nothing.json());
  expect((await theirs.request.get("/api/account")).status()).toBe(200);

  await mine.close();
  await theirs.close();
});
