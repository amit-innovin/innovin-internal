import type { Browser } from "@playwright/test";
import { ADMIN_EMAIL, expect, isMobile, signInEmployee, test } from "./fixtures";

// Roles: admin and member. ADMIN_EMAILS (playwright.config: admin@innovinlabs.com) bootstraps
// admins, who can't be demoted in-app; any admin promotes or demotes other members, from the
// admin app's People panel.
async function signInAs(browser: Browser, email: string, next = "/") {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await signInEmployee(page, email, next);
  return { ctx, page };
}
const todayHeading = (page: import("@playwright/test").Page) => page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), / });
const firstName = (email: string) => email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());

async function setAdmin(browser: Browser, email: string, on: boolean) {
  const admin = await signInAs(browser, ADMIN_EMAIL, `/admin/people?person=${encodeURIComponent(email)}`);
  const panel = admin.page.getByRole("region", { name: firstName(email) });
  const toggle = panel.getByRole("switch", { name: "Admin" });
  await expect(toggle).toHaveAttribute("aria-checked", on ? "false" : "true");
  await toggle.click();
  await expect(admin.page.getByText(on ? "Made an admin" : "Admin removed")).toBeVisible();
  await admin.ctx.close();
}

test.describe("Roles & access", () => {
  test("a bootstrap admin opens the admin app, and can't be demoted", async ({ browser }) => {
    const { ctx, page } = await signInAs(browser, ADMIN_EMAIL, "/admin");
    await expect(todayHeading(page)).toBeVisible();
    expect((await page.request.patch("/api/people", { data: { email: ADMIN_EMAIL, role: "member" } })).status()).toBe(403);
    await ctx.close();
  });

  test("a member is kept off the admin app until granted, and loses it when revoked", async ({ browser }) => {
    const email = `member.${Date.now().toString(36)}@innovinlabs.com`;
    const member = await signInAs(browser, email);
    await member.page.goto("/admin");
    await expect(member.page).toHaveURL(/\/$/);
    await expect(todayHeading(member.page)).toHaveCount(0);

    await setAdmin(browser, email, true);
    await member.page.goto("/admin"); // takes effect on the very next request
    await expect(todayHeading(member.page)).toBeVisible();

    await setAdmin(browser, email, false);
    await member.page.goto("/admin");
    await expect(member.page).toHaveURL(/\/$/);
    await member.ctx.close();
  });

  test("role changes: members can't, env admins and yourself are locked, bad input is rejected", async ({ browser }) => {
    const email = `nonadmin.${Date.now().toString(36)}@innovinlabs.com`;
    const { ctx, page } = await signInAs(browser, email);
    expect((await page.request.patch("/api/people", { data: { email, role: "admin" } })).status()).toBe(401);
    await ctx.close();
    const admin = await signInAs(browser, ADMIN_EMAIL, "/admin");
    expect((await admin.page.request.patch("/api/people", { data: { email: ADMIN_EMAIL, role: "member" } })).status()).toBe(403);
    expect((await admin.page.request.patch("/api/people", { data: { email: "ghost@innovinlabs.com", role: "admin" } })).status()).toBe(404);
    expect((await admin.page.request.patch("/api/people", { data: { email, role: "owner" } })).status()).toBe(400);
    await admin.ctx.close();
  });

  test("the Admin app switch appears only for admins, and admin tools stay out of the member app", async ({ browser }) => {
    const email = `nav.${Date.now().toString(36)}@innovinlabs.com`;
    const member = await signInAs(browser, email);
    const adminSwitch = () => member.page.getByRole("link", { name: "Admin app" }).filter({ visible: true }).first();
    await expect(adminSwitch()).toHaveCount(0);
    await member.page.goto("/browse");
    await expect(adminSwitch()).toHaveCount(0);
    await expect(member.page.getByRole("region", { name: "Admin" })).toHaveCount(0);

    await setAdmin(browser, email, true);
    await member.page.goto("/");
    await expect(member.page.getByRole("region", { name: "Needs you" })).toHaveCount(0);
    // Not on top of Home on phones any more: it's a row in Browse (and in Account).
    if (member.page.viewportSize()!.width < 768) await expect(adminSwitch()).toHaveCount(0);
    await member.page.goto("/browse");
    await expect(member.page.getByRole("region", { name: "Admin" })).toHaveCount(0);
    await expect(adminSwitch()).toBeVisible();
    await adminSwitch().click();
    await expect(todayHeading(member.page)).toBeVisible();
    await member.ctx.close();
  });
});
