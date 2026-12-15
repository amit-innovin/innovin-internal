import type { Browser } from "@playwright/test";
import { expect, test, uniqueEmail, signInEmployee } from "./fixtures";

// The Material 3 10K steps screen (prototype: docs/design/m3/Prototype.dc.html, "Steps"). The
// league is opt-in: only people who join are listed, nudged, or can nudge.
async function walker(browser: Browser, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = uniqueEmail(prefix);
  await signInEmployee(page, email, "/");
  return { page, email, name: prefix.replace(/^./, (c) => c.toUpperCase()), close: () => context.close() };
}

test.describe("10K steps", () => {
  test("steps added through the day add up", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("steps-add"), "/steps");
    const steps = page.getByRole("textbox", { name: "Steps to add" });
    await expect(page.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
    await steps.fill("2500");
    await steps.press("Enter");
    await expect(page.getByRole("region", { name: "Today: 2,500 steps" })).toBeVisible();
    await page.getByRole("button", { name: "+2,500" }).click();
    await expect(page.getByRole("region", { name: "Today: 5,000 steps" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("region", { name: "Today: 5,000 steps" })).toBeVisible();

    // Undo puts the day's total back.
    await page.getByRole("button", { name: "+1,000" }).click();
    await expect(page.getByRole("region", { name: "Today: 6,000 steps" })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("region", { name: "Today: 5,000 steps" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("region", { name: "Today: 5,000 steps" })).toBeVisible();

    // Backfill an earlier day by picking its bar in the chart.
    const chart = page.getByRole("group", { name: "Last 7 days" });
    await chart.getByRole("button").first().click();
    await expect(page.getByRole("heading", { name: /^Add steps for (?!today)/ })).toBeVisible();
    await steps.fill("3200");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("region", { name: /^[A-Z][a-z]{2}(, yesterday)?: 3,200 steps$/ })).toBeVisible();
    await expect(chart.getByRole("button").first()).toHaveAccessibleName(/3,200 steps/);
    await expect(chart.getByRole("button").last()).toHaveAccessibleName("Today, 5,000 steps");
  });

  test("join the league, nudge someone once, and leave", async ({ page, browser }) => {
    const prefix = `sl${Date.now().toString(36)}`;
    const other = await walker(browser, prefix);
    await other.page.request.post("/api/steps", { data: { add: 4000 } });
    await other.page.request.post("/api/steps/league", { data: { on: true } });
    await other.close();

    await signInEmployee(page, uniqueEmail("steps-me"), "/steps");
    await page.request.post("/api/steps", { data: { add: 3000 } });
    await page.reload();
    await page.getByRole("button", { name: "Join the league" }).click();
    const league = page.getByRole("region", { name: "Step league" });
    await expect(league).toContainText("(you)");
    await expect(league).toContainText(/steps to pass|You're leading/);
    await expect(page.getByRole("group", { name: "Last 7 days" }).getByRole("button").last()).toHaveAccessibleName("Today, 3,000 steps");
    // A nudge is held for 5 seconds with Undo, then sent once.
    await league.getByRole("button", { name: `Nudge ${other.name}` }).click();
    await expect(page.getByText(`Nudging ${other.name}…`)).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(league.getByRole("button", { name: `Nudge ${other.name}` })).toBeEnabled();
    const sent = page.waitForResponse((r) => r.url().endsWith("/api/steps/nudge") && r.request().method() === "POST", { timeout: 10_000 });
    await league.getByRole("button", { name: `Nudge ${other.name}` }).click();
    await expect(league.getByRole("button", { name: `Nudged ${other.name}` })).toBeDisabled();
    expect((await sent).ok()).toBe(true);
    await page.reload();
    await expect(league.getByRole("button", { name: `Nudged ${other.name}` })).toBeDisabled();
    await league.getByRole("button", { name: "Leave the league" }).click();
    await expect(page.getByRole("button", { name: "Join the league" })).toBeVisible();
    await page.screenshot({ path: `output/playwright/m3-steps-${test.info().project.name}.png`, fullPage: true });
  });

  test("signed-out visitors can't log steps", async ({ request }) => {
    expect((await request.post("/api/steps", { data: { add: 100 } })).status()).toBe(401);
  });
});
