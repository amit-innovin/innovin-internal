import type { Page } from "@playwright/test";
import { futureWorkday } from "./dates";
import { ADMIN_EMAIL, expect, test, uniqueEmail, signInEmployee } from "./fixtures";

// The Material 3 Days screen (prototype: docs/design/m3/Prototype.dc.html, "Days").
// Dates come from the server's own view, so these tests hold on any calendar day.
type Day = { date: string; working: boolean; mode: string | null; planned: boolean };
type View = { today: string; month: string; fixableFrom: string; officeDays: number[]; days: Day[] };
const view = async (page: Page, month?: string): Promise<View> => (await page.request.get(month ? `/api/days?month=${month}` : "/api/days")).json();
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const longDay = (date: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const calendar = (page: Page) => page.getByRole("group", { name: /^Your days in / });
const cell = (page: Page, date: string) => calendar(page).getByRole("button", { name: new RegExp(`^${longDay(date)}[,.]`) });
const FUTURE = futureWorkday();

async function openMonthOf(page: Page, date: string) {
  await page.goto(`/days?month=${date.slice(0, 7)}`);
  await expect(calendar(page)).toBeVisible();
}

test.describe("Days", () => {
  test("plan a single future day in, and a double tap doesn't undo it", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-plan"), "/days");
    await expect(page.getByRole("heading", { level: 1, name: "Days" })).toBeVisible();
    await openMonthOf(page, FUTURE);
    await cell(page, FUTURE).click();
    const sheet = page.getByRole("dialog", { name: "Plan this day" });
    await expect(sheet).toContainText("Not planned yet");
    await sheet.getByRole("button", { name: "Plan to come in" }).dblclick();
    await expect(sheet).toHaveCount(0);
    await expect(cell(page, FUTURE)).toHaveAccessibleName(new RegExp(`^${longDay(FUTURE)}, planned\\.`));
    const coming = page.getByRole("region", { name: "Coming up" });
    await expect(coming).toContainText("Added by you");
    await expect(coming.locator(".m3-avatar")).toHaveCount(0);
    await page.screenshot({ path: `output/playwright/m3-days-${test.info().project.name}.png`, fullPage: true });
  });

  test("a usual day can be taken out of the plan", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-unplan"), "/days");
    const weekday = (new Date(`${FUTURE}T00:00:00Z`).getUTCDay() + 6) % 7;
    expect((await page.request.patch("/api/days", { data: { officeDays: [weekday] } })).ok()).toBe(true);
    await openMonthOf(page, FUTURE);
    await expect(page.getByRole("region", { name: "Coming up" })).toContainText("Your usual day");
    await cell(page, FUTURE).click();
    await page.getByRole("dialog", { name: "Plan this day" }).getByRole("button", { name: "Remove from my plan" }).click();
    await expect(cell(page, FUTURE)).toHaveAccessibleName(new RegExp(`^${longDay(FUTURE)}\\. Tap to plan`));
  });

  test("applying for leave opens Zoho People, where the approver decides", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-leave"), "/days");
    await expect(page.getByRole("group", { name: "Leave left" })).toContainText("Casual");
    await openMonthOf(page, FUTURE);
    await cell(page, FUTURE).click();
    const sheet = page.getByRole("dialog", { name: "Plan this day" });
    await sheet.getByRole("button", { name: "Apply for leave" }).click();
    await expect(sheet.getByRole("heading", { name: "Leave is applied in Zoho People" })).toBeVisible();
    const zoho = sheet.getByRole("link", { name: "Apply in Zoho People" });
    await expect(zoho).toHaveAttribute("href", /^https:\/\/people\.zoho\./);
    await expect(zoho).toHaveAttribute("target", "_blank");
    // No in-app request form any more: nothing can sit at Pending without an approver.
    await expect(sheet.getByRole("group", { name: "Type of leave" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Back" }).click();
    await expect(sheet.getByRole("button", { name: "Plan to come in" })).toBeVisible();
  });

  test("past dates aren't tappable: a date is for planning a day in or applying for leave", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-past"), "/days");
    const now = await view(page);
    const month = shiftMonth(now.month, -1);
    await page.goto(`/days?month=${month}`);
    await expect(calendar(page)).toBeVisible();
    const past = (await view(page, month)).days.filter((d) => d.working);
    expect(past.length).toBeGreaterThan(0);
    await expect(cell(page, past[0].date)).toHaveCount(0);
    await expect(calendar(page).getByText(new RegExp(`^${longDay(past[0].date)}`))).toHaveCount(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("usual days show the month's needed, done and planned counts, and they follow your picks", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-count"), "/days");
    expect((await page.request.patch("/api/days", { data: { officeDays: [] } })).ok()).toBe(true);
    // Next month: nothing done yet, so Planned is all usual days and added dates.
    const ist = new Date(Date.now() + 5.5 * 3600_000);
    const month = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
    await page.goto(`/days?month=${month}`);
    const counts = page.getByRole("group", { name: /office days$/ });
    await expect(counts.getByLabel("Planned: 0")).toBeVisible();
    await expect(counts.getByLabel("Done: 0")).toBeVisible();
    await page.getByRole("button", { name: "Monday" }).click();
    const view = await (await page.request.get(`/api/days?month=${month}`)).json() as { today: string; days: { date: string; planned: boolean; leave: unknown }[] };
    const planned = view.days.filter((d) => d.date > view.today && d.planned && !d.leave).length;
    expect(planned).toBeGreaterThan(0);
    await expect(counts.getByLabel(`Planned: ${planned}`)).toBeVisible();
  });

  test("a month with an office-closed day explains it in the legend", async ({ page, browser }) => {
    const admin = await browser.newContext();
    const adminPage = await admin.newPage();
    await signInEmployee(adminPage, ADMIN_EMAIL, "/admin");
    // Two months ahead, the last weekday: far from the dates other tests plan on.
    const ist = new Date(Date.now() + 5.5 * 3600_000);
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 3, 0));
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
    const date = d.toISOString().slice(0, 10);
    expect((await adminPage.request.post("/api/admin/closed-days", { data: { date, reason: "Legend test" } })).ok()).toBe(true);
    try {
      await signInEmployee(page, uniqueEmail("days-closed"), `/days?month=${date.slice(0, 7)}`);
      await expect(page.locator("[data-legend] > span").last()).toHaveText("Closed");
    } finally {
      await adminPage.request.delete("/api/admin/closed-days", { data: { date } });
      await admin.close();
    }
  });

  test("a short legend, and months up to two ahead", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-legend"), "/days");
    // "Closed" joins only in a month with an office-closed day (other tests may close one this month).
    await expect(page.locator("[data-legend] > span").first()).toHaveText("Done");
    expect(["Done,Remote,Planned,Leave", "Done,Remote,Planned,Leave,Closed"]).toContain((await page.locator("[data-legend] > span").allTextContents()).join(","));
    await expect(page.getByRole("heading", { name: "Still to plan" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Working remote" })).toHaveCount(0);
    const next = page.getByRole("button", { name: "Next month" });
    await next.click();
    await next.click();
    await expect(next).toBeDisabled();
  });

  test("tapping an open today lets you check in remotely or apply for leave", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-remote"), "/days");
    const now = await view(page);
    const todayCell = cell(page, now.today);
    if ((await todayCell.count()) > 0) {
      await todayCell.click();
      const sheet = page.getByRole("dialog", { name: "Plan this day" });
      await expect(sheet.getByRole("button", { name: "Check in remotely" })).toBeVisible();
      await expect(sheet.getByRole("button", { name: "Apply for leave" })).toBeVisible();
      await sheet.getByRole("button", { name: "Check in remotely" }).click();
      await expect(sheet).toHaveCount(0);
      await expect(calendar(page).getByText(new RegExp(`^${longDay(now.today)}, today, remote$`))).toHaveCount(1);
    } else {
      expect((await page.request.post("/api/days", { data: { mode: "remote" } })).ok()).toBe(true);
      await page.reload();
      await expect(calendar(page).getByText(new RegExp(`^${longDay(now.today)}, today, remote$`))).toHaveCount(1);
    }
  });

  test("your usual office days are saved", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-usual"), "/days");
    const usual = page.getByRole("region", { name: "Your usual office days" });
    await usual.getByRole("button", { name: "Monday" }).click();
    await expect(usual.getByRole("button", { name: "Monday" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await view(page)).officeDays).toEqual([0]);
  });
});
