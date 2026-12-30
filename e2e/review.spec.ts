import type { Browser, Page } from "@playwright/test";
import { futureWorkday } from "./dates";
import { ADMIN_EMAIL, expect, isMobile, test, uniqueEmail, signInEmployee } from "./fixtures";

// Admin › Review one by one (board: AdminReview): a member's ask reaches the admin, who decides it
// here, and the member sees the result.
type Day = { date: string; working: boolean; mode: string | null; leave: string | null; closed: string | null; fixable: boolean; fix: { id: string; status: string; note: string } | null };
type View = { today: string; month: string; days: Day[] };
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

async function member(browser: Browser, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = uniqueEmail(prefix);
  await signInEmployee(page, email, "/days");
  const view = async (month?: string): Promise<View> => (await page.request.get(month ? `/api/days?month=${month}` : "/api/days")).json();
  const missingDay = async () => {
    const now = await view();
    for (const m of [now.month, shiftMonth(now.month, -1)]) {
      const d = [...(m === now.month ? now : await view(m)).days].reverse().find((x) => x.fixable && x.working && !x.mode && !x.leave && !x.closed);
      if (d) return d.date;
    }
    throw new Error("no fixable day");
  };
  const dayOf = async (date: string) => (await view(date.slice(0, 7))).days.find((d) => d.date === date)!;
  return { page, email, name: email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase()), missingDay, dayOf, close: () => context.close() };
}

// Open one item: on a phone the list comes first and the item opens full screen.
async function openRow(page: Page, text: string) {
  const row = page.locator(".rv-row", { hasText: text }).first();
  await expect(row).toBeVisible();
  await row.locator(".rv-row-main").click();
  await expect(page.locator(".rv-item-head")).toBeVisible();
}

test.describe("Admin › Review", () => {
  test("a fix request: Needs you links here, approve, and the member's day changes", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, "review-fix");
    try {
      const date = await m.missingDay();
      expect((await m.page.request.post("/api/days/fix", { data: { date, to: "office", reason: "forgot" } })).status()).toBe(201);
      await signInEmployee(page, ADMIN_EMAIL, "/admin/today");
      // Today shows the request as its own card, with Review one by one beside Needs you.
      const needs = page.getByRole("region", { name: "Needs you" });
      await expect(needs.getByRole("article").filter({ hasText: `${m.name} asked to fix` }).first()).toBeVisible();
      await expect(needs.getByRole("link", { name: "Review one by one ›" })).toHaveAttribute("href", "/admin/review?from=today");
      await page.goto("/admin/review?q=fix&from=today");
      await expect(page.getByRole("heading", { name: "Review one by one" })).toBeVisible();
      await openRow(page, m.name);
      await expect(page.locator(".rv-item")).toContainText("ASKED TO FIX");
      await expect(page.locator(".rv-item")).toContainText("Not marked → Office");
      await page.getByRole("button", { name: /^Approve fix/ }).click();
      await expect(page.getByText(new RegExp(`→ Office for ${m.name}…`))).toBeVisible();
      await expect.poll(async () => (await m.dayOf(date)).mode, { timeout: 15_000 }).toBe("office");
      expect((await m.dayOf(date)).fix?.status).toBe("approved");
    } finally { await m.close(); }
  });

  test("declining a fix needs a note, which the member sees", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, "review-decline");
    try {
      const date = await m.missingDay();
      expect((await m.page.request.post("/api/days/fix", { data: { date, to: "remote", reason: "phone-off" } })).status()).toBe(201);
      await signInEmployee(page, ADMIN_EMAIL, "/admin/review?q=fix");
      await openRow(page, m.name);
      await page.getByRole("button", { name: /^Decline…/ }).click();
      const send = page.getByRole("button", { name: "Decline and send note" });
      await expect(send).toBeDisabled();
      await page.getByLabel(/^Note to /).fill("Zoho shows you absent that day");
      await send.click();
      await expect.poll(async () => (await m.dayOf(date)).fix?.status, { timeout: 15_000 }).toBe("declined");
      expect((await m.dayOf(date)).fix?.note).toBe("Zoho shows you absent that day");
    } finally { await m.close(); }
  });

  test("leave: reject with a reason the member sees on Days", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, "review-leave");
    try {
      const day = futureWorkday(3);
      const res = await m.page.request.post("/api/away", { data: { type: "leave", leaveType: "cl", startDate: day, endDate: day, halfDay: false, reason: "Family function" } });
      expect(res.ok()).toBe(true);
      const leave = await res.json();
      await signInEmployee(page, ADMIN_EMAIL, "/admin/review?q=leave&from=people");
      await expect(page.getByRole("link", { name: /Back to People › Leaves/ })).toHaveAttribute("href", "/admin/people?tab=leaves");
      await openRow(page, m.name);
      await expect(page.locator(".rv-item")).toContainText("“Family function”");
      await expect(page.locator(".rv-ctx")).toContainText("Balance");
      await page.getByRole("button", { name: /^Reject…/ }).click();
      await page.getByLabel(/^Reason .* sees/).fill("Release week, can you move it?");
      await page.getByRole("button", { name: /^Reject and send/ }).click();
      await expect.poll(async () => {
        const mine = await (await m.page.request.get("/api/away?scope=mine")).json() as { id: string; status: string; decisionNote?: string }[];
        return mine.find((r) => r.id === leave.id)?.status;
      }, { timeout: 15_000 }).toBe("rejected");
      await m.page.goto("/days");
      await expect(m.page.locator("section[aria-labelledby=dy-leave]")).toContainText("Release week, can you move it?");
    } finally { await m.close(); }
  });

  test("keys move through the queue and Esc goes back where you came from", async ({ page, browser }) => {
    test.skip(isMobile(page), "keyboard review is a desktop flow");
    const a = await member(browser, "review-keys-a");
    const b = await member(browser, "review-keys-b");
    try {
      for (const m of [a, b]) expect((await m.page.request.post("/api/days/fix", { data: { date: await m.missingDay(), to: "office", reason: "other" } })).status()).toBe(201);
      await signInEmployee(page, ADMIN_EMAIL, "/admin/review?q=fix&from=today");
      await expect(page.locator(".rv-row[data-on]")).toHaveCount(1);
      const first = await page.locator(".rv-row[data-on]").textContent();
      await page.keyboard.press("j");
      await expect(page.locator(".rv-row[data-on]")).not.toHaveText(first ?? "");
      await page.keyboard.press("k");
      await expect(page.locator(".rv-row[data-on]")).toHaveText(first ?? "");
      await page.keyboard.press("r");
      await expect(page.getByLabel(/^Note to /)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByLabel(/^Note to /)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/\/admin(\/today)?$/);
    } finally { await a.close(); await b.close(); }
  });

  test("the queue tabs and the claims entry point", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin/review");
    for (const name of ["Leave requests", "Attendance fixes", "Claims", "Speak up", "Feedback"]) await expect(page.getByRole("button", { name: new RegExp(`^${name}`) }).first()).toBeVisible();
    await page.getByRole("button", { name: /^Feedback/ }).click();
    await expect(page).toHaveURL(/q=fb/);
    test.skip(isMobile(page), "the header buttons show on desktop");
    await page.goto("/admin/claims");
    await expect(page.getByRole("link", { name: "Review one by one ›" })).toHaveAttribute("href", "/admin/review?q=claims&from=claims");
  });
});
