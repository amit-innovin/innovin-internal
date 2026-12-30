import type { Browser, Page } from "@playwright/test";
import { futureWorkday } from "./dates";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

// Admin › Today (board: AdminToday): Needs you is handled right on the cards (held 5 s with Undo,
// or Later until tomorrow), and Team today nudges anyone not in.
type Day = { date: string; working: boolean; mode: string | null; leave: string | null; closed: string | null; fixable: boolean };

async function member(browser: Browser, prefix: string, next = "/days") {
  const context = await browser.newContext();
  const page = await context.newPage();
  // A name of its own per run, so the desktop and phone runs never match each other's cards.
  const email = uniqueEmail(`${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`);
  await signInEmployee(page, email, next);
  const name = email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());
  const missingDay = async () => {
    const view = await (await page.request.get("/api/days")).json() as { days: Day[] };
    const d = [...view.days].reverse().find((x) => x.fixable && x.working && !x.mode && !x.leave && !x.closed);
    if (!d) throw new Error("no fixable day");
    return d.date;
  };
  return { page, email, name, missingDay, close: () => context.close() };
}
const needs = (page: Page) => page.getByRole("region", { name: "Needs you" });
const card = (page: Page, text: string | RegExp) => needs(page).getByRole("article").filter({ hasText: text });
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test.describe("Admin › Today", () => {
  test("a leave request: Approve waits for Undo, then approves for real", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, "today-leave");
    try {
      const day = futureWorkday(4);
      const res = await m.page.request.post("/api/away", { data: { type: "leave", leaveType: "cl", startDate: day, endDate: day, halfDay: false, reason: "Family function" } });
      expect(res.ok()).toBe(true);
      const leave = await res.json();
      await signInEmployee(page, ADMIN_EMAIL, "/admin");
      const c = card(page, `${m.name} · Casual leave`);
      await expect(c).toContainText("1 day · “Family function”");
      await expect(c).toContainText(/waiting \d+ m/);

      await c.getByRole("button", { name: "Approve" }).click();
      await expect(c).toHaveCount(0);
      await toast(page, `Approving ${m.name}’s leave…`).getByRole("button", { name: "Undo" }).click();
      await expect(c).toHaveCount(1);
      const status = async () => ((await (await m.page.request.get("/api/away?scope=mine")).json()) as { id: string; status: string }[]).find((r) => r.id === leave.id)?.status;
      expect(await status()).toBe("pending");

      await c.getByRole("button", { name: "Approve" }).click();
      await expect.poll(status, { timeout: 15_000 }).toBe("approved");
      await page.reload();
      await expect(card(page, `${m.name} · Casual leave`)).toHaveCount(0);
    } finally {
      await m.close();
    }
  });

  test("a fix request: Decline needs a note the member sees", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, "today-fix");
    try {
      const date = await m.missingDay();
      expect((await m.page.request.post("/api/days/fix", { data: { date, to: "office", reason: "forgot" } })).status()).toBe(201);
      await signInEmployee(page, ADMIN_EMAIL, "/admin");
      const c = card(page, `${m.name} asked to fix`);
      await expect(c).toContainText("Not marked → Office · “Forgot to mark”");
      await c.getByRole("button", { name: "Decline…" }).click();
      const send = c.getByRole("button", { name: "Decline and send" });
      await expect(send).toBeDisabled();
      await c.getByLabel(`Note ${m.name} sees (required)`).fill("Zoho shows you absent that day");
      await send.click();
      await expect(c).toHaveCount(0);
      await expect.poll(async () => {
        const view = await (await m.page.request.get(`/api/days?month=${date.slice(0, 7)}`)).json() as { days: (Day & { fix: { status: string; note: string } | null })[] };
        return view.days.find((d) => d.date === date)?.fix;
      }, { timeout: 15_000 }).toMatchObject({ status: "declined", note: "Zoho shows you absent that day" });
    } finally {
      await m.close();
    }
  });

  test("Later hides a card until tomorrow; Undo brings it back", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, "today-later");
    try {
      const day = futureWorkday(5);
      expect((await m.page.request.post("/api/away", { data: { type: "leave", leaveType: "sl", startDate: day, endDate: day, halfDay: false, reason: "" } })).ok()).toBe(true);
      await signInEmployee(page, ADMIN_EMAIL, "/admin");
      const c = card(page, `${m.name} · Sick leave`);
      await c.getByRole("button", { name: /^Later: / }).click();
      await expect(c).toHaveCount(0);
      await expect(toast(page, "Snoozed until tomorrow 9 am")).toBeVisible();
      await page.reload();
      await expect(card(page, `${m.name} · Sick leave`)).toHaveCount(0);
      // Undo from a fresh snooze.
      await page.goto("/admin/review?q=leave");
      await page.goto("/admin");
      expect((await page.request.delete("/api/admin/snooze", { data: { id: (await (await m.page.request.get("/api/away?scope=mine")).json() as { id: string }[]).map((r) => `leave:${r.id}`)[0] } })).ok()).toBe(true);
      await page.reload();
      const back = card(page, `${m.name} · Sick leave`);
      await expect(back).toHaveCount(1);
      await back.getByRole("button", { name: /^Later: / }).click();
      await toast(page, "Snoozed until tomorrow 9 am").getByRole("button", { name: "Undo" }).click();
      await expect(back).toHaveCount(1);
      await page.reload();
      await expect(card(page, `${m.name} · Sick leave`)).toHaveCount(1);
    } finally {
      await m.close();
    }
  });

  test("a reported post: Keep waits for Undo; Remove asks first", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const author = await member(browser, "today-author", "/");
    const bodies = [uniqueText("Kept quote"), uniqueText("Removed quote")];
    for (const body of bodies) await author.page.request.post("/api/notices", { data: { kind: "quote", body, title: "", attribution: "", color: "purple", anonymous: false } });
    await author.close();
    const reporter = await member(browser, "today-reporter", "/");
    const posts = (await (await reporter.page.request.get("/api/feed")).json()).posts as { id: string; body?: string }[];
    for (const body of bodies) await reporter.page.request.post("/api/notices/report", { data: { id: posts.find((p) => p.body === body)!.id } });
    await reporter.close();

    await signInEmployee(page, ADMIN_EMAIL, "/admin");
    const kept = card(page, bodies[0]);
    await expect(kept).toContainText("Reported Feed post · 1 report");
    await kept.getByRole("button", { name: "Keep" }).click();
    await expect(kept).toHaveCount(0);
    await expect(toast(page, "Keeping the post")).toBeVisible();

    const removed = card(page, bodies[1]);
    await removed.getByRole("button", { name: "Remove post" }).click();
    const dialog = page.getByRole("dialog", { name: "Remove this post from the Feed?" });
    await expect(dialog).toContainText("This can’t be undone.");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(removed).toHaveCount(1);
    await removed.getByRole("button", { name: "Remove post" }).click();
    await dialog.getByRole("button", { name: "Remove post" }).click();
    await expect(toast(page, "Post removed from the Feed")).toBeVisible();
    await expect.poll(async () => {
      const feed = (await (await page.request.get("/api/feed")).json()).posts as { body?: string }[];
      return feed.some((p) => p.body === bodies[1]);
    }, { timeout: 15_000 }).toBe(false);
  });

  test("a day off: nobody is reminded to check in", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin");
    const { today, dayOff } = await (await page.request.get("/api/admin/overview")).json() as { today: string; dayOff: string | null };
    test.skip(!!dayOff, "already a day off");
    expect((await page.request.post("/api/admin/closed-days", { data: { date: today, reason: "Power cut" } })).ok()).toBe(true);
    try {
      await page.reload();
      const team = page.getByRole("region", { name: "Team today" });
      await expect(team).toContainText("No reminders today: Office closed: Power cut.");
      await expect(team.getByRole("button", { name: /^Nudge/ })).toHaveCount(0);
    } finally {
      await page.request.delete("/api/admin/closed-days", { data: { date: today } });
    }
  });

  test("Team today: filters in the address; nudge one person with Undo", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const m = await member(browser, "today-nudge", "/");
    try {
      await signInEmployee(page, ADMIN_EMAIL, "/admin");
      test.skip(!!((await (await page.request.get("/api/admin/overview")).json()) as { dayOff: string | null }).dayOff, "no reminders on a day off");
      const team = page.getByRole("region", { name: "Team today" });
      await team.getByRole("button", { name: /^Not in \d+$/ }).click();
      await expect(page).toHaveURL(/\/admin\?show=out$/);
      const nudge = team.getByRole("button", { name: `Nudge ${m.name}`, exact: true });
      await nudge.click();
      await expect(team.getByRole("button", { name: `${m.name} nudged` })).toBeVisible();
      await toast(page, `Nudging ${m.name} to mark attendance…`).getByRole("button", { name: "Undo" }).click();
      await expect(nudge).toBeEnabled();
      const sent = page.waitForResponse((r) => r.url().includes("/api/admin/nudge-checkin"), { timeout: 15_000 });
      await nudge.click();
      expect((await sent).ok()).toBe(true);
      await expect(team).toContainText("Nudged today");
      await m.page.goto("/notifications");
      await expect(m.page.locator(".nt-row").filter({ hasText: "Reminder to check in" })).toBeVisible();
      // The row opens the person in Admin › People.
      await team.getByRole("link", { name: new RegExp(`^${m.name}`) }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/people\\?person=${encodeURIComponent(m.email).replace(/\./g, "\\.")}`));
    } finally {
      await m.close();
    }
  });

  test("one column on phones; side by side on desktop; nothing wider than the screen", async ({ page, isMobile }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin");
    const needsBox = await needs(page).boundingBox();
    const teamBox = await page.getByRole("region", { name: "Team today" }).boundingBox();
    expect(needsBox && teamBox).toBeTruthy();
    if (isMobile) expect(teamBox!.y).toBeGreaterThan(needsBox!.y);
    else expect(teamBox!.x).toBeGreaterThan(needsBox!.x + needsBox!.width - 1);
    await expect(page.getByRole("region", { name: "Tea and snacks" })).toContainText(/tea · \d+ going so far/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
