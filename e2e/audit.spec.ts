import { futureWorkday } from "./dates";
import { ADMIN_EMAIL, expect, isMobile, signInEmployee, test, uniqueEmail, uniqueText } from "./fixtures";

// Admin › Audit log (board: AdminCommandK): admin changes are logged with who, what, from → to;
// filters live in the URL; only admins can read it.
test.describe("Admin › Audit log", () => {
  test("a closed day shows up, filters sit in the URL, a row opens to its note and link", async ({ page }) => {
    const date = futureWorkday(isMobile(page) ? 47 : 43);
    const reason = uniqueText("Audit check");
    await signInEmployee(page, ADMIN_EMAIL, "/admin");
    await page.request.delete("/api/admin/closed-days", { data: { date } });
    expect((await page.request.post("/api/admin/closed-days", { data: { date, reason } })).ok()).toBe(true);
    try {
      await page.goto("/admin/audit");
      await expect(page.getByRole("heading", { name: "Audit log", level: 1 })).toBeVisible();
      const row = page.locator(".au-row").filter({ hasText: reason });
      await expect(row).toContainText("as a closed day");
      await expect(row).toContainText("Office settings");

      const filters = page.getByRole("complementary", { name: "Filters" });
      await filters.getByRole("group", { name: "Kind" }).getByRole("button", { name: "Claim", exact: true }).click();
      await expect(page).toHaveURL(/kind=claim/);
      await expect(row).toHaveCount(0);
      await filters.getByRole("group", { name: "Kind" }).getByRole("button", { name: "Office settings" }).click();
      await filters.getByRole("group", { name: "Done by" }).getByRole("button", { name: "You", exact: true }).click();
      await expect(page).toHaveURL(/kind=office/);
      await expect(page).toHaveURL(/by=me/);
      await expect(row).toHaveCount(1);

      await page.reload();
      await expect(filters.getByRole("group", { name: "Done by" }).getByRole("button", { name: "You", exact: true })).toHaveAttribute("aria-pressed", "true");
      const btn = row.getByRole("button");
      await btn.click();
      await expect(btn).toHaveAttribute("aria-expanded", "true");
      await expect(row).toContainText("Members see it on Days and Today");
      await row.getByRole("link", { name: /Office/ }).click();
      await expect(page).toHaveURL(/\/admin\/office/);
    } finally {
      await page.request.delete("/api/admin/closed-days", { data: { date } });
    }
  });

  test("the account menu opens it, and members can't read it", async ({ page, browser }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin/office");
    // Opened once the page has loaded, so a re-render doesn't close the menu.
    await expect(page.getByRole("region", { name: "Upcoming closed days" })).toBeVisible();
    await page.getByRole("button", { name: "Admin account menu" }).click();
    await page.getByRole("menuitem", { name: "Audit log" }).click();
    await expect(page).toHaveURL(/\/admin\/audit/);

    const context = await browser.newContext();
    try {
      const m = await context.newPage();
      await signInEmployee(m, uniqueEmail("audit-member"), "/");
      expect((await m.request.get("/api/admin/audit")).status()).toBe(401);
    } finally {
      await context.close();
    }
  });
});
