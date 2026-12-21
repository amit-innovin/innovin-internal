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
    await expect(row.getByText(`${today}: In office`)).toHaveCount(1);
    await expect(remoteRow.getByText(`${today}: Remote`)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Everyone", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= screen.width)).toBe(true);
    await grid.getByRole("button", { name }).click();
    const panel = page.getByRole("region", { name });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("region", { name: "Leaves and balances" })).toBeVisible();
    await expect(panel.getByRole("region", { name: "Check-in log" })).toBeVisible();

    await page.goto("/admin");
    await expect(page.getByRole("region", { name: "Attendance summary" })).toBeVisible();
    const todayCard = page.getByRole("region", { name: "Today in the office" });
    await expect(todayCard).toContainText(name);
    await expect(todayCard).toContainText(remoteName);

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
    await expect(latePage.locator(".nt-row").filter({ hasText: "Reminder to check in" })).toBeVisible();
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
    const row = reported.locator("li").filter({ hasText: body });
    await row.getByRole("button", { name: /^Keep/ }).click();
    await expect(reported.getByText(body)).toHaveCount(0);
    // Keep is held: Undo is offered, and the post's reports are cleared once it runs out.
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Post kept" }).getByRole("button", { name: "Undo" })).toBeVisible();

    // Wide screens show the list and the message side by side; phones open the message on its own.
    await page.getByRole("button", { name: new RegExp(message) }).click();
    const msg = page.getByRole("article").filter({ hasText: message });
    await msg.getByLabel("Note the sender sees").fill("Electrician booked for Friday");
    await expect(msg.getByText("Unsaved changes")).toBeVisible();
    await msg.getByRole("button", { name: "Save", exact: true }).click();
    await expect(msg.getByText("Saved ✓")).toBeVisible();
    await expect(msg.getByRole("group", { name: "On their phone" })).toContainText("They see: “Electrician booked for Friday”");
    // The note reaches the sender only after the Undo window.
    await expect.poll(async () => {
      const all: { body: string; reply?: string }[] = await (await page.request.get("/api/grievances")).json();
      return all.find((g) => g.body === message)?.reply;
    }, { timeout: 12_000 }).toBe("Electrician booked for Friday");
    await expect.poll(async () => {
      const posts: { id: string }[] = await (await page.request.get("/api/admin/reported")).json();
      return posts.some((p) => p.id === post.id);
    }, { timeout: 12_000 }).toBe(false);
  });

  test("Speak up: a status change waits for Undo, and a note can be discarded", async ({ page, browser }) => {
    const reporter = await member(browser, "admin-undo");
    const message = uniqueText("The printer on the 2nd floor jams");
    await reporter.page.request.post("/api/grievances", { data: { body: message, topic: "Facilities" } });
    await reporter.close();

    await admin(page, "/admin/speak-up");
    await page.getByRole("button", { name: new RegExp(message) }).click();
    const msg = page.getByRole("article").filter({ hasText: message });
    await msg.getByRole("radio", { name: /In progress/ }).click();
    await expect(msg.getByRole("radio", { name: /In progress/ })).toHaveAttribute("aria-checked", "true");
    await expect(msg.getByText("Undo in the toast keeps “New”")).toBeVisible();
    await page.locator("[data-sonner-toast]").filter({ hasText: "Status set to In progress" }).getByRole("button", { name: "Undo" }).click();
    await expect(msg.getByRole("radio", { name: /New/ })).toHaveAttribute("aria-checked", "true");
    await page.waitForTimeout(5_500);
    const all: { body: string; status: string }[] = await (await page.request.get("/api/grievances")).json();
    expect(all.find((g) => g.body === message)?.status).toBe("open");

    // A suggested note only fills the box; Discard puts it back as it was.
    const note = msg.getByLabel("Note the sender sees");
    await msg.getByRole("group", { name: "Suggested notes" }).getByRole("button", { name: /^We’re looking into it/ }).click();
    await expect(note).toHaveValue("We’re looking into it this week.");
    await msg.getByRole("button", { name: "Discard" }).click();
    await expect(note).toHaveValue("");

    if (page.viewportSize()!.width < 1100) {
      await msg.getByRole("button", { name: "Back to messages" }).click();
      await expect(page.getByRole("region", { name: "Messages" })).toBeVisible();
    }
  });

  test("Speak up: keys move through the list and set the status", async ({ page, browser }) => {
    test.skip(page.viewportSize()!.width < 1100, "keyboard board is the wide layout");
    const reporter = await member(browser, "admin-keys");
    const first = uniqueText("Keys one");
    const second = uniqueText("Keys two");
    await reporter.page.request.post("/api/grievances", { data: { body: first, topic: "Workplace" } });
    await reporter.page.request.post("/api/grievances", { data: { body: second, topic: "Workplace" } });
    await reporter.close();

    await admin(page, "/admin/speak-up");
    await page.locator(".asu-row").first().click();
    const detail = page.getByRole("region", { name: "Message", exact: true });
    await expect(detail).toContainText(/1 of \d+/);
    await page.keyboard.press("j");
    await expect(detail).toContainText(/2 of \d+/);
    await page.keyboard.press("k");
    await expect(detail).toContainText(/1 of \d+/);
    await page.keyboard.press("2");
    await expect(detail.getByRole("radio", { name: /In progress/ })).toHaveAttribute("aria-checked", "true");
    await page.locator("[data-sonner-toast]").filter({ hasText: "Status set to In progress" }).getByRole("button", { name: "Undo" }).click();
    await expect(detail.getByRole("radio", { name: /New/ })).toHaveAttribute("aria-checked", "true");
    // Esc closes the open message; j opens the first one again.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await expect(detail.getByText("Pick a message on the left.")).toBeVisible();
    await page.keyboard.press("j");
    await expect(detail).toContainText(/1 of \d+/);
  });

  test("Speak up: removing a reported post asks first", async ({ page, browser }) => {
    const author = await member(browser, "admin-rm-author");
    const body = uniqueText("Post to remove");
    await author.page.request.post("/api/notices", { data: { kind: "quote", body, title: "", attribution: "", color: "purple", anonymous: false } });
    await author.close();
    const reporter = await member(browser, "admin-rm-reporter");
    const post = (await (await reporter.page.request.get("/api/feed")).json()).posts.find((p: { body?: string }) => p.body === body);
    await reporter.page.request.post("/api/notices/report", { data: { id: post.id } });
    await reporter.close();

    await admin(page, "/admin/speak-up");
    const reported = page.getByRole("region", { name: "Reported posts" });
    const row = reported.locator("li").filter({ hasText: body });
    await row.getByRole("button", { name: /^Remove/ }).click();
    const dialog = page.getByRole("dialog", { name: "Remove this post from the Feed?" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: /^Remove/ }).click();
    await dialog.getByRole("button", { name: "Remove post" }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Post removed from the Feed" })).toBeVisible();
    await expect(reported.getByText(body)).toHaveCount(0);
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
});
