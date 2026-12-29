import type { Browser, Page } from "@playwright/test";
import { expect, isMobile, signInEmployee, signInOffice, test, uniqueEmail } from "./fixtures";

// People (boards: PeoplePhone, PeopleDesktop): everyone by team or A–Z, filters and search in the
// address, and a profile with usual days, birthday and years, Say hi (office only) and kudos.
async function colleague(browser: Browser, prefix: string, where: "office" | "remote") {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = uniqueEmail(prefix);
  if (where === "office") await signInOffice(page, email);
  else {
    await signInEmployee(page, email, "/");
    expect((await page.request.post("/api/days", { data: { mode: "remote" } })).ok()).toBe(true);
  }
  expect((await page.request.post("/api/hi/setting", { data: { on: true } })).status()).toBe(200);
  return { email, name: prefix.replace(/^./, (c) => c.toUpperCase()), close: () => context.close() };
}

// The profile: a panel beside the list on a wide screen, a sheet on a phone.
const profile = (page: Page, name: string) => (isMobile(page) ? page.getByRole("dialog", { name: new RegExp(name) }) : page.getByRole("complementary", { name: new RegExp(name) }));

test.describe("People", () => {
  test("search and filters live in the address; a profile shows usual days, birthday and years", async ({ page, browser }) => {
    const them = await colleague(browser, `pr${Date.now().toString(36)}`, "remote");
    try {
      await signInOffice(page, uniqueEmail("people-me"));
      await page.request.post("/api/hi/setting", { data: { on: true } });
      await page.goto("/people");
      await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
      const list = page.getByRole("region", { name: "People" });
      await list.getByRole("group", { name: "Show" }).getByRole("button", { name: "Remote" }).click();
      await expect(page).toHaveURL(/[?&]show=remote/);
      await list.getByRole("searchbox", { name: "Search by name or team" }).fill(them.name);
      const row = list.getByRole("button", { name: new RegExp(`^${them.name}.*, remote$`) });
      await expect(row).toBeVisible();
      await row.click();
      await expect(page).toHaveURL(new RegExp(`[?&]person=${encodeURIComponent(them.email).replace(/\./g, "\\.")}`));
      const card = profile(page, them.name);
      await expect(card).toContainText("Usually in");
      await expect(card).toContainText("Birthday");
      await expect(card).toContainText("At Innovin");
      // Say hi is for two people in the office today; they're remote, so it says so.
      await expect(card).toContainText("Say hi is for people in the office today.");
      await expect(card.getByRole("button", { name: `♥ Send kudos to ${them.name}` })).toBeVisible();
      if (isMobile(page)) { await page.keyboard.press("Escape"); await expect(card).toHaveCount(0); }
      await list.getByRole("searchbox", { name: "Search by name or team" }).fill("zz-nobody-here");
      await expect(page.getByText(`Nobody matches "zz-nobody-here".`)).toBeVisible();
    } finally { await them.close(); }
  });

  test("Say hi from a profile: a high five is held 5 s with Undo, then it goes", async ({ page, browser }) => {
    const them = await colleague(browser, `ph${Date.now().toString(36)}`, "office");
    try {
      await signInOffice(page, uniqueEmail("people-hi"));
      await page.request.post("/api/hi/setting", { data: { on: true } });
      await page.goto(`/people?person=${encodeURIComponent(them.email)}`);
      const hi = profile(page, them.name).getByRole("region", { name: "Say hi" });
      await expect(hi).toContainText(/\d+ of \d+ left today/);
      await hi.getByRole("radio", { name: /High five/ }).click();
      await hi.getByRole("button", { name: /^Send high five/ }).click();
      await page.locator("[data-sonner-toast]").filter({ hasText: `Sending high five to ${them.name}…` }).getByRole("button", { name: "Undo" }).click();
      await expect(hi.getByRole("button", { name: /^Send high five|^Pick one/ })).toBeVisible();
      const sent = page.waitForResponse((r) => r.url().endsWith("/api/hi") && r.request().method() === "POST", { timeout: 10_000 });
      await hi.getByRole("radio", { name: /High five/ }).click();
      await hi.getByRole("button", { name: /^Send high five/ }).click();
      expect((await sent).ok()).toBe(true);
      await expect(profile(page, them.name).getByText(/Sent today/)).toBeVisible();
    } finally { await them.close(); }
  });
});
