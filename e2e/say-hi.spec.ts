import type { Browser, Page } from "@playwright/test";
import { expect, isMobile, test, uniqueEmail, signInOffice } from "./fixtures";

// Say hi (prototype: docs/design/m3/Prototype.dc.html, "Say hi to {name}"): opt-in waves and
// invites between people checked in at the office.
async function colleague(browser: Browser, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInOffice(page, uniqueEmail(prefix));
  expect((await page.request.post("/api/hi/setting", { data: { on: true } })).status()).toBe(200);
  return { page, name: prefix.replace(/^./, (c) => c.toUpperCase()), close: () => context.close() };
}

// Where a person's Wave button is: the Who's around sheet on phones, the faces grid on desktop.
async function waveButtons(page: Page) {
  if (isMobile(page)) {
    await page.getByRole("button", { name: "See who's around and wave" }).click();
    return page.getByRole("dialog", { name: "Who's around" });
  }
  return page.getByRole("region", { name: /^In the office/ });
}

test.describe("Say hi", () => {
  test("wave from Home: held 5 s with Undo, then it reaches them", async ({ page, browser }) => {
    const them = await colleague(browser, `hw${Date.now().toString(36)}`);
    const mePrefix = `hv${Date.now().toString(36)}`;
    await signInOffice(page, uniqueEmail(mePrefix));
    await page.request.post("/api/hi/setting", { data: { on: true } });
    await page.goto("/");
    const where = await waveButtons(page);
    await where.getByRole("button", { name: `Wave at ${them.name}` }).click();
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: `Waving at ${them.name}…` });
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect(where.getByRole("button", { name: `Wave at ${them.name}` })).toBeEnabled();

    const sent = page.waitForResponse((r) => r.url().endsWith("/api/hi") && r.request().method() === "POST", { timeout: 10_000 });
    await where.getByRole("button", { name: `Wave at ${them.name}` }).click();
    expect((await sent).ok()).toBe(true);
    await expect(where.getByRole("button", { name: new RegExp(`Waved ${them.name}|${them.name}: Waved`) })).toBeDisabled();

    await them.page.goto("/notifications");
    const me = mePrefix.replace(/^./, (c) => c.toUpperCase());
    await expect(them.page.locator(".nt-row").filter({ hasText: me })).toBeVisible();
    await them.close();
  });

  test("an invite for chai; they say yes from the bell and you see it", async ({ page, browser }) => {
    const them = await colleague(browser, `hb${Date.now().toString(36)}`);
    const mePrefix = `ha${Date.now().toString(36)}`;
    await signInOffice(page, uniqueEmail(mePrefix));
    await page.request.post("/api/hi/setting", { data: { on: true } });
    // Invites start on People: open them, pick Chai break? and Now, then Send (held 5 s with Undo).
    const theirEmail = (await (await them.page.request.get("/api/account")).json()).email as string;
    await page.goto(`/people?person=${encodeURIComponent(theirEmail)}`);
    const profile = page.getByRole("region", { name: "Say hi" }).filter({ visible: true });
    await profile.getByRole("radiogroup", { name: "What to send" }).getByRole("radio", { name: /Chai break/ }).click();
    await profile.getByRole("radio", { name: "Now", exact: true }).click();
    const invited = page.waitForResponse((r) => r.url().endsWith("/api/hi") && r.request().method() === "POST", { timeout: 10_000 });
    await profile.getByRole("button", { name: "Send chai break invite" }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: `Inviting ${them.name} to chai break now…` })).toBeVisible();
    expect((await invited).ok()).toBe(true);
    await expect(page.getByText(/Sent today/).filter({ visible: true })).toBeVisible();

    await them.page.goto("/notifications");
    const me = mePrefix.replace(/^./, (c) => c.toUpperCase());
    await expect(them.page.locator(".nt-row").getByText(`${me}: chai break now?`)).toBeVisible();
    // The answer reaches someone else, so it's held for a few seconds with Undo before it goes.
    const replied = them.page.waitForResponse((r) => r.url().endsWith("/api/hi/reply") && r.request().method() === "POST", { timeout: 10_000 });
    await them.page.locator(".nt-row").getByRole("button", { name: "I'm in", exact: true }).click();
    await expect(them.page.locator(".nt-row").getByText(`You said yes. ${me} can see it.`)).toBeVisible();
    expect((await replied).ok()).toBe(true);
    await them.close();

    await page.goto("/notifications");
    await expect(page.locator(".nt-row").getByText(`${them.name} is in for chai`)).toBeVisible();
  });

  test("with Say hi off there are no Wave buttons, just a quiet way to turn it on", async ({ page, browser }) => {
    const them = await colleague(browser, `hc${Date.now().toString(36)}`);
    await signInOffice(page, uniqueEmail("hi-off"));
    await page.goto("/");
    const where = await waveButtons(page);
    await expect(where).toContainText("Say hi is off. Turn it on to wave at people.");
    await expect(where.getByRole("button", { name: `Wave at ${them.name}` })).toHaveCount(0);
    await where.getByRole("button", { name: "Turn on" }).click();
    await expect(where.getByRole("button", { name: `Wave at ${them.name}` })).toBeVisible();
    await them.close();
  });
});
