import { ADMIN_EMAIL, expect, test, uniqueEmail, signInEmployee } from "./fixtures";

// The Material 3 Account screen: deliberately plain (prototype: docs/design/m3/, "Account").
test.describe("Account", () => {
  test("a member sees Notification settings, Help and Sign out, and signing out works", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("account-member"), "/account");
    const list = page.locator(".m3-card").filter({ has: page.getByRole("button", { name: "Sign out" }) });
    await expect(list.locator(".m3-row")).toHaveText([/^Notification settings/, /^Help/, /^Sign out/]);
    await list.getByRole("button", { name: /^Notification settings/ }).click();
    await expect(page.getByRole("dialog", { name: "Notification settings" })).toContainText("Grievance updates are never sent as notifications.");
    await page.keyboard.press("Escape");
    await list.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("an admin also gets one Admin row", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/account");
    await expect(page.getByRole("link", { name: /^Admin app.*Switch to the admin app/ })).toHaveAttribute("href", "/admin");
  });

  test("your birthday shows by default, and you can turn it off", async ({ page, browser }) => {
    const me = uniqueEmail("account-bday");
    await signInEmployee(page, me, "/account");
    const adminCtx = await browser.newContext();
    const adminPage = await adminCtx.newPage();
    await signInEmployee(adminPage, ADMIN_EMAIL, "/");
    expect((await adminPage.request.patch("/api/people", { data: { email: me, birthday: "03-14" } })).status()).toBe(200);
    await adminCtx.close();
    await page.reload();
    const show = page.getByRole("switch", { name: "Show my birthday on the Feed" });
    await expect(show).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("14 March")).toBeVisible();
    await show.click();
    await expect(show).toHaveAttribute("aria-checked", "false");
    await page.reload();
    await expect(show).toHaveAttribute("aria-checked", "false");
  });

  test("with no birthday on file, the switch is off and says to ask HR", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("account-nobday"), "/account");
    const show = page.getByRole("switch", { name: "Show my birthday on the Feed" });
    await expect(show).toBeDisabled();
    await expect(page.getByText("Zoho People has no birthday for you. Ask HR to add it.")).toBeVisible();
  });
});
