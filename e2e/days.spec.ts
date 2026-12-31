import type { Browser, Page } from "@playwright/test";
import { futureWorkday } from "./dates";
import { ADMIN_EMAIL, expect, test, uniqueEmail, signInEmployee } from "./fixtures";

// Days (boards DaysPhone / DaysDesktop). Dates come from the server's own view, so these tests
// hold on any calendar day.
type Fix = { id: string; to: string; status: string; note: string } | null;
type Day = { date: string; working: boolean; mode: string | null; planned: boolean; leave: string | null; closed: string | null; fixable: boolean; fix: Fix; source: string | null };
type View = { today: string; month: string; officeDays: number[]; days: Day[] };
const view = async (page: Page, month?: string): Promise<View> => (await page.request.get(month ? `/api/days?month=${month}` : "/api/days")).json();
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const longDay = (date: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const calendar = (page: Page) => page.getByRole("group", { name: /^Your days in / });
const cell = (page: Page, date: string) => calendar(page).getByRole("button", { name: new RegExp(`^${longDay(date)}[,.]`) });
const panel = (page: Page) => page.locator(".dy-panel");
const FUTURE = futureWorkday();

async function openMonthOf(page: Page, date: string) {
  await page.goto(`/days?month=${date.slice(0, 7)}`);
  await expect(calendar(page)).toBeVisible();
}

// A past working day in the fix window with nothing marked: every day of a new person's month.
async function missingDay(page: Page): Promise<string> {
  const now = await view(page);
  for (const month of [now.month, shiftMonth(now.month, -1)]) {
    const v = month === now.month ? now : await view(page, month);
    const d = [...v.days].reverse().find((x) => x.fixable && x.working && !x.mode && !x.leave && !x.closed);
    if (d) return d.date;
  }
  throw new Error("no fixable day");
}
const dayOf = async (page: Page, date: string) => (await view(page, date.slice(0, 7))).days.find((d) => d.date === date)!;

async function asAdmin(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, ADMIN_EMAIL, "/admin");
  return { page, close: () => context.close() };
}

test.describe("Days", () => {
  test("the month pace, a labelled calendar, and months from two back to two ahead", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-legend"), "/days");
    await expect(page.getByRole("heading", { level: 1, name: "Days" })).toBeVisible();
    await expect(page.locator(".dy-pace")).toContainText(/: \d+ done, \d+ planned/);
    await expect(page.locator(".dy-pace")).toContainText(/Present \d+ of \d+ working days/);
    const legend = await page.locator(".dy-legend > span").allTextContents();
    expect(legend.slice(0, 6)).toEqual(["Office", "Remote", "Planned", "Leave", "Not marked", "Fix asked"]);
    await expect(page.getByRole("group", { name: "Leave left" })).toHaveCount(0);
    const next = page.getByRole("button", { name: "Next month" });
    await next.click();
    await expect(page.getByRole("button", { name: "Today" })).toBeVisible();
    await next.click();
    await expect(next).toBeDisabled();
    await page.getByRole("button", { name: "Today" }).click();
    // Phones put ‹ beside the title, desktop beside › : only one of the two is visible.
    const prev = page.locator('.dy-mnav[aria-label="Previous month"]:visible');
    for (let i = 0; i < 2; i++) await prev.click();
    await expect(prev).toBeDisabled();
  });

  test("tap a future date to plan it, and Undo takes it back", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-plan"), "/days");
    expect((await page.request.patch("/api/days", { data: { officeDays: [] } })).ok()).toBe(true);
    await openMonthOf(page, FUTURE);
    await cell(page, FUTURE).click();
    await expect(page.getByText(/^Planned \w{3} \d+ \w{3}/)).toBeVisible();
    await expect(cell(page, FUTURE)).toHaveAccessibleName(new RegExp(`^${longDay(FUTURE)}, planned, tap to skip`));
    await expect.poll(async () => (await dayOf(page, FUTURE)).planned).toBe(true);
    await expect(page.locator("section[aria-labelledby=dy-coming]")).toContainText("Added by you");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await dayOf(page, FUTURE)).planned).toBe(false);
    await expect(cell(page, FUTURE)).toHaveAccessibleName(new RegExp(`^${longDay(FUTURE)}, tap to plan`));
  });

  test("usual office days save at once", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-usual"), "/days");
    await page.getByRole("button", { name: "Monday" }).click();
    await expect(page.getByRole("button", { name: "Monday" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await view(page)).officeDays).toEqual([0]);
    await expect(page.getByText("Usual: Mon")).toBeVisible();
  });

  test("ask an admin to fix a missing day, withdraw it, ask again, and see it approved", async ({ page, browser }) => {
    test.setTimeout(90_000);
    await signInEmployee(page, uniqueEmail("days-fix"), "/days");
    const date = await missingDay(page);
    await page.goto(`/days?month=${date.slice(0, 7)}&day=${date}`);
    await expect(panel(page)).toContainText("Nothing was marked this day");
    await panel(page).getByRole("button", { name: "Request a fix" }).click();
    const send = panel(page).getByRole("button", { name: "Send to admin" });
    await expect(send).toBeDisabled();
    await panel(page).getByRole("radio", { name: "In the office" }).click();
    await panel(page).getByRole("radio", { name: "Forgot to mark" }).click();
    await send.click();
    await expect(page.getByText("Sending to admin…")).toBeVisible();
    await expect(panel(page)).toContainText("Fix requested");
    // Held 5 s, then sent.
    await expect.poll(async () => (await dayOf(page, date)).fix?.status, { timeout: 15_000 }).toBe("pending");
    await expect(cell(page, date)).toHaveAccessibleName(/fix asked/);

    // Withdraw (held too), then ask again.
    await page.reload();
    await panel(page).getByRole("button", { name: "Withdraw" }).click();
    await expect(page.getByText("Fix request withdrawn")).toBeVisible();
    await expect.poll(async () => (await dayOf(page, date)).fix, { timeout: 15_000 }).toBeNull();
    expect((await page.request.post("/api/days/fix", { data: { date, to: "office", reason: "phone-off" } })).status()).toBe(201);
    const fix = (await dayOf(page, date)).fix!;

    const admin = await asAdmin(browser);
    try {
      expect((await admin.page.request.post("/api/admin/fixes", { data: { id: fix.id, action: "approve" } })).ok()).toBe(true);
    } finally { await admin.close(); }
    await page.reload();
    await expect(panel(page)).toContainText("Fixed by admin");
    await expect(panel(page)).toContainText("Fixed by an admin on");
    await expect(panel(page).getByRole("button", { name: "Request a fix" })).toHaveCount(1);
    const bell = await (await page.request.get("/api/notifications")).json();
    expect(JSON.stringify(bell)).toContain("was approved");
  });

  test("a declined fix shows the admin's note and can be asked again", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("days-decline"), "/days");
    const date = await missingDay(page);
    expect((await page.request.post("/api/days/fix", { data: { date, to: "remote", reason: "forgot" } })).status()).toBe(201);
    const fix = (await dayOf(page, date)).fix!;
    const admin = await asAdmin(browser);
    try {
      expect((await admin.page.request.post("/api/admin/fixes", { data: { id: fix.id, action: "decline" } })).status()).toBe(400);
      expect((await admin.page.request.post("/api/admin/fixes", { data: { id: fix.id, action: "decline", note: "Zoho shows you absent" } })).ok()).toBe(true);
      expect((await admin.page.request.post("/api/admin/fixes", { data: { id: fix.id, action: "approve" } })).status()).toBe(409);
    } finally { await admin.close(); }
    await page.goto(`/days?month=${date.slice(0, 7)}&day=${date}`);
    await expect(panel(page)).toContainText("Fix declined");
    await expect(panel(page)).toContainText("Zoho shows you absent");
    await expect(panel(page).getByRole("button", { name: "Ask again" })).toBeVisible();
  });

  test("leave is managed in Zoho People", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-leave"), "/days");
    const zoho = page.getByRole("link", { name: "Apply for leave in Zoho People" });
    await expect(zoho).toHaveAttribute("href", /^https:\/\/people\.zoho\./);
    await expect(zoho).toHaveAttribute("target", "_blank");
  });

  test("an open today offers marking it, and remote marks it", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-today"), "/days");
    const now = await view(page);
    const today = now.days.find((d) => d.date === now.today)!;
    test.skip(!today.working || !!today.leave || !!today.closed, "today isn't a working day");
    await page.goto(`/days?month=${now.month}&day=${now.today}`);
    await expect(panel(page)).toContainText("Mark attendance");
    await panel(page).getByRole("button", { name: "Working remotely" }).click();
    await expect.poll(async () => (await dayOf(page, now.today)).mode).toBe("remote");
  });

  test("past days open how they counted; days older than the fix window can't be asked about here", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("days-old"), "/days");
    const now = await view(page);
    const old = (await view(page, shiftMonth(now.month, -2))).days.find((d) => d.working && !d.fixable && !d.closed && !d.leave);
    test.skip(!old, "no old working day");
    await page.goto(`/days?month=${old!.date.slice(0, 7)}&day=${old!.date}`);
    await expect(panel(page)).toContainText("too long ago to fix here");
    await expect(panel(page).getByRole("button", { name: "Request a fix" })).toHaveCount(0);
  });
});
