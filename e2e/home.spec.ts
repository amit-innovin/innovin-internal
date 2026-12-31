import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, isMobile, test, uniqueEmail, uniqueText, signInEmployee, signInOffice } from "./fixtures";

// Home (boards TodayPhone / TodayDesktop). Check-in is verified by location only; the office network
// is not proof. No check-in times on Home (owner decision, 27 Dec 2026). Phones open sheets; from
// 768px tiles link to their pages.
const OFFICE = { latitude: 12.9352, longitude: 77.6241 };
const FAR = { latitude: 12.99, longitude: 77.7 };
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const card = (page: Page) => page.getByRole("region", { name: "Attendance" });
const TIME = /\d{1,2}:\d{2}/;

// Today counts as one of your days, so the attendance card offers marking (skipped on a non-working day).
async function workingToday(page: Page) {
  const res = await page.request.patch("/api/days", { data: { officeDays: [0, 1, 2, 3, 4, 5, 6] } });
  expect(res.ok()).toBe(true);
  const view = await res.json();
  const today = view.days.find((d: { date: string }) => d.date === view.today);
  test.skip(!today?.working || !!today?.closed, "today isn't a working day");
  await page.reload();
}

async function asAdmin(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, ADMIN_EMAIL, "/");
  return { page, close: () => context.close() };
}

test.describe("Home", () => {
  test("who's around: faces in the office; Remote and On leave by first name only", async ({ page, browser }) => {
    const prefix = `rm${Date.now().toString(36)}`;
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await signInEmployee(otherPage, uniqueEmail(prefix), "/");
    expect((await otherPage.request.post("/api/days", { data: { mode: "remote" } })).status()).toBe(200);
    await other.close();
    const inOffice = await browser.newContext();
    await signInOffice(await inOffice.newPage(), uniqueEmail("home-colleague"));
    await inOffice.close();
    const name = prefix.replace(/^./, (c) => c.toUpperCase());

    expect((await page.request.get("/api/around")).status()).toBe(401);
    await signInEmployee(page, uniqueEmail("around-viewer"), "/");
    const around = await (await page.request.get("/api/around")).json();
    expect(around.remote.map((p: { name: string }) => p.name)).toContain(name);
    expect(JSON.stringify(around)).not.toContain("@innovinlabs.com");
    expect(Object.keys(around).sort()).toEqual(["leave", "remote", "today"]);
    // No headcounts on Home: faces only.
    await expect(page.getByText(/\d+ in (the office|today)/)).toHaveCount(0);

    if (isMobile(page)) {
      await page.getByRole("button", { name: "See who's around and wave" }).click();
      const sheet = page.getByRole("dialog", { name: "Who's around" });
      await expect(sheet.getByRole("button", { name: "In office", pressed: true })).toBeVisible();
      await expect(sheet.getByRole("button", { name: /^(In office|Remote|On leave) \d/ })).toHaveCount(0);
      await sheet.getByRole("button", { name: "Remote" }).click();
      await expect(sheet.getByRole("listitem").filter({ hasText: name })).toHaveCount(1);
      await sheet.getByRole("button", { name: "On leave" }).click();
      await expect(sheet.getByRole("listitem").first().or(sheet.getByText("Nobody is on leave today."))).toBeVisible();
    } else {
      const region = page.getByRole("region", { name: /^In the office/ });
      await expect(region.getByRole("listitem").first()).toBeVisible();
      await region.getByRole("link", { name: "Everyone ›" }).click();
      await expect(page).toHaveURL(/\/people$/);
      await expect(page.getByRole("region", { name: "People" }).getByRole("button", { name: `${name}, remote`, exact: true })).toBeVisible();
    }
  });

  test("near the office: auto checks in by location; Change goes remote with Undo; no times", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation(OFFICE);
    await signInEmployee(page, uniqueEmail("home-in"), "/");
    await workingToday(page);

    await expect(card(page)).toContainText("In the office today");
    await expect(card(page)).not.toContainText(TIME);
    await expect(page.getByText(/Checked out/)).toHaveCount(0);
    await page.screenshot({ path: `output/playwright/m3-home-${test.info().project.name}.png`, fullPage: true });

    await card(page).getByRole("button", { name: "Change to remote today" }).click();
    await expect(card(page)).toContainText("Remote today");
    await toast(page, "Changed to remote today").getByRole("button", { name: "Undo" }).click();
    await expect(card(page)).toContainText("In the office today");
    // Changing to remote turns automatic check-in off for the day, so it stays remote.
    await card(page).getByRole("button", { name: "Change to remote today" }).click();
    await expect(card(page)).toContainText("Remote today");
    await page.reload();
    await expect(card(page)).toContainText("Remote today");

    // Closing the app and opening it again, here or on another device, doesn't flip it back.
    const again = await context.newPage();
    await again.goto("/");
    await again.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await again.reload();
    await expect(card(again)).toContainText("Remote today");
    await again.waitForTimeout(2_500);
    await expect(card(again)).toContainText("Remote today");
    expect((await (await again.request.get("/api/days")).json()).me.mode).toBe("remote");
  });

  test("away from the office: says how far, and remote is one tap", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation(FAR);
    await signInEmployee(page, uniqueEmail("home-far"), "/");
    await workingToday(page);
    if (isMobile(page)) {
      await expect(card(page)).toContainText("Not marked yet");
      await card(page).getByRole("button", { name: "Mark attendance" }).click();
      const sheet = page.getByRole("dialog", { name: "Where are you working today?" });
      await expect(sheet.getByText(/about \d+(\.\d)? km from the office/)).toBeVisible();
      await sheet.getByRole("button", { name: /Working remotely/ }).click();
      await expect(sheet).toHaveCount(0);
    } else {
      // Nothing until they press In the office: arriving on Today isn't asking.
      await expect(page.getByText(/about \d+(\.\d)? km from the office/)).toHaveCount(0);
      await card(page).getByRole("button", { name: "In the office", exact: true }).click();
      await expect(page.getByText(/about \d+(\.\d)? km from the office/)).toBeVisible();
      await card(page).getByRole("button", { name: "Remote", exact: true }).click();
    }
    await expect(card(page)).toContainText("Remote today");
  });

  test("remote to office: Change runs the location check and switches with Undo", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation(FAR);
    await signInEmployee(page, uniqueEmail("home-hybrid"), "/");
    await workingToday(page);
    expect((await page.request.post("/api/days", { data: { mode: "remote" } })).status()).toBe(200);
    await page.reload();
    await expect(card(page)).toContainText("Remote today");

    await context.setGeolocation(OFFICE);
    await card(page).getByRole("button", { name: "Change to in the office today" }).click();
    await expect(card(page)).toContainText("In the office today");
    await expect(toast(page, "Changed to in the office today")).toBeVisible();
  });

  test("location blocked: says so, and remote still works", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-blocked"), "/");
    await workingToday(page);
    await expect(page.getByText("Location is off for inhouse")).toHaveCount(0);
    await card(page).getByRole("button", { name: isMobile(page) ? "Mark attendance" : "In the office", exact: true }).click();
    await expect(page.getByText("Location is off for inhouse")).toBeVisible();
    // At the office all the same: an admin can mark them in. It waits 5 s with Undo.
    await page.getByRole("button", { name: "Ask an admin to mark me in" }).filter({ visible: true }).click();
    await expect(page.getByText("Asked an admin to mark you in.").filter({ visible: true })).toBeVisible();
    await toast(page, "Sending to admin…").getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("button", { name: "Ask an admin to mark me in" }).filter({ visible: true })).toBeVisible();
    await page.getByRole("button", { name: isMobile(page) ? /Working remotely/ : "Remote" }).filter({ visible: true }).first().click();
    await expect(card(page)).toContainText("Remote today");
  });

  test("on a day you're not planned in, near the office still auto checks in", async ({ page, context }) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation(OFFICE);
    await signInEmployee(page, uniqueEmail("home-quiet"), "/");
    const view = await (await page.request.get("/api/days")).json();
    test.skip(!view.canAutoCheckInToday, "today isn't a working day");
    await expect(card(page)).toContainText("In the office today");
  });

  test("request a fix from Home: it waits 5 s with Undo, shows as pending, and reaches Admin Review", async ({ page, browser }) => {
    const email = uniqueEmail("home-fix");
    await signInOffice(page, email);
    await page.goto("/");
    if (!isMobile(page)) {
      await card(page).getByRole("link", { name: "Wrong day? Request a fix" }).click();
      await expect(page).toHaveURL(/\/days/);
      return;
    }
    await card(page).getByRole("button", { name: "Wrong day? Request a fix" }).click();
    const sheet = page.getByRole("dialog", { name: "Request a fix" });
    const first = sheet.getByRole("radiogroup", { name: "Day" }).getByRole("radio").first();
    test.skip(!(await first.isVisible().catch(() => false)), "no fixable working day in the last 31 days");
    await expect(sheet.getByRole("button", { name: "Send to admin" })).toBeDisabled();
    await expect(sheet).toContainText("Recorded: Not marked");
    await sheet.getByRole("radio", { name: "Forgot to mark" }).click();
    const sent = page.waitForResponse((r) => r.url().endsWith("/api/days/fix") && r.request().method() === "POST", { timeout: 10_000 });
    await sheet.getByRole("button", { name: "Send to admin" }).click();
    await expect(toast(page, "Sending to admin…")).toBeVisible();
    await expect(card(page)).toContainText("Fix requested · waiting for an admin");
    expect((await sent).status()).toBe(201);

    const admin = await asAdmin(browser);
    const review = await (await admin.page.request.get("/api/admin/review")).json();
    expect(JSON.stringify(review.fixes)).toContain(email);
    await admin.close();
  });

  test("greeting, Up next and Pinned; no Leave card and no headcount", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-hello"), "/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Good (morning|afternoon|evening), /);
    await expect(page.getByRole("region", { name: "Up next" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Pinned" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Pinned" })).toContainText(/Office days/);
    await expect(page.getByText(/casual days left|Apply in Zoho/)).toHaveCount(0);
  });

  test("office days: tap a free day this week to plan it, with Undo", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-week"), "/");
    expect((await page.request.patch("/api/days", { data: { officeDays: [] } })).ok()).toBe(true);
    await page.reload();
    const week = page.getByRole("group", { name: "This week" });
    await expect(week).toBeVisible();
    const free = week.getByRole("button", { name: /tap to plan$/ }).first();
    test.skip(!(await free.isVisible().catch(() => false)), "no free working day left this week");
    const label = (await free.getAttribute("aria-label"))!.split(":")[0];
    await free.click();
    await expect(week.getByRole("button", { name: `${label}: planned, tap to skip` })).toBeVisible();
    // A planned day is named beside the count, never added to it.
    await expect(page.getByRole("link", { name: /^Office days 0 ?of \d/ })).toBeVisible();
    // (A day in next month's part of the week counts toward next month instead.)
    const { today } = await (await page.request.get("/api/days")).json() as { today: string };
    if (Number(label.split(" ")[1]) > Number(today.slice(8))) await expect(page.getByText(/^1 planned · /)).toBeVisible();
    await toast(page, /^Planned /).getByRole("button", { name: "Undo" }).click();
    await expect(week.getByRole("button", { name: `${label}: tap to plan` })).toBeVisible();
  });

  test("the bell and Speak up open their pages; Wi-Fi checks on the card on phones, opens Wi-Fi on desktop", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-nav"), "/");
    await page.getByRole("link", { name: /^Notifications/ }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/notifications$/);
    await page.goto("/");
    await page.getByRole("link", { name: /Speak up/ }).click();
    await expect(page).toHaveURL(/\/grievances$/);
    await page.goto("/");
    const pinned = page.getByRole("region", { name: "Pinned" });
    if (isMobile(page)) {
      await pinned.getByRole("button", { name: "Check now" }).click();
      await expect(pinned.getByRole("status")).toHaveText("Testing…");
      await expect(pinned.getByRole("status")).toHaveText(/^(Good|Slow) · /, { timeout: 30_000 });
      await expect(pinned.getByRole("button", { name: "Check again" })).toBeVisible();
      // Not checked in at the office: nothing is saved, so nothing asks where you're sitting.
      await expect(page.getByRole("dialog", { name: "Where are you sitting?" })).toHaveCount(0);
    } else {
      await pinned.getByRole("link", { name: /Office Wi-Fi/ }).click();
      await expect(page).toHaveURL(/\/wifi$/);
    }
  });

  test("steps: Add opens the add form on phones; desktop shows today's count", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-steps"), "/");
    const pinned = page.getByRole("region", { name: "Pinned" });
    if (isMobile(page)) {
      await pinned.getByRole("button", { name: "Add", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "Add steps" });
      await sheet.getByRole("button", { name: "+1,000" }).click();
      await expect(sheet).toHaveCount(0);
      await expect(toast(page, "Added 1,000")).toBeVisible();
      await expect(pinned.getByLabel("1,000 steps today")).toBeVisible();
    } else {
      expect((await page.request.post("/api/steps", { data: { add: 2500 } })).ok()).toBe(true);
      await page.reload();
      await expect(pinned.getByRole("link", { name: /10K steps/ })).toContainText("2,500");
    }
  });

  test("today's snack: your pick on the line; on phones the sheet lets you change it", async ({ page, browser }) => {
    const admin = await asAdmin(browser);
    const item = uniqueText("Samosa");
    try {
      expect((await admin.page.request.patch("/api/admin/snack-times", { data: { amAt: "23:58", amClose: "23:57", pmAt: "23:59", pmClose: "23:58", orderAt: "23:59" } })).status()).toBe(200);
      const res = await admin.page.request.post("/api/snacks", { data: { name: item, shelf: true, price: 20, section: "savoury" } });
      expect(res.status()).toBe(201);
      const id = ((await res.json()).shelf as { id: string; name: string }[]).find((x) => x.name === item)!.id;
      await signInOffice(page, uniqueEmail("home-snack"));
      expect((await page.request.patch("/api/snacks", { data: { id, action: "pick" } })).status()).toBe(200);
      await page.goto("/");
      if (isMobile(page)) {
        await page.getByRole("button", { name: "Today's snack" }).click();
        const sheet = page.getByRole("dialog", { name: "Today's snack" });
        await expect(sheet).toContainText("Nobody sees who picked what.");
        const mine = sheet.getByRole("radio", { name: new RegExp(item) });
        await expect(mine).toHaveAttribute("aria-checked", "true");
        await mine.click();
        await expect(toast(page, "Removed your pick")).toBeVisible();
        await expect(mine).toHaveAttribute("aria-checked", "false");
        await sheet.getByRole("link", { name: "Full menu" }).click();
        await expect(page).toHaveURL(/\/snacks$/);
      } else {
        const line = page.getByRole("link", { name: "Today's snack, opens Tea & snacks" });
        await expect(line).toContainText(item);
        await line.click();
        await expect(page).toHaveURL(/\/snacks$/);
      }
    } finally {
      await admin.page.request.patch("/api/admin/snack-times", { data: { amAt: "11:00", amClose: "10:45", pmAt: "16:00", pmClose: "15:30", orderAt: "15:30" } });
      await admin.close();
    }
  });

  test("links to the old Home panels go to the real page", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("home-old"), "/?view=days");
    await expect(page).toHaveURL(/\/days$/);
    await page.goto("/?view=admin-people");
    await expect(page).toHaveURL(/\/$/);
  });
});
