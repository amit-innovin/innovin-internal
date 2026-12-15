import { expect, test, uniqueEmail, signInEmployee } from "./fixtures";

// Browse: tiles with live lines, a search over every destination, and a 10K steps quick add.
test.describe("Browse", () => {
  test("search filters, Enter opens the first match, and nothing found says so", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("browse-search"), "/browse");
    await expect(page.getByRole("heading", { level: 1, name: "Browse" })).toBeVisible();
    const around = page.getByRole("region", { name: "Around the office" });
    await expect(around.getByRole("link", { name: /^People/ })).toBeVisible();
    await page.screenshot({ path: `output/playwright/m3-browse-${test.info().project.name}.png`, fullPage: true });

    const find = page.getByRole("searchbox", { name: "Find a page or setting" });
    await find.fill("bill");
    await expect(around.getByRole("link", { name: /^Reimbursements/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /^People/ })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "You", exact: true })).toHaveCount(0);

    await find.fill("zzzz");
    await expect(page.getByText(`Nothing called “zzzz”. Try “leave”, “wifi” or “bill”.`)).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(page.getByRole("region", { name: "You", exact: true })).toBeVisible();

    await find.fill("logout");
    await find.press("Enter");
    await expect(page).toHaveURL(/\/account$/);
  });

  test("the steps card adds 1,000 without leaving Browse", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("browse-steps"), "/browse");
    await page.getByRole("button", { name: "Add 1,000 steps today" }).click();
    await expect(page.getByLabel("1,000 steps today", { exact: true })).toBeVisible();
    await expect(page.getByText("Added 1,000")).toBeVisible();
    await page.goto("/steps");
    await expect(page.getByRole("region", { name: "Today: 1,000 steps" })).toBeVisible();
  });
});
