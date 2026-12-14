import type { Browser } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee, signInOffice } from "./fixtures";

// The admin app (prototype: docs/design/m3/M3AdminApp.dc.html, M3AdminAppPhone.dc.html): its own
// shell, "Needs you" first, no vanity numbers or explainer copy.
const admin = (page: import("@playwright/test").Page, path = "/admin") => signInEmployee(page, ADMIN_EMAIL, path);
const nav = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Admin" }).filter({ visible: true });

async function member(browser: Browser, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = uniqueEmail(prefix);
  await signInOffice(page, email);
  return { page, email, close: () => context.close() };
}

test.describe("Admin app", () => {
  test("its own shell, Needs you first, and a way back to the member app", async ({ page }) => {
    await admin(page);
    await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), / })).toBeVisible();
    const needs = page.getByRole("region", { name: "Needs you" });
    await expect(needs).toBeVisible();
    // Needs you comes before the day's numbers.
    const order = await page.locator("[aria-label='Needs you'], [aria-label='Today in the office']").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    expect(order[0]).toBe("Needs you");
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0); // no member navigation in here
    // The way back: the desktop top bar, or on phones the More menu (not a pill on every page).
    if (page.viewportSize()!.width < 768) {
      await expect(page.getByRole("link", { name: /member app/i }).filter({ visible: true })).toHaveCount(0);
      await page.getByRole("button", { name: "More" }).click();
    }
    await expect(page.getByRole("link", { name: /member app/i }).filter({ visible: true }).first()).toHaveAttribute("href", "/");
    await page.screenshot({ path: `output/playwright/admin-today-${test.info().project.name}.png`, fullPage: true });
  });

  test("members can't open it", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("not-admin"), "/admin");
    await expect(page).not.toHaveURL(/\/admin/);
  });

  test("People: pick someone, add their birthday, and fix a past day", async ({ page, browser }) => {
    const someone = await member(browser, `pp${Date.now().toString(36)}`);
    const name = someone.email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());
    await someone.close();
    await admin(page, "/admin/people");
    await page.getByRole("searchbox", { name: "Find people" }).fill(name);
    await page.getByRole("button", { name: new RegExp(`^${name}`) }).first().click();
    const panel = page.getByRole("region", { name });
    await panel.getByLabel("Birthday day").selectOption("18");
    await panel.getByLabel("Birthday month").selectOption("11");
    await panel.getByRole("button", { name: "Save birthday" }).click();
    await expect(page.getByText("Birthday saved")).toBeVisible();
    await panel.getByRole("button", { name: "Fix a day" }).click();
    const fix = page.getByRole("dialog", { name: "Fix a day" });
    await expect(fix.getByRole("radio", { name: "Remote", exact: true })).toBeVisible();
    await expect(fix.locator('input[type="time"]')).toHaveCount(0);
    await fix.getByRole("radio", { name: "Remote", exact: true }).click();
    await fix.getByRole("button", { name: "Save" }).click();
    await expect(fix).toHaveCount(0);
    await panel.getByRole("button", { name: "Fix a day" }).click();
    const fixAgain = page.getByRole("dialog", { name: "Fix a day" });
    await fixAgain.getByRole("radio", { name: "In office", exact: true }).click();
    await fixAgain.getByRole("button", { name: "Save" }).click();
    await expect(fixAgain).toHaveCount(0);
  });

  test("People: a month grid and live Today view show full office, remote, and leave visibility", async ({ page, browser }) => {
    const someone = await member(browser, `grid${Date.now().toString(36)}`);
    const name = someone.email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());
    await someone.close();
    const remoteCtx = await browser.newContext();
    const remotePage = await remoteCtx.newPage();
    const remoteEmail = uniqueEmail(`rmt${Date.now().toString(36)}`);
    const remoteName = remoteEmail.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());
    await signInEmployee(remotePage, remoteEmail, "/");
    expect((await remotePage.request.post("/api/days", { data: { mode: "remote" } })).ok()).toBe(true);
    await remoteCtx.close();

    await admin(page, "/admin/people");
    const grid = page.getByRole("region", { name: /^Office days · / });
    await expect(grid.getByRole("table")).toBeVisible();
    const row = grid.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
    const remoteRow = grid.getByRole("row").filter({ has: page.getByRole("rowheader", { name: remoteName }) });
    const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" }).format(new Date()).replace(",", "");
    await expect(row.getByText(`${today}: In office`, { exact: true })).toHaveCount(1);
    await expect(remoteRow.getByText(`${today}: Remote`, { exact: true })).toHaveCount(1);
    await expect(row.locator("td[title]").filter({ hasText: today })).toHaveAttribute("title", `${today}: In office`);
    await expect(page.getByRole("button", { name: "Everyone", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= screen.width)).toBe(true);
    await grid.getByRole("button", { name }).click();
    const panel = page.getByRole("region", { name });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("region", { name: "Leaves and balances" })).toBeVisible();
    const log = panel.getByRole("region", { name: "Check-in log" });
    await expect(log).toBeVisible();
    await expect(log).toContainText("Office");
    await expect(log).not.toContainText(/\d{1,2}:\d{2}|\b(am|pm)\b|Checked out|Active/i);

    await page.goto("/admin");
    await expect(page.getByRole("region", { name: "Attendance summary" })).toBeVisible();
    const todayCard = page.getByRole("region", { name: "Today in the office" });
    await expect(todayCard).toContainText(name);
    await expect(todayCard).toContainText(remoteName);
    const officeRow = todayCard.locator(".m3a-roster-row").filter({ hasText: name });
    await expect(officeRow).toContainText("Office · marked");
    await expect(officeRow).not.toContainText(/\d{1,2}:\d{2}|\b(am|pm)\b|Checked out|Active/i);
    await expect(todayCard.locator(".m3a-roster-row").filter({ hasText: remoteName })).not.toContainText(/\d{1,2}:\d{2}|Checked out|Active/);

    const lateCtx = await browser.newContext();
    const latePage = await lateCtx.newPage();
    const lateEmail = uniqueEmail("nudge-target");
    await signInEmployee(latePage, lateEmail, "/");
    await page.reload();
    const nudgeBtn = todayCard.getByRole("button", { name: /^Nudge all/ });
    await expect(nudgeBtn).toBeVisible();
    await nudgeBtn.click();
    await expect(todayCard.getByRole("button", { name: "Nudged all" })).toBeDisabled();
    await latePage.goto("/notifications");
    await expect(latePage.getByRole("link", { name: /Reminder to check in/ })).toHaveAttribute("href", "/");
    await lateCtx.close();
  });

  test("People: a month that doesn't exist in the address shows this month, not an endless load", async ({ page }) => {
    await admin(page, "/admin/people?month=2026-13");
    const month = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", month: "long" }).format(new Date());
    await expect(page.getByRole("heading", { name: `Office days · ${month}` })).toBeVisible();
    await expect(page.getByRole("region", { name: /^Office days · / }).getByRole("table")).toBeVisible();
  });

  test("Speak up: keep a reported post; reply to a message", async ({ page, browser }) => {
    const author = await member(browser, "admin-author");
    const body = uniqueText("Reported quote");
    await author.page.request.post("/api/notices", { data: { kind: "quote", body, title: "", attribution: "", color: "purple", anonymous: false } });
    await author.close();
    const reporter = await member(browser, "admin-reporter");
    const post = (await (await reporter.page.request.get("/api/feed")).json()).posts.find((p: { body?: string }) => p.body === body);
    await reporter.page.request.post("/api/notices/report", { data: { id: post.id } });
    const message = uniqueText("Lights flicker in the meeting room");
    await reporter.page.request.post("/api/grievances", { data: { body: message, topic: "Facilities" } });
    await reporter.close();

    await admin(page, "/admin/speak-up");
    const reported = page.getByRole("region", { name: "Reported posts" });
    const row = reported.locator("li, .m3-row").filter({ hasText: body });
    await row.getByRole("button", { name: /^Keep/ }).click();
    await expect(reported.getByText(body)).toHaveCount(0);
    const msg = page.locator("article, li, .m3-card").filter({ hasText: message }).first();
    await msg.getByLabel("Note the sender sees").fill("Electrician booked for Friday");
    await msg.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved")).toBeVisible();
  });

  test("Publish: an announcement reaches a member as a dialog", async ({ page, browser }) => {
    await admin(page, "/admin/publish");
    const title = uniqueText("Pantry closed for cleaning");
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Message").fill("Back by 2 pm.");
    await page.getByRole("button", { name: "Publish announcement" }).click();
    await expect(page.getByRole("region", { name: "Published" })).toContainText(title);
    await expect(page.getByRole("region", { name: "Published" })).toContainText(/Seen by 0 of \d+/);

    const someone = await member(browser, "admin-reader");
    try {
      for (let i = 0; i < 20; i++) {
        const next = (await (await someone.page.request.get("/api/announcements/important")).json()).announcement;
        if (!next || next.title === title) break;
        await someone.page.request.post("/api/announcements/ack", { data: { id: next.id } });
      }
      await someone.page.goto("/days");
      await expect(someone.page.getByRole("dialog", { name: "Important announcement" })).toContainText(title);
    } finally {
      // Every announcement shows to everyone as a dialog: leaving it up would cover later tests' pages.
      const mine = (await (await page.request.get("/api/announcements")).json()).find((a: { title: string }) => a.title === title);
      if (mine) await page.request.post("/api/announcements", { form: { _action: "delete", id: mine.id }, maxRedirects: 0 });
      await someone.close();
    }
  });

  test("Office: mark today's snack order ordered, and add a closed day", async ({ page }) => {
    await admin(page, "/admin/office");
    await page.getByRole("tab", { name: "Snack shelf" }).click();
    const order = page.getByRole("region", { name: "Today's order" });
    await order.getByRole("button", { name: "Mark ordered" }).click();
    await expect(order).toContainText(/Ordered at \d{1,2}:\d{2}/);
    // A mis-tap would close picks for everyone until tomorrow: Undo reopens them.
    await order.getByRole("button", { name: "Undo" }).click();
    await expect(order).toContainText(/Goes in at/);
    await page.getByRole("tab", { name: "Closed days" }).click();
    const date = new Date(Date.now() + 5.5 * 3600_000 + 40 * 86_400_000).toISOString().slice(0, 10);
    await page.getByLabel("Date").fill(date);
    await page.getByLabel("Reason").fill("Annual offsite");
    await page.getByRole("button", { name: "Mark closed" }).click();
    await expect(page.getByRole("region", { name: "Upcoming closed days" })).toContainText("Annual offsite");
    await page.getByRole("region", { name: "Upcoming closed days" }).getByRole("button", { name: /^Remove / }).last().click();
  });

  test("admin messages use the shared toast", async ({ page }) => {
    await admin(page, "/admin/office");
    await page.getByRole("tab", { name: "Closed days" }).click();
    const date = new Date(Date.now() + 5.5 * 3600_000 + 41 * 86_400_000).toISOString().slice(0, 10);
    await page.getByLabel("Date").fill(date);
    await page.getByLabel("Reason").fill("Toast check");
    await page.getByRole("button", { name: "Mark closed" }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "marked closed" })).toBeVisible();
    await expect(page.locator(".m3a-snack")).toHaveCount(0);
    // Between 601px and 767px the bottom bar shows but sonner's own mobile layout does not: the toast must still clear the bar.
    await page.setViewportSize({ width: 700, height: 900 });
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "marked closed" });
    const bar = page.locator(".m3-bottom");
    await expect(bar).toBeVisible();
    const barTop = (await bar.boundingBox())!.y;
    await expect.poll(async () => { const t = await toast.boundingBox(); return t ? t.y + t.height : Infinity; }).toBeLessThanOrEqual(barTop);
    await page.getByRole("region", { name: "Upcoming closed days" }).getByRole("button", { name: /^Remove / }).last().click();
  });

  test("no explainer copy or vanity totals", async ({ page }) => {
    await admin(page, "/admin/office");
    await page.getByRole("tab", { name: "Snack shelf" }).click();
    await expect(page.getByText(/anonymous, totals only|You only ever see totals|picks so far/)).toHaveCount(0);
    await page.goto("/admin/speak-up");
    await expect(page.getByText(/What the sender sees|Anonymous by design/)).toHaveCount(0);
  });

  test.describe("fix requests", () => {
    // A member (office check-in today) asks to fix their first unmarked past day as Remote.
    async function ask(browser: Browser) {
      // The name comes from the email prefix, so a letters-only random prefix makes this person findable.
      const tag = "Fx" + Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
      const m = await member(browser, tag);
      const first = ((await (await m.page.request.get("/api/days/fix")).json()).days as { date: string }[])[0];
      expect((await m.page.request.post("/api/days/fix", { data: { date: first.date, to: "remote", reason: "forgot" } })).status()).toBe(201);
      const label = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${first.date}T00:00:00Z`));
      return { m, date: first.date, label, who: new RegExp(`${tag}.*asked to fix ${label}`, "i") };
    }

    test("a fix request shows in Needs you; Approve fix changes the day", async ({ page, browser }) => {
      test.setTimeout(60_000);
      const { m, date, who } = await ask(browser);
      await admin(page);
      const item = page.getByRole("region", { name: "Needs you" }).locator("[data-fix]").filter({ hasText: who });
      await expect(item).toBeVisible();
      await expect(item).toContainText("Not marked → Remote · “Forgot to mark”");
      await item.getByRole("button", { name: "Approve fix" }).click();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: /Approving .+'s fix…/ })).toBeVisible();
      await expect(item).toHaveCount(0, { timeout: 15_000 });
      // The item leaves at once; the write lands when the 5 s hold ends.
      await expect.poll(async () => {
        const view = await (await m.page.request.get(`/api/days?month=${date.slice(0, 7)}`)).json();
        return view.days.find((d: { date: string }) => d.date === date).mode;
      }, { timeout: 15_000 }).toBe("remote");
      await m.close();
    });

    test("Decline stays disabled until a note is typed, and Cancel closes the field", async ({ page, browser }) => {
      const { m, who } = await ask(browser);
      await admin(page);
      const item = page.getByRole("region", { name: "Needs you" }).locator("[data-fix]").filter({ hasText: who });
      await item.getByRole("button", { name: "Decline…" }).click();
      const send = item.getByRole("button", { name: "Decline and send" });
      await expect(send).toBeDisabled();
      await item.getByLabel("Note to").fill("Please ask on the day");
      await expect(send).toBeEnabled();
      await item.getByRole("button", { name: "Cancel" }).click();
      await expect(item.getByLabel("Note to")).toHaveCount(0);
      await expect(item.getByRole("button", { name: "Approve fix" })).toBeVisible();
      await m.close();
    });
  });
});
