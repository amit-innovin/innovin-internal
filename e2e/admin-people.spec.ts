import type { Browser, Page } from "@playwright/test";
import { futureWorkday } from "./dates";
import { ADMIN_EMAIL, expect, isMobile, signInEmployee, signInOffice, test, uniqueEmail } from "./fixtures";

// Admin › People (board: AdminPeople): the month grid with its fixer, fix requests on their day,
// the person panel, and Leaves & balances. Fixing a day is instant with Undo; deciding a request
// reaches the person, so it is held 5 s with Undo first.
type Day = { date: string; working: boolean; mode: string | null; leave: string | null; closed: string | null; fixable: boolean };
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const label = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${iso}T00:00:00Z`)).replace(",", "");
const todayLabel = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" }).format(new Date()).replace(",", "");

async function member(browser: Browser, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = uniqueEmail(prefix);
  await signInOffice(page, email);
  const view = async (month?: string): Promise<{ month: string; days: Day[] }> => (await page.request.get(month ? `/api/days?month=${month}` : "/api/days")).json();
  const missingDay = async () => {
    const now = await view();
    for (const m of [now.month, shiftMonth(now.month, -1)]) {
      const d = [...(m === now.month ? now : await view(m)).days].reverse().find((x) => x.fixable && x.working && !x.mode && !x.leave && !x.closed);
      if (d) return d.date;
    }
    throw new Error("no fixable day");
  };
  return { page, email, name: prefix.replace(/^./, (c) => c.toUpperCase()), view, missingDay, close: () => context.close() };
}

// The grid's day fixer: a popover on a wide screen, a bottom sheet on a phone.
const fixer = (page: Page) => (isMobile(page) ? page.getByRole("dialog", { name: "Fix a day" }) : page.getByRole("group", { name: "Fix a day" }));
const grid = (page: Page) => page.getByRole("region", { name: /^Office days · / });

test.describe("Admin › People", () => {
  test("the grid: counts on the chips, tap a day, fix it, Undo puts it back", async ({ page, browser }) => {
    const m = await member(browser, `apg${Date.now().toString(36)}`);
    try {
      await signInEmployee(page, ADMIN_EMAIL, "/admin/people");
      await expect(page.getByRole("button", { name: /^Everyone \d+$/ })).toBeVisible();
      await expect(page.getByRole("button", { name: /^In office \d+$/ })).toBeVisible();
      await page.getByRole("searchbox", { name: "Find people" }).fill(m.name);
      const today = todayLabel();
      const cell = grid(page).getByRole("button", { name: `${today}: Office, ${m.name}` });
      await cell.click();
      const fx = fixer(page);
      await expect(fx.getByRole("radio", { name: "✓ Office" })).toBeVisible();
      await fx.getByRole("radio", { name: "Remote", exact: true }).click();
      const toast = page.locator("[data-sonner-toast]").filter({ hasText: `${today} → Remote for ${m.name}` });
      await expect(toast).toBeVisible();
      await expect(fx.getByRole("radio", { name: "✓ Remote" })).toBeVisible();
      await expect.poll(async () => (await m.view()).days.find((d) => d.mode && d.date === new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10))?.mode).toBe("remote");
      await toast.getByRole("button", { name: "Undo" }).click();
      await expect.poll(async () => (await m.view()).days.find((d) => d.date === new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10))?.mode).toBe("office");
      await fx.getByRole("button", { name: "Close" }).click();
      await expect(fx).toHaveCount(0);
      // Closed and future days say why they can't change; the grid never shows Zoho dots.
      await expect(grid(page).getByText("Zoho differs")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    } finally { await m.close(); }
  });

  test("a fix request rings its day; approve it from the grid and the day changes", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, `apf${Date.now().toString(36)}`);
    try {
      const date = await m.missingDay();
      expect((await m.page.request.post("/api/days/fix", { data: { date, to: "office", reason: "forgot" } })).status()).toBe(201);
      await signInEmployee(page, ADMIN_EMAIL, `/admin/people?month=${date.slice(0, 7)}`);
      await expect(grid(page).getByRole("link", { name: /fix requests? waiting ›$/ })).toHaveAttribute("href", "/admin/review?q=fix&from=people");
      await page.getByRole("searchbox", { name: "Find people" }).fill(m.name);
      await expect(grid(page).getByRole("button", { name: new RegExp(`^${m.name}.*, fix requested`) })).toBeVisible();
      await grid(page).getByRole("button", { name: `${label(date)}: Not marked · fix requested, ${m.name}` }).click();
      const fx = fixer(page);
      await expect(fx).toContainText(`${m.name} asked: Not marked → Office`);
      await expect(fx).toContainText("“Forgot to mark”");
      await fx.getByRole("button", { name: "Decline…" }).click();
      await expect(fx.getByRole("button", { name: "Send decline" })).toHaveAttribute("aria-disabled", "true");
      await fx.getByRole("button", { name: "Cancel" }).click();
      const decided = page.waitForResponse((r) => r.url().endsWith("/api/admin/fixes") && r.request().method() === "POST", { timeout: 15_000 });
      await fx.getByRole("button", { name: "Approve request" }).click();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: `Approving ${m.name}’s fix for ${label(date)}…` })).toBeVisible();
      expect((await decided).ok()).toBe(true);
      await expect.poll(async () => (await m.view(date.slice(0, 7))).days.find((d) => d.date === date)?.mode, { timeout: 15_000 }).toBe("office");
    } finally { await m.close(); }
  });

  test("the person panel: live status, log, Fix a day with Undo, autosave, and switches with Undo", async ({ page, browser }) => {
    const m = await member(browser, `app${Date.now().toString(36)}`);
    await m.close();
    await signInEmployee(page, ADMIN_EMAIL, `/admin/people?person=${encodeURIComponent(m.email)}`);
    const panel = page.getByRole("region", { name: m.name });
    await expect(panel).toContainText("Office today · marked");
    await expect(panel.getByRole("region", { name: "Attendance log" })).toContainText(`${todayLabel()} · Office`);
    await expect(panel.getByRole("region", { name: "Leaves and balances" })).toBeVisible();

    await panel.getByRole("button", { name: "Fix a day" }).click();
    const fx = panel.getByRole("group", { name: "Fix a day" });
    await fx.getByRole("radio", { name: "Remote", exact: true }).click();
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: `→ Remote for ${m.name}` });
    await expect(toast).toBeVisible();
    await expect(fx.getByText("Saved ✓")).toBeVisible();
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect(fx.getByRole("radio", { name: "✓ Not marked" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(fx).toHaveCount(0);

    await panel.getByLabel("Birthday day").selectOption("31");
    await panel.getByLabel("Birthday month").selectOption("4");
    await expect(panel.getByRole("alert").filter({ hasText: "April doesn’t have 31 days." })).toBeVisible();
    await panel.getByLabel("Birthday day").selectOption("18");
    await expect(panel.getByRole("status").filter({ hasText: "Saved ✓" })).toBeVisible();
    await panel.getByLabel("Prior days offset").fill("1.5");
    await expect(panel.getByText("Whole number, 0–10,000")).toBeVisible();

    const exempt = panel.getByRole("switch", { name: "Exempt from the 8 days" });
    await exempt.click();
    const exToast = page.locator("[data-sonner-toast]").filter({ hasText: "Marked exempt from the 8 days" });
    await expect(exempt).toHaveAttribute("aria-checked", "true");
    await exToast.getByRole("button", { name: "Undo" }).click();
    await expect(exempt).toHaveAttribute("aria-checked", "false");
    await panel.getByRole("switch", { name: "Left the company" }).click();
    await expect(panel.getByRole("group", { name: "Confirm leaving" })).toContainText(`Remove ${m.name}`);
    await panel.getByRole("button", { name: "Cancel" }).click();

    await page.reload();
    const again = page.getByRole("region", { name: m.name });
    await expect(again.getByLabel("Birthday day")).toHaveValue("18");
    await expect(again.getByLabel("Birthday month")).toHaveValue("4");
    await expect(again.getByRole("switch", { name: "Exempt from the 8 days" })).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Escape");
    await expect(again).toHaveCount(0);
  });

  test("Leaves & balances: reject with a reason, held with Undo; balances open the person", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, `apl${Date.now().toString(36)}`);
    try {
      const day = futureWorkday(4);
      const res = await m.page.request.post("/api/away", { data: { type: "leave", leaveType: "cl", startDate: day, endDate: day, halfDay: false, reason: "Cousin's wedding" } });
      expect(res.ok()).toBe(true);
      const leave = await res.json() as { id: string };
      await signInEmployee(page, ADMIN_EMAIL, "/admin/people?tab=leaves");
      await expect(page.getByRole("tab", { name: /^Leaves & balances · \d+$/, selected: true })).toBeVisible();
      const pending = page.getByRole("region", { name: /^Pending approvals/ });
      await expect(pending.getByRole("link", { name: "Review one by one ›" })).toHaveAttribute("href", "/admin/review?q=leave&from=people");
      const row = pending.locator(".ap-lrow-wrap", { hasText: `${m.name} · CL` });
      await expect(row).toContainText("“Cousin's wedding”");
      await row.getByRole("checkbox", { name: `Select ${m.name}` }).click();
      await expect(pending.getByRole("group", { name: "Selected leave requests" })).toContainText("1 selected");
      await pending.getByRole("button", { name: "Clear" }).click();
      await row.getByRole("button", { name: "Reject…" }).click();
      await row.getByLabel("Reason (optional)").fill("Release week");
      await row.getByRole("button", { name: "Reject", exact: true }).click();
      await page.locator("[data-sonner-toast]").filter({ hasText: `Rejecting ${m.name}’s leave with your reason…` }).getByRole("button", { name: "Undo" }).click();
      await expect(row).toBeVisible();
      await row.getByRole("button", { name: "Reject…" }).click();
      await row.getByLabel("Reason (optional)").fill("Release week");
      await row.getByRole("button", { name: "Reject", exact: true }).click();
      await expect.poll(async () => {
        const mine = await (await m.page.request.get("/api/away?scope=mine")).json() as { id: string; status: string; decisionNote?: string }[];
        const r = mine.find((x) => x.id === leave.id);
        return r && `${r.status}:${r.decisionNote}`;
      }, { timeout: 15_000 }).toBe("rejected:Release week");
      await expect(page.getByRole("region", { name: "Recent leave decisions" })).toContainText("“Release week”");

      await page.getByRole("searchbox", { name: "Search leave balances" }).fill(m.name);
      await page.getByRole("region", { name: /^Team balances/ }).getByRole("button", { name: new RegExp(m.name) }).click();
      await expect(page.getByRole("region", { name: m.name })).toBeVisible();
    } finally { await m.close(); }
  });
});
